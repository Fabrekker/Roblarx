// Roblarx helper (optional): keeps Roblarx's stats and notifications going while the browser is closed (the PC must be on).
// - Your Roblox login is pasted in by you, then locked with Windows' own encryption (only your Windows account on this PC can
//   unlock it) and only ever sent to Roblox.
// - Lookups only, the same short list as the extension: who you are, your friends list, who's online / in which game.
// - Every 5 s: the people you picked for notifications. Every 2 min: everyone. Changes go into a log that Roblarx reads
//   the next time the browser is open, so your stats stay complete.
// - While the browser is open Roblarx does the notifying, so you never get the same news twice.
using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Net;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Web.Script.Serialization;

static class Helper
{
    public static string Dir { get { return Path.Combine(Core.Folder, "helper"); } }
    static string P(string f) { return Path.Combine(Dir, f); }
    static readonly JavaScriptSerializer Json = new JavaScriptSerializer { MaxJsonLength = 32 << 20 };
    public static string Api = Environment.GetEnvironmentVariable("ROBLARX_TEST_API"); // tests only: a pretend Roblox
    static readonly byte[] Salt = Encoding.UTF8.GetBytes("Roblarx helper login");

    // ---------- The login: locked with Windows' encryption (DPAPI, this Windows user only) ----------
    public static bool HasLogin { get { ForgetIfRestarted(); return File.Exists(P("login.bin")); } }
    // "Remember my login" off: the login only lasts until the helper is closed or the PC restarts
    public static long BootStamp { get { return (DateTime.UtcNow.Ticks / TimeSpan.TicksPerMinute) - (Environment.TickCount & int.MaxValue) / 60000; } } // the minute Windows started
    static void ForgetIfRestarted()
    {
        if (Pref("rememberLogin", true) || !File.Exists(P("login.bin"))) return;
        object v; long saved = Prefs().TryGetValue("loginBoot", out v) ? Convert.ToInt64(v) : 0;
        if (Math.Abs(saved - BootStamp) > 2) { ForgetLogin(); Status(false, "logged out (PC restarted, login not remembered)"); Note("login not remembered: PC restarted"); }
    }

    // ---------- Light on memory: give back what isn't needed (keeps the helper well under 60 MB) ----------
    [System.Runtime.InteropServices.DllImport("psapi.dll")] static extern bool EmptyWorkingSet(IntPtr process);
    public static void Trim() { try { GC.Collect(); GC.WaitForPendingFinalizers(); GC.Collect(); EmptyWorkingSet(System.Diagnostics.Process.GetCurrentProcess().Handle); } catch { } }
    static long lastTrim;

    // ---------- The helper's own settings (helper menu), kept in prefs.json so they stay through updates ----------
    // speed: "fast" (2 s) / "normal" (5 s) / "saver" (30 s); notify, tray, openHelper: on unless turned off
    static Dictionary<string, object> Prefs() { try { return Json.Deserialize<Dictionary<string, object>>(File.ReadAllText(P("prefs.json"))) ?? new Dictionary<string, object>(); } catch { return new Dictionary<string, object>(); } }
    public static double PrefNum(string key, double fallback) { object v; return Prefs().TryGetValue(key, out v) && (v is int || v is double || v is decimal || v is long) ? Convert.ToDouble(v) : fallback; }
    public static bool Pref(string key, bool fallback) { object v; return Prefs().TryGetValue(key, out v) && v is bool ? (bool)v : fallback; }
    public static string Speed { get { object v; var s = Prefs().TryGetValue("speed", out v) ? Convert.ToString(v) : ""; return s == "fast" || s == "saver" ? s : "normal"; } }
    public static void SetPref(string key, object value)
    {
        Directory.CreateDirectory(Dir);
        Locked(() => { var p = Prefs(); p[key] = value; Save(P("prefs.json"), Json.Serialize(p)); }, "prefs"); // two programs changing a setting at once: one after the other
    }
    // Written next to it first, then swapped in one go: a crash or a second reader never meets half a file (settings can't get wiped)
    static void Save(string path, string text)
    {
        string fresh = path + "." + System.Diagnostics.Process.GetCurrentProcess().Id + ".new"; File.WriteAllText(fresh, text);
        for (int tries = 0; ; tries++) try { if (File.Exists(path)) File.Replace(fresh, path, null); else File.Move(fresh, path); return; } catch (IOException) { if (tries == 20) { try { File.Delete(fresh); } catch { } throw; } Thread.Sleep(25); }
    }
    // Never on a perfect clock: each wait is at least 65% of the chosen speed, then a random moment up to 135% (2 s = 1.3 to 2.7 s)
    static readonly Random Dice = new Random();
    static int Jitter(int ms) { lock (Dice) return (int)(ms * (0.65 + 0.7 * Dice.NextDouble())); }
    static int Wait { get { var s = Speed; return Jitter(s == "fast" ? 2000 : s == "saver" ? 30000 : 5000); } }
    // "Send test notification": one real lookup with the saved login, so you can see it really gets info.
    // Returns the notification text, or why it couldn't.
    public static string[] TestLookup()
    {
        var cookie = Login(); if (cookie == null) return new[] { "", "Not logged in", "Log in first, then try again." };
        try { Ask("https://presence.roblox.com/v1/presence/users", "{\"userIds\":[1]}", cookie); } // does Roblox answer with this login?
        catch (Exception e) { return new[] { "", "Test failed", "Roblox didn't answer: " + e.Message }; }
        Note("test notification: worked");
        return new[] { "0", "Test: Ari joined Tycoon Life", "Notifications work" }; // a made-up friend: works with nobody on the bell too
    }
    // A game's picture + short summary for the Activity hover (public lookups only, remembered while the app is open)
    // Roblox's status only names the main game, but also which of the game's places someone is in. Not the main place = a
    // sub-place (lobby, AFK world, another map): its name comes from the game's public list of places. "" = the main place
    const string NoName = "name not public";
    static Dictionary<string, string> places; static readonly Dictionary<string, long> placesAsked = new Dictionary<string, long>();
    static string SubPlace(string universe, string place, string root)
    {
        if (place == "" || root == "" || place == root || place == "0" || root == "0") return "";
        lock (placesAsked)
        {
            if (places == null) try { places = Json.Deserialize<Dictionary<string, string>>(File.ReadAllText(P("places.json"))) ?? new Dictionary<string, string>(); } catch { places = new Dictionary<string, string>(); }
            string name; if (places.TryGetValue(place, out name)) return name;
            long asked; if (universe == "" || universe == "0" || (placesAsked.TryGetValue(universe, out asked) && Now() - asked < 3600000)) return NoName;
            placesAsked[universe] = Now();
            try
            {
                string cursor = ""; bool found = false;
                for (int page = 0; page < 3 && !found; page++)
                {
                    var r = Json.Deserialize<Dictionary<string, object>>(Ask("https://develop.roblox.com/v1/universes/" + universe + "/places?sortOrder=Asc&limit=100" + (cursor == "" ? "" : "&cursor=" + Uri.EscapeDataString(cursor)), null, null));
                    foreach (Dictionary<string, object> x in (System.Collections.ArrayList)r["data"]) if (Convert.ToString(x["id"]) == place) { name = Regex.Replace(Convert.ToString(x["name"]), @"\s+", " ").Trim(); if (name.Length > 60) name = name.Substring(0, 60); found = name != ""; }
                    object next; cursor = r.TryGetValue("nextPageCursor", out next) && next != null ? Convert.ToString(next) : ""; if (cursor == "") break;
                }
                if (!found) return NoName;
                if (places.Count > 1000) places.Clear();
                places[place] = name; placesAsked.Remove(universe); File.WriteAllText(P("places.json"), Json.Serialize(places)); return name;
            }
            catch { return NoName; }
        }
    }
    static readonly Dictionary<string, string[]> games = new Dictionary<string, string[]>();
    public static string[] GameInfo(string universe)
    {
        if (string.IsNullOrEmpty(universe) || universe == "0") return null;
        lock (games) { string[] hit; if (games.TryGetValue(universe, out hit)) return hit; }
        var cookie = Login(); if (cookie == null) return null;
        try
        {
            var d = Json.Deserialize<Dictionary<string, object>>(Ask("https://games.roblox.com/v1/games?universeIds=" + universe, null, cookie));
            var g = ((System.Collections.ArrayList)d["data"]).Cast<Dictionary<string, object>>().FirstOrDefault(); if (g == null) return null;
            string about = Regex.Replace(Convert.ToString(g.ContainsKey("description") ? g["description"] : ""), @"\s+", " ").Trim();
            if (about.Length > 120) about = Regex.Replace(about.Substring(0, 117), @"\s+\S*$", "") + "...";
            string image = "";
            try { var t = Json.Deserialize<Dictionary<string, object>>(Ask("https://thumbnails.roblox.com/v1/games/multiget/thumbnails?universeIds=" + universe + "&countPerUniverse=1&defaults=true&size=384x216&format=Png&isCircular=false", null, cookie)); var first = ((System.Collections.ArrayList)t["data"]).Cast<Dictionary<string, object>>().First(); image = Convert.ToString(((System.Collections.ArrayList)first["thumbnails"]).Cast<Dictionary<string, object>>().First()["imageUrl"]); } catch { }
            var info = new[] { about, image }; lock (games) games[universe] = info; return info;
        }
        catch { return null; }
    }
    static string Login()
    {
        try { return Encoding.UTF8.GetString(ProtectedData.Unprotect(File.ReadAllBytes(P("login.bin")), Salt, DataProtectionScope.CurrentUser)); } catch { return null; }
    }
    static void KeepLogin(string cookie)
    {
        Directory.CreateDirectory(Dir);
        File.WriteAllBytes(P("login.bin"), ProtectedData.Protect(Encoding.UTF8.GetBytes(cookie), Salt, DataProtectionScope.CurrentUser));
    }
    // Log out: the login (and whose it is) are forgotten; the helper stays on and waits until someone logs in again
    public static void LogOut() { ForgetLogin(); Status(false, "logged out"); Note("logged out"); }
    public static void ForgetLogin() { foreach (var f in new[] { "login.bin", "account.txt" }) try { File.Delete(P(f)); } catch { } }
    // Logged in = they use the helper, so the launcher keeps itself up to date from then on. Turned on once: switched off by hand stays off
    public static void UpdatesForHelper() { try { if (!HasLogin || Pref("updatesChosen", false)) return; Core.AppAutoUpdates = true; SetPref("updatesChosen", true); } catch { } }
    // Whose login it is ("Display name (@username)"), so people can see it's the account they meant
    public static string Account { get { try { return File.ReadAllText(P("account.txt")).Trim(); } catch { return ""; } } }
    // Checks a pasted login with Roblox; keeps it only if it works (and belongs to the same account as Roblarx, if known)
    public static string SetLogin(string pasted)
    {
        string c = (pasted ?? "").Trim().Trim('"');
        int at = c.IndexOf(".ROBLOSECURITY=", StringComparison.OrdinalIgnoreCase); if (at >= 0) c = c.Substring(at + 15).Split(';')[0];
        if (c.Length < 100 || c.Any(char.IsWhiteSpace)) return "That doesn't look like a Roblox cookie. Copy the whole value and try again.";
        string me, who = "";
        try { me = Me(c, out who); } catch (Exception e) { return "Roblox didn't accept it (" + e.Message + "). Copy it again and retry."; }
        if (me == null) return "Roblox didn't accept it. Make sure you're signed in and copy it again.";
        SetPref("loginBoot", BootStamp); KeepLogin(c); try { File.WriteAllText(P("account.txt"), who); } catch { } Note("login saved"); UpdatesForHelper();
        return null;
    }

    // ---------- Requests: lookups only ----------
    static readonly Regex[] Get = { new Regex(@"^develop\.roblox\.com/v1/universes/\d+/places$"), new Regex(@"^games\.roblox\.com/v1/games$"), new Regex(@"^thumbnails\.roblox\.com/v1/games/multiget/thumbnails$"), new Regex(@"^users\.roblox\.com/v1/users/authenticated$"), new Regex(@"^friends\.roblox\.com/v1/users/\d+/friends/find$") };
    static readonly Regex[] Post = { new Regex(@"^presence\.roblox\.com/v1/presence/users$"), new Regex(@"^users\.roblox\.com/v1/users$") };
    static string csrf = ""; static DateTime pauseUntil = DateTime.MinValue; static int slowDowns = 0; // Roblox asked to slow down this many times in a row
    static string Ask(string url, string body, string cookie)
    {
        var u = new Uri(url);
        if (u.Scheme != "https" || !(body == null ? Get : Post).Any(r => r.IsMatch(u.Host + u.AbsolutePath))) throw new Exception("blocked: not a lookup");
        if (DateTime.Now < pauseUntil) throw new Exception("taking a break (Roblox asked)");
        string real = Api == null ? url : Api.TrimEnd('/') + "/" + u.Host + u.PathAndQuery;
        ServicePointManager.SecurityProtocol |= (SecurityProtocolType)3072;
        for (int tries = 0; ; tries++)
        {
            var q = (HttpWebRequest)WebRequest.Create(real);
            q.Method = body == null ? "GET" : "POST"; q.Timeout = 20000; q.UserAgent = "Roblarx-helper"; q.Accept = "application/json";
            if (cookie != null) q.Headers["Cookie"] = ".ROBLOSECURITY=" + cookie; // public lookups go without the login
            if (body != null) { q.ContentType = "application/json"; if (csrf != "") q.Headers["x-csrf-token"] = csrf; var b = Encoding.UTF8.GetBytes(body); using (var s = q.GetRequestStream()) s.Write(b, 0, b.Length); }
            try
            {
                using (var r = (HttpWebResponse)q.GetResponse()) using (var rd = new StreamReader(r.GetResponseStream()))
                {
                    var turned = Regex.Match(r.Headers["Set-Cookie"] ?? "", @"\.ROBLOSECURITY=([^;]+)"); // Roblox sometimes hands out a fresh login
                    if (turned.Success && turned.Groups[1].Value.Length > 100 && cookie == Login()) KeepLogin(turned.Groups[1].Value);
                    slowDowns = 0; // Roblox is fine again
                    return rd.ReadToEnd();
                }
            }
            catch (WebException e)
            {
                var r = e.Response as HttpWebResponse; int code = r == null ? 0 : (int)r.StatusCode;
                if (code == 403 && body != null && tries == 0 && !string.IsNullOrEmpty(r.Headers["x-csrf-token"])) { csrf = r.Headers["x-csrf-token"]; continue; }
                if (code == 429) // wait what Roblox asks, at least 1 min, longer each time it repeats (1, 2, 4 ... 15 min); never retry right away
                {
                    int asked = 0; try { int.TryParse(((HttpWebResponse)e.Response).Headers["Retry-After"], out asked); } catch { }
                    double mins = Math.Min(15, Math.Pow(2, slowDowns++)); pauseUntil = DateTime.Now.AddSeconds(Math.Max(asked, mins * 60));
                    Note("Roblox asked to slow down: waiting " + Math.Round((pauseUntil - DateTime.Now).TotalMinutes, 1) + "m");
                }
                throw new Exception(code == 401 ? "signed out" : code == 0 ? "no connection" : "error " + code);
            }
        }
    }
    static string Me(string cookie) { string who; return Me(cookie, out who); }
    static string Me(string cookie, out string who)
    {
        var m = Json.Deserialize<Dictionary<string, object>>(Ask("https://users.roblox.com/v1/users/authenticated", null, cookie));
        object id, name, shown; who = "";
        if (m == null || !m.TryGetValue("id", out id)) return null;
        m.TryGetValue("name", out name); m.TryGetValue("displayName", out shown);
        string n = Convert.ToString(name), d = Convert.ToString(shown);
        who = n == "" ? "" : (d != "" && d != n ? d + " (@" + n + ")" : "@" + n);
        return Convert.ToString(id);
    }

    // ---------- What Roblarx tells us (people, who's picked, settings) and what we tell it ----------
    public static Dictionary<string, object> Config()
    {
        try { return Json.Deserialize<Dictionary<string, object>>(File.ReadAllText(P("config.json"))); } catch { return null; }
    }
    static List<string> Ids(Dictionary<string, object> cfg, string key)
    {
        object v; return cfg != null && cfg.TryGetValue(key, out v) && v is System.Collections.IEnumerable ? ((System.Collections.IEnumerable)v).Cast<object>().Select(Convert.ToString).Where(x => Regex.IsMatch(x, @"^\d+$")).ToList() : new List<string>();
    }
    static bool On(Dictionary<string, object> cfg, string key, bool otherwise) { object v; return cfg != null && cfg.TryGetValue(key, out v) && v is bool ? (bool)v : otherwise; }
    // ---------- Activity (helper menu, right side): what people did, kept as long as "Delete stats after" says ----------
    static void Remember(List<Dictionary<string, object>> changes, Dictionary<string, object> cfg, Dictionary<string, string> before, List<string[]> news)
    {
        try
        {
            var lines = new List<string>(); // everyone, always: Bell and Everyone only pick what you see
            foreach (var c in changes)
            {
                if ((bool)c["first"]) continue;
                string id = (string)c["id"], type = (string)c["p"], game = (string)c["n"], was, sub = SubText(c); before.TryGetValue(id, out was); string wasType = (was ?? "").Split('|')[0]; bool afk = (bool)c["isAfk"], moved = (bool)c["moved"];
                if (type == "2" && (bool)c["hop"] && !moved && !afk) continue; // another server of the same place isn't news, except in an AFK place: that's the rejoin
                bool blink; var last = Settle(id, type != "0" && !(type == "1" && wasType == "2"), out blink); bool lastGame = last != null && last.ContainsKey("game");
                if (type == "2" && !afk && lastGame && InPlace(last, Convert.ToString(c["k"]), sub)) continue; // still where they were
                if (type == "2" && !(bool)c["hop"] && !blink) moved = false; // really gone in between: they joined again
                if (type == "1" && blink) { if (!lastGame) continue; wasType = "2"; } // they were never off, only out of their game
                if (blink && type == "2") wasType = "1";
                string host = type == "2" && !afk ? HostOf(id, before, cfg) : null, g = game != "" ? game : "a game";
                string what = type == "2" ? (moved ? "is now in " + g : host != null ? (wasType == "0" ? "is on, joined " : "joined ") + host + " in " + g : (wasType == "0" ? "is on, playing " : "joined ") + g) : type == "1" ? (wasType == "2" ? "left their game" : "is online") : type == "3" ? "is in Roblox Studio" : "went offline";
                var bell = news.FirstOrDefault(n => n[0] == id);
                var row = new Dictionary<string, object> { { "t", Now() }, { "id", id }, { "name", NameOf(cfg, id) }, { "what", what }, { "bell", bell != null } };
                if (type == "2") { row["game"] = g; row["pl"] = Convert.ToString(c["pl"]); row["k"] = Convert.ToString(c["k"]); if (sub != "" && (moved || sub != "Main Game")) row["sub"] = sub; if (host != null) row["with"] = host; if (afk) { row["rest"] = true; row["bell"] = false; } } // for the hover details in Activity
                lines.Add(Json.Serialize(row));
            }
            if (lines.Count > 0) Locked(() => File.AppendAllLines(P("activity.jsonl"), lines));
        }
        catch { }
    }
    static string SubText(Dictionary<string, object> c) { string s = Convert.ToString(c["sub"]); return s != "" ? "Sub-place: " + s : (bool)c["moved"] ? "Main Game" : ""; }
    static bool InMainPlace(Dictionary<string, object> c) { return Convert.ToString(c["sub"]) == ""; } // the game's main place
    static bool InPlace(Dictionary<string, object> row, string universe, string sub) { object k, s; Func<string, string> plain = x => x == "Main Game" ? "" : x; return row != null && row.ContainsKey("game") && (row.TryGetValue("k", out k) ? Convert.ToString(k) : "") == universe && plain(row.TryGetValue("sub", out s) ? Convert.ToString(s) : "") == plain(sub); }
    // Roblox shows people as gone for a few seconds while they switch servers or places: that's not leaving, so back within 20 seconds
    // takes that line out again (blink). Everything else stays in the log, always. Gives their last line. Roblarx has the same rule (core/logic.js, addActivity)
    const long Blink = 20000;
    static Dictionary<string, object> Settle(string id, bool back, out bool blink)
    {
        Dictionary<string, object> last = null; bool cut = false;
        Locked(() =>
        {
            if (!File.Exists(P("activity.jsonl"))) return;
            var all = File.ReadAllLines(P("activity.jsonl")).ToList();
            for (int i = all.Count - 1; i >= 0; i--)
            {
                Dictionary<string, object> d; try { d = Json.Deserialize<Dictionary<string, object>>(all[i]); if (Convert.ToString(d["id"]) != id) continue; } catch { continue; }
                string what = Convert.ToString(d["what"]); if (back && (what == "went offline" || what == "left their game") && Now() - Convert.ToInt64(d["t"]) < Blink) { all.RemoveAt(i); cut = true; continue; }
                last = d; break;
            }
            if (cut) File.WriteAllLines(P("activity.jsonl"), all);
        });
        blink = cut; return last;
    }
    // The helper and the link to the browser both write this file: one at a time
    static void Locked(Action go, string what = "activity")
    {
        using (var m = new Mutex(false, "Roblarx-" + what + "-" + Tray.Folder()))
        {
            bool mine = false; try { try { mine = m.WaitOne(5000); } catch (AbandonedMutexException) { mine = true; } go(); } finally { if (mine) m.ReleaseMutex(); }
        }
    }
    // "Delete stats after N days" (0 = indefinite, with a size cap so it can never fill the disk). You can set it here or in
    // "Games only": no notification for someone who is just online (the log shows everything). The same as "Comes online" off in Roblarx
    public static bool GamesOnly
    {
        get { MoveGamesOnly(); double mine = PrefNum("onlineNew", -1); var cfg = Config(); return mine >= 0 ? mine == 0 : cfg != null && !On(cfg, "online", true); }
        set { SetPref("onlineNew", value ? 0 : 1); var cfg = Config(); if (cfg != null) { cfg["online"] = !value; Save(P("config.json"), Json.Serialize(cfg)); } }
    }
    static void MoveGamesOnly() { if (Config() != null && Pref("activityGamesOnly", false)) { SetPref("activityGamesOnly", false); GamesOnly = true; } } // it used to hide lines in the log: whoever had it on keeps it on
    // "Switches sub-places" in Roblarx, the same switch here: works at once, and waits in "subplacesNew" until Roblarx has taken it over
    public static bool Subplaces
    {
        get { double mine = PrefNum("subplacesNew", -1); var cfg = Config(); return mine >= 0 ? mine == 1 : cfg != null && On(cfg, "subplaces", false); }
        set { SetPref("subplacesNew", value ? 1 : 0); var cfg = Config(); if (cfg != null) { cfg["subplaces"] = value; Save(P("config.json"), Json.Serialize(cfg)); } }
    }
    // Roblarx: a change made here waits in "keepDaysNew" until Roblarx has taken it over
    public static int KeepDays
    {
        get { double mine = PrefNum("keepDaysNew", -1); object kd; var cfg = Config(); return mine >= 0 ? (int)mine : cfg != null && cfg.TryGetValue("keepDays", out kd) && kd != null ? Convert.ToInt32(kd) : cfg == null ? 3 : 7; } // an older Roblarx that doesn't say: its default was 7
        set { SetPref("keepDaysNew", Math.Max(0, Math.Min(3650, value))); }
    }
    public static void Prune()
    {
        try
        {
            PruneOnly(); if (Directory.Exists(P("logs"))) WriteLogs(); // the readable copies follow the same "Delete stats after"
        }
        catch { }
    }
    // The log as text files people can read: one per day ("2026-12-18 Friday.txt"), every line with its time. Only these are in
    // that folder, never the login. Returns the folder.
    public static string WriteLogs()
    {
        string dir = P("logs"); Directory.CreateDirectory(dir);
        var us = System.Globalization.CultureInfo.GetCultureInfo("en-US"); var written = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        Func<Dictionary<string, object>, DateTime> when = d => new DateTime(1970, 1, 1, 0, 0, 0, DateTimeKind.Utc).AddMilliseconds(Convert.ToDouble(d["t"])).ToLocalTime();
        Action<string, IEnumerable<string>> write = (name, lines) => { written.Add(name); File.WriteAllText(Path.Combine(dir, name), string.Join("\r\n", lines) + "\r\n", new UTF8Encoding(true)); };
        Action<DateTime, IEnumerable<Dictionary<string, object>>> writeDay = (date, day) =>
        {
            var lines = new List<string> { "Roblarx activity log", date.ToString("dddd, MMMM d, yyyy", us), "" };
            foreach (var d in day.OrderBy(x => Convert.ToInt64(x["t"])))
            {
                lines.Add(when(d).ToString("hh:mm:ss tt", us) + "   " + Convert.ToString(d["name"]) + " " + Convert.ToString(d["what"]) + (d.ContainsKey("bell") && (bool)d["bell"] ? "   (bell)" : ""));
                if (d.ContainsKey("sub")) lines.Add("              " + Convert.ToString(d["sub"]));
            }
            write(date.ToString("yyyy-MM-dd dddd", us) + ".txt", lines);
        };
        if (Directory.Exists(P("old"))) foreach (var f in Directory.GetFiles(P("old"), "*.jsonl")) // days that moved out of the log: written once, they don't change anymore
        {
            var date = DayOf(f); if (date == DateTime.MaxValue) continue; string name = date.ToString("yyyy-MM-dd dddd", us) + ".txt";
            if (File.Exists(Path.Combine(dir, name)) && File.GetLastWriteTimeUtc(Path.Combine(dir, name)) >= File.GetLastWriteTimeUtc(f)) { written.Add(name); continue; }
            var rows = new List<Dictionary<string, object>>(); foreach (var l in File.ReadLines(f)) try { var d = Json.Deserialize<Dictionary<string, object>>(l); Convert.ToInt64(d["t"]); rows.Add(d); } catch { }
            writeDay(date, LogLines(rows.OrderBy(d => Convert.ToInt64(d["t"])).ToList()));
        }
        foreach (var day in Activity().GroupBy(d => when(d).Date)) if (!written.Contains(day.Key.ToString("yyyy-MM-dd dddd", us) + ".txt")) writeDay(day.Key, day);
        var own = new List<string> { "What the helper itself did (newest last)", "" }; try { own.AddRange(File.ReadLines(P("helper.log")).Reverse().Take(2000).Reverse()); } catch { }
        write("Helper.txt", own);
        foreach (var f in Directory.GetFiles(dir, "*.txt")) if (!written.Contains(Path.GetFileName(f))) File.Delete(f); // days that are gone from the log
        return dir;
    }
    // A log over 50,000 lines: the oldest whole days move to a file of their own (helper\old\2026-12-18.jsonl), so the log stays
    // quick and nothing is ever dropped. First the day's file is written, then the lines leave the log: stopping halfway loses nothing
    static DateTime When(long t) { return new DateTime(1970, 1, 1, 0, 0, 0, DateTimeKind.Utc).AddMilliseconds(t).ToLocalTime(); }
    static DateTime DayOf(string file) { DateTime d; string n = Path.GetFileName(file); return n.Length >= 10 && DateTime.TryParseExact(n.Substring(0, 10), "yyyy-MM-dd", System.Globalization.CultureInfo.InvariantCulture, System.Globalization.DateTimeStyles.None, out d) ? d : DateTime.MaxValue; }
    static List<string> PutAway(List<string> lines)
    {
        var days = lines.GroupBy(l => When(Convert.ToInt64(Json.Deserialize<Dictionary<string, object>>(l)["t"])).Date).OrderBy(g => g.Key).ToList(); int left = lines.Count; var gone = new HashSet<DateTime>();
        Directory.CreateDirectory(P("old"));
        foreach (var day in days)
        {
            if (left <= 40000 || day.Key >= DateTime.Today) break;
            string file = Path.Combine(P("old"), day.Key.ToString("yyyy-MM-dd", System.Globalization.CultureInfo.InvariantCulture) + ".jsonl");
            var all = (File.Exists(file) ? File.ReadAllLines(file) : new string[0]).Concat(day).Distinct().ToList();
            Save(file, string.Join(Environment.NewLine, all) + Environment.NewLine);
            if (File.ReadAllLines(file).Length != all.Count) break; // not all of it is there: it stays in the log
            gone.Add(day.Key); left -= day.Count();
        }
        return days.Where(g => !gone.Contains(g.Key)).SelectMany(g => g).ToList();
    }
    static void PruneOnly()
    {
        try
        {
            if (!File.Exists(P("activity.jsonl"))) return;
            int days = KeepDays; long cut = days > 0 ? Now() - days * 86400000L : 0;
            Locked(() =>
            {
                var all = File.ReadAllLines(P("activity.jsonl"));
                var keep = all.Where(l => { try { return Convert.ToInt64(Json.Deserialize<Dictionary<string, object>>(l)["t"]) >= cut; } catch { return false; } }).ToList();
                if (keep.Count > 50000) keep = PutAway(keep);
                if (keep.Count != all.Length) Save(P("activity.jsonl"), string.Join(Environment.NewLine, keep) + (keep.Count > 0 ? Environment.NewLine : ""));
                if (days > 0 && Directory.Exists(P("old"))) foreach (var f in Directory.GetFiles(P("old"), "*.jsonl")) if (DayOf(f) < When(cut).Date) File.Delete(f); // "Delete stats after" counts for these too
            });
        }
        catch { }
    }
    // What Roblarx saw while the browser was open, so this list has no gaps. The same moment is never listed twice
    // (Roblarx also has what the helper told it before)
    // Rows Roblarx took back (someone never really left): gone here too
    static void Undo(System.Collections.ArrayList list)
    {
        var gone = new HashSet<string>(list.OfType<Dictionary<string, object>>().Where(d => d.ContainsKey("id") && d.ContainsKey("t")).Select(d => Convert.ToString(d["id"]) + "|" + Convert.ToInt64(d["t"])));
        Locked(() =>
        {
            if (!File.Exists(P("activity.jsonl"))) return; var all = File.ReadAllLines(P("activity.jsonl"));
            var keep = all.Where(l => { try { var d = Json.Deserialize<Dictionary<string, object>>(l); return !gone.Contains(Convert.ToString(d["id"]) + "|" + Convert.ToInt64(d["t"])); } catch { return false; } }).ToList();
            if (keep.Count != all.Length) File.WriteAllLines(P("activity.jsonl"), keep);
        });
    }
    // What the list shows: everything, AFK too. Only a line from an older version that says where they already were is left out. Nothing is deleted
    static List<Dictionary<string, object>> LogLines(List<Dictionary<string, object>> list) // oldest first
    {
        var last = new Dictionary<string, Dictionary<string, object>>(); var show = new List<Dictionary<string, object>>(); Func<Dictionary<string, object>, string, string> get = (d, k) => { object v; return d.TryGetValue(k, out v) && v != null ? Convert.ToString(v) : ""; };
        foreach (var e in list)
        {
            string id = get(e, "id"), sub = get(e, "sub"); Dictionary<string, object> was; last.TryGetValue(id, out was); last[id] = e;
            if (!e.ContainsKey("game") || IsAfk(sub) || IsAfkGame(get(e, "game")) || !InPlace(was, get(e, "k"), sub)) show.Add(e);
        }
        return show;
    }
    static int TakeActivity(object rows)
    {
        var list = rows as System.Collections.ArrayList; if (list == null || list.Count == 0) return 0;
        Locked(() =>
        {
            Func<Dictionary<string, object>, string> key = d => Convert.ToString(d["id"]) + "|" + (d.ContainsKey("game") ? "game " + Convert.ToString(d["game"]) + (d.ContainsKey("sub") && Convert.ToString(d["sub"]) != "Main Game" ? "|" + d["sub"] : "") : Convert.ToString(d["what"]));
            var have = new Dictionary<string, List<long>>();
            if (File.Exists(P("activity.jsonl"))) foreach (var l in File.ReadLines(P("activity.jsonl"))) try { var d = Json.Deserialize<Dictionary<string, object>>(l); List<long> at; if (!have.TryGetValue(key(d), out at)) have[key(d)] = at = new List<long>(); at.Add(Convert.ToInt64(d["t"])); } catch { }
            var add = new List<string>();             foreach (var o in list)
            {
                var d = o as Dictionary<string, object>; if (d == null || !d.ContainsKey("id") || !d.ContainsKey("t") || !d.ContainsKey("what") || !d.ContainsKey("name")) continue;
                long t = Convert.ToInt64(d["t"]); List<long> at; if (!have.TryGetValue(key(d), out at)) have[key(d)] = at = new List<long>();
                if (at.Any(x => Math.Abs(x - t) < 15000)) continue;
                at.Add(t); add.Add(Json.Serialize(d));
            }
            if (add.Count > 0) File.AppendAllLines(P("activity.jsonl"), add);
        });
        return list.Count;
    }
    public static HashSet<string> Belled() { var cfg = Config(); return new HashSet<string>(cfg == null ? new List<string>() : Ids(cfg, "picked")); } // your bell people (from Roblarx)
    static readonly List<Dictionary<string, object>> read = new List<Dictionary<string, object>>(); static long readTo; static string readStart = "", readEnd = ""; static readonly System.Web.Script.Serialization.JavaScriptSerializer Own = new System.Web.Script.Serialization.JavaScriptSerializer();
    public static DateTime ActivityChanged { get { try { return File.GetLastWriteTimeUtc(P("activity.jsonl")); } catch { return DateTime.MinValue; } } }
    public static List<Dictionary<string, object>> Activity() // everything kept, newest first
    {
        var list = new List<Dictionary<string, object>>(); int days = KeepDays; long from = days > 0 ? Now() - days * 86400000L : 0;
        lock (read)
        {
            try
            {
                using (var f = new FileStream(P("activity.jsonl"), FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete))
                {
                    Func<long, string> before = at => { var b = new byte[(int)Math.Min(120, at)]; f.Position = at - b.Length; f.Read(b, 0, b.Length); return Convert.ToBase64String(b); };
                    if (f.Length < readTo || (readTo > 0 && (before(readTo) != readEnd || before(Math.Min(120, readTo)) != readStart))) { read.Clear(); readTo = 0; } // rewritten (entries deleted): from the top
                    f.Position = readTo; var fresh = new byte[f.Length - readTo]; int got = 0, n; while (got < fresh.Length && (n = f.Read(fresh, got, fresh.Length - got)) > 0) got += n;
                    int end = Array.LastIndexOf(fresh, (byte)10, got - 1 < 0 ? 0 : got - 1) + 1; if (got == 0) end = 0; readTo += end; readEnd = before(readTo); readStart = before(Math.Min(120, readTo)); // whole lines only
                    foreach (var l in Encoding.UTF8.GetString(fresh, 0, end).Split('\n')) { if (l.Trim() == "") continue; try { var d = Own.Deserialize<Dictionary<string, object>>(l); Convert.ToInt64(d["t"]); read.Add(d); } catch { } }
                }
            }
            catch { }
            list.AddRange(read.Where(d => Convert.ToInt64(d["t"]) >= from));
        }
        return LogLines(list.OrderBy(d => Convert.ToInt64(d["t"])).ToList()).AsEnumerable().Reverse().ToList();
    }
    // A friend who was already in the server this person just joined (for "Kai joined Ari in <game>"), or null
    static string HostOf(string id, Dictionary<string, string> before, Dictionary<string, object> cfg)
    {
        string now; if (!last.TryGetValue(id, out now)) return null; var p = now.Split('|'); if (p.Length < 3 || p[0] != "2" || p[2] == "") return null;
        foreach (var kv in before) { if (kv.Key == id) continue; var q = kv.Value.Split('|'); string cur; if (q.Length >= 3 && q[0] == "2" && q[2] == p[2] && last.TryGetValue(kv.Key, out cur) && cur == kv.Value) return NameOf(cfg, kv.Key); }
        return null;
    }
    static string NameOf(Dictionary<string, object> cfg, string id)
    {
        object n; var names = cfg != null && cfg.TryGetValue("names", out n) ? n as Dictionary<string, object> : null; object v;
        return names != null && names.TryGetValue(id, out v) ? Convert.ToString(v) : "Someone";
    }
    public static void Note(string text)
    {
        try { Directory.CreateDirectory(Dir); File.AppendAllText(P("helper.log"), DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss") + "  " + text + Environment.NewLine); } catch { }
    }
    public static void Status(bool loggedIn, string problem)
    {
        try { File.WriteAllText(P("status.json"), Json.Serialize(new Dictionary<string, object> { { "at", Now() }, { "loggedIn", loggedIn }, { "problem", problem ?? "" } })); } catch { }
    }
    public static long Now() { return (long)(DateTime.UtcNow - new DateTime(1970, 1, 1)).TotalMilliseconds; }
    // Is Roblarx (the browser) running right now? Then it does the notifying.
    // (active.txt: when it last talked to us + which program it is, so closing it is noticed at once, not 2.5 minutes later)
    public static bool BrowserOn()
    {
        try
        {
            var p = File.ReadAllText(P("active.txt")).Split('|'); if (Now() - long.Parse(p[0]) >= 150000) return false;
            if (p.Length < 2) return true;
            try { using (var b = System.Diagnostics.Process.GetProcessById(int.Parse(p[1]))) return !b.HasExited; } catch (ArgumentException) { return false; } catch { return true; }
        }
        catch { return false; }
    }
    [System.Runtime.InteropServices.DllImport("ntdll.dll")] static extern int NtQueryInformationProcess(IntPtr process, int kind, IntPtr[] info, int size, out int used);
    static string BrowserId() // the program that started this link: the browser (it may go through cmd). "" = couldn't tell
    {
        try
        {
            var p = System.Diagnostics.Process.GetCurrentProcess();
            for (int i = 0; i < 4; i++)
            {
                var info = new IntPtr[6]; int used; if (NtQueryInformationProcess(p.Handle, 0, info, IntPtr.Size * 6, out used) != 0) return "";
                p = System.Diagnostics.Process.GetProcessById(info[5].ToInt32());
                if (p.ProcessName != "cmd" && p.ProcessName != "conhost") return p.Id.ToString();
            }
        }
        catch { }
        return "";
    }

    // ---------- One check: who's online / in which game; changes go into the log ----------
    static readonly Dictionary<string, string> last = new Dictionary<string, string>(); // id -> "type|universe|server"
    static readonly Dictionary<string, long> toldAt = new Dictionary<string, long>(); static long lastCheck; // no-spam guards
    static bool loaded;
    static readonly Dictionary<string, long> seenAt = new Dictionary<string, long>(); // id -> when we last saw them (so time in between counts)
    // One full round, exactly like the running helper does it (used by the automatic checks): look up, decide the
    // notifications, write Activity. Returns the notification texts.
    // Roblarx (the browser) tells where everyone is right now ("now"): take it over, so closing the browser never looks
    // like everyone just changed (that used to reset play times)
    static long nowAt, lastPrune;
    public static void Take() { TakeOver(Config()); }
    static void TakeOver(Dictionary<string, object> cfg)
    {
        object at, nw; if (cfg == null || !cfg.TryGetValue("at", out at) || Convert.ToInt64(at) <= nowAt || !cfg.TryGetValue("now", out nw) || !(nw is Dictionary<string, object>)) return;
        nowAt = Convert.ToInt64(at); lastCheck = Math.Max(lastCheck, nowAt); // what Roblarx just saw counts as a check: changes right after the browser closes are still announced
        Check(new string[0]); // make sure what it saw before is loaded first
        object sb; var subs = cfg.TryGetValue("subs", out sb) ? sb as Dictionary<string, object> : null;
        object af; var afks = cfg.TryGetValue("afk", out af) ? af as Dictionary<string, object> : null;
        object ck; var clocks = cfg.TryGetValue("clocks", out ck) ? ck as Dictionary<string, object> : null; var lookedAt = new Dictionary<string, long>(seenAt);
        if (afks != null && clocks == null) foreach (var kv in afks) { var a = kv.Value as System.Collections.ArrayList; long mineToo; if (a != null && a.Count > 2 && !(seenAt.TryGetValue(kv.Key, out mineToo) && mineToo > nowAt)) afkOn[kv.Key] = Convert.ToInt64(a[0]) + "|" + (Convert.ToInt32(a[1]) == 1 ? "1" : "0") + "|" + Convert.ToString(a[2]); }
        foreach (var kv in (Dictionary<string, object>)nw)
        {
            long mine; if (seenAt.TryGetValue(kv.Key, out mine) && mine > nowAt) continue; // the helper saw them after the browser did (it restarted later): its own info is newer
            last[kv.Key] = Convert.ToString(kv.Value); seenAt[kv.Key] = nowAt;
            object sub; if (subs != null && subs.TryGetValue(kv.Key, out sub)) subNow[kv.Key] = Convert.ToString(sub); else subNow.Remove(kv.Key); // not told which place = not known, so finding out later isn't "moving"
        }
        if (clocks != null) foreach (var kv in clocks) TakeClocks(kv.Key, kv.Value as System.Collections.ArrayList, lookedAt);
        asked.Clear(); FromLog();
        SaveSeen();
    }
    // No repeats: another server of the same game, or coming back to it within 10 minutes (AFK worlds do this all day), isn't
    // "joined" again; a short blip offline isn't "online" again
    const long Return = 600000;
    static readonly Dictionary<string, string> leftGame = new Dictionary<string, string>(), leftAfk = new Dictionary<string, string>(), subNow = new Dictionary<string, string>(); // id -> "universe|when they left it|its sub-place", the same for AFK worlds only, id -> the sub-place they're in
    static bool IsAfkGame(string name) { return Regex.IsMatch(name, @"(^|[^a-z])(afk|a\.\s?f\.\s?k|a f k([^a-z]|$)|away from (the )?keyboard)", RegexOptions.IgnoreCase); } // a whole game that's called AFK
    // A part of a game where people only idle: "AFK World", "Volleyball Legends: Idle", "Idle Zone" (the same rule as in Roblarx)
    static bool IsAfk(string sub) { return IsAfkGame(sub) || Regex.IsMatch(sub, @"(^|[-\u2013\u2014|:\u2022(\[]\s*)(the\s+)?(idle|idling|idlers?|inactive|away)(\s+(world|place|zone|area|room|lobby|server|map|farm|spot|land|island|lounge|corner|realm|dimension|hub|mode|chamber|grounds?|space|spawn))?\s*\d*\s*[)\]]?\s*$", RegexOptions.IgnoreCase); }
    static readonly Dictionary<string, long> offAt = new Dictionary<string, long>();
    // AFKers: since when someone is AFK, through every rejoin ("when|seen starting?|game"). Shared with Roblarx both ways
    static readonly Dictionary<string, string> afkOn = new Dictionary<string, string>();
    // Since when someone is in their game ("universe|when|seen starting?") and in this exact place of it ("universe|when|seen?|place")
    static readonly Dictionary<string, string> sinceOn = new Dictionary<string, string>(), placeOn = new Dictionary<string, string>();
    static bool Holds(Dictionary<string, string> d, string id, string universe) { string v; return d.TryGetValue(id, out v) && v.StartsWith(universe + "|"); }
    // ---------- The same times here and in Roblarx, always ----------
    // Two starts for the same thing: is theirs better? t = start, x = really seen starting, s = when that one last looked.
    // Roblarx has exactly the same rule (core/logic.js, takeTheirs), so both always end up with the same answer
    public static bool TakeTheirs(long mt, bool mx, long ms, long ot, bool ox, long os)
    {
        if (os < mt - 1800000) return false; if (ms < ot - 1800000) return true;
        if (mx != ox) return ox;
        if (ox) return Math.Abs(ot - mt) < 180000 ? ot < mt : ot > mt;
        return ot < mt;
    }
    // Roblarx's times for one person: [game, server, last looked, joined, seen?, place, in this place since, seen?, AFK since, seen?]
    static void TakeClocks(string id, System.Collections.ArrayList c, Dictionary<string, long> lookedAt)
    {
        string s, sub, v; if (c == null || c.Count < 10 || !last.TryGetValue(id, out s)) return; var now = s.Split('|'); string uni = Convert.ToString(c[0]); if (now[0] != "2" || now.Length < 2 || now[1] != uni) return; // only about the game they're in now
        long mine; lookedAt.TryGetValue(id, out mine); long os = Convert.ToInt64(c[2]); if (!subNow.TryGetValue(id, out sub)) sub = "";
        Func<int, long> at = i => Convert.ToInt64(c[i]); Func<int, bool> seen = i => Convert.ToInt32(c[i]) == 1;
        Func<string, int, int, bool> better = (old, t, i) => { if (at(i) <= 0) return false; if (old == null) return true; var o = old.Split('|'); return TakeTheirs(long.Parse(o[t]), o[t + 1] == "1", mine, at(i), seen(i + 1), os); };
        if (better(Holds(sinceOn, id, uni) ? sinceOn[id] : null, 1, 3)) sinceOn[id] = uni + "|" + at(3) + "|" + (seen(4) ? 1 : 0);
        if (Convert.ToString(c[5]) != sub) return;
        bool here = Holds(placeOn, id, uni) && placeOn[id].Split(new[] { '|' }, 4)[3] == sub; if (better(here ? placeOn[id] : null, 1, 6)) placeOn[id] = uni + "|" + at(6) + "|" + (seen(7) ? 1 : 0) + "|" + sub;
        if (IsAfk(sub) && better(afkOn.TryGetValue(id, out v) ? v : null, 0, 8)) { string game = v != null && v.Split(new[] { '|' }, 3).Length > 2 ? v.Split(new[] { '|' }, 3)[2] : ""; afkOn[id] = at(8) + "|" + (seen(9) ? 1 : 0) + "|" + (game != "" ? game : GameName(id)); }
    }
    // Still only a guess for someone? What the log saw in this same visit is used, for everybody (asked once per guess, and again at every sync)
    static readonly HashSet<string> asked = new HashSet<string>();
    static void FromLog()
    {
        Dictionary<string, List<Dictionary<string, object>>> log = null;
        foreach (var id in last.Keys.ToList())
        {
            string s = last[id], sub, at; if (!s.StartsWith("2|") || !subNow.TryGetValue(id, out sub)) continue; string uni = s.Split('|')[1]; if (uni == "" || !Holds(sinceOn, id, uni)) continue;
            bool have = Holds(placeOn, id, uni) && placeOn[id].Split(new[] { '|' }, 4)[3] == sub; at = have ? placeOn[id] : ""; long joined = long.Parse(sinceOn[id].Split('|')[1]), guess = have ? long.Parse(at.Split('|')[1]) : long.MaxValue;
            if (!(have && at.Split('|')[2] == "1") && asked.Add(id + "|" + sinceOn[id] + "|" + at))
            {
                if (log == null)
                {
                    log = new Dictionary<string, List<Dictionary<string, object>>>();
                    try { foreach (var l in File.ReadAllLines(P("activity.jsonl")).Reverse()) try { var d = Json.Deserialize<Dictionary<string, object>>(l); string who = Convert.ToString(d["id"]); List<Dictionary<string, object>> mine; if (!log.TryGetValue(who, out mine)) log[who] = mine = new List<Dictionary<string, object>>(); mine.Add(d); } catch { } } catch { }
                }
                List<Dictionary<string, object>> rows; if (log.TryGetValue(id, out rows)) foreach (var d in rows.OrderByDescending(r => Convert.ToInt64(r["t"])))
                {
                    object k, w; long t = Convert.ToInt64(d["t"]); if (t < joined - 5000) break; // before this visit
                    if (!d.TryGetValue("k", out k) || Convert.ToString(k) == "") { if (IsAfk(sub)) continue; break; } // "left their game" inside this visit only means they went AFK: look further back
                    string place = d.TryGetValue("sub", out w) ? Convert.ToString(w) : ""; if (place.StartsWith("Sub-place: ")) place = place.Substring(11);
                    if (Convert.ToString(k) == uni && place == sub && t < guess) placeOn[id] = uni + "|" + t + "|1|" + sub; // the last place they went to in this visit
                    break;
                }
            }
            // AFK since: never a guess when we know when they went into this place
            string afk; if (IsAfk(sub) && Holds(placeOn, id, uni) && placeOn[id].Split('|')[2] == "1" && afkOn.TryGetValue(id, out afk) && afk.Split('|')[1] != "1" && long.Parse(placeOn[id].Split('|')[1]) <= long.Parse(afk.Split('|')[0])) afkOn[id] = placeOn[id].Split('|')[1] + "|1|" + afk.Split(new[] { '|' }, 3)[2];
            // Joined and went straight to the AFK place (within a minute): AFK since they joined, the same as their playtime (Roblarx does the same: logic.js, straight)
            if (IsAfk(sub) && sinceOn[id].Split('|')[2] == "1" && afkOn.TryGetValue(id, out afk) && afk.Split('|')[1] == "1") { long into = long.Parse(afk.Split('|')[0]), came = long.Parse(sinceOn[id].Split('|')[1]); if (into > came && into - came < 60000) afkOn[id] = came + "|1|" + afk.Split(new[] { '|' }, 3)[2]; }
        }
    }
    static string GameName(string id) { object af, a; var cfg = Config(); var all = cfg != null && cfg.TryGetValue("afk", out af) ? af as Dictionary<string, object> : null; var l = all != null && all.TryGetValue(id, out a) ? a as System.Collections.ArrayList : null; return l != null && l.Count > 2 ? Convert.ToString(l[2]) : ""; }
    // Ours, for Roblarx, in the same order
    static Dictionary<string, object> Clocks()
    {
        var outp = new Dictionary<string, object>(); Dictionary<string, Dictionary<string, object>> all; try { all = Json.Deserialize<Dictionary<string, Dictionary<string, object>>>(File.ReadAllText(P("seen.json"))); } catch { return outp; }
        foreach (var kv in all)
        {
            var now = Convert.ToString(kv.Value["s"]).Split('|'); if (now[0] != "2" || now.Length < 3 || now[1] == "") continue; object b, p, k, u; string sub = kv.Value.TryGetValue("u", out u) ? Convert.ToString(u) : "";
            var B = (kv.Value.TryGetValue("b", out b) ? Convert.ToString(b) : "").Split('|'); var Pl = (kv.Value.TryGetValue("p", out p) ? Convert.ToString(p) : "").Split(new[] { '|' }, 4); var K = (kv.Value.TryGetValue("k", out k) ? Convert.ToString(k) : "").Split('|');
            bool bOk = B.Length > 2 && B[0] == now[1], pOk = Pl.Length > 3 && Pl[0] == now[1] && Pl[3] == sub, kOk = K.Length > 2 && IsAfk(sub);
            outp[kv.Key] = new object[] { now[1], now[2], Convert.ToInt64(kv.Value["t"]), bOk ? long.Parse(B[1]) : 0L, bOk && B[2] == "1" ? 1 : 0, sub, pOk ? long.Parse(Pl[1]) : 0L, pOk && Pl[2] == "1" ? 1 : 0, kOk ? long.Parse(K[0]) : 0L, kOk && K[1] == "1" ? 1 : 0 };
        }
        return outp;
    }
    static bool StillAfk(string id)
    {
        string s, sub, gone; if (last.TryGetValue(id, out s) && s.StartsWith("2|") && subNow.TryGetValue(id, out sub) && IsAfk(sub)) return true;
        return leftAfk.TryGetValue(id, out gone) && Now() - long.Parse(gone.Split('|')[1]) < 120000; // in the middle of a rejoin
    }
    // Who's AFK right now, longest first: { name, game, since when, seen starting }
    // A sub-place's name without the game's name in front: "Volleyball Legends: Idle" in Volleyball Legends = "Idle" (the same as in Roblarx)
    static string ShortPlace(string game, string sub)
    {
        Func<string, string> plain = s => Regex.Replace((s ?? "").ToLowerInvariant(), "[^a-z0-9]+", ""); var m = Regex.Match(sub, @"^(.+?)\s*[:|\u2013\u2014-]\s*(.+)$");
        return m.Success && plain(m.Groups[1].Value) != "" && plain(game).Contains(plain(m.Groups[1].Value)) ? m.Groups[2].Value : sub;
    }
    public static List<object[]> AfkNow(bool everyone)
    {
        var list = new List<object[]>(); var cfg = Config(); var bells = new HashSet<string>(Ids(cfg, "picked")); Dictionary<string, Dictionary<string, object>> all;
        try { all = Json.Deserialize<Dictionary<string, Dictionary<string, object>>>(File.ReadAllText(P("seen.json"))); } catch { return list; }
        foreach (var kv in all) { object k; if (!kv.Value.TryGetValue("k", out k) || (!everyone && !bells.Contains(kv.Key))) continue; var p = Convert.ToString(k).Split(new[] { '|' }, 3); object u, left; string game = p.Length > 2 ? p[2] : "", sub = kv.Value.TryGetValue("u", out u) ? Convert.ToString(u) : "";
            if (!IsAfk(sub) && kv.Value.TryGetValue("a", out left)) { var l = Convert.ToString(left).Split(new[] { '|' }, 3); sub = l.Length > 2 ? l[2] : ""; } // in the middle of a rejoin: where they just were
            list.Add(new object[] { NameOf(cfg, kv.Key), game, long.Parse(p[0]), p[1] == "1", sub == "AFK" && IsAfkGame(game) ? "" : ShortPlace(game, sub) }); }
        return list.OrderBy(x => (long)x[2]).ToList();
    }
    public static string Ticking(long since, bool exact) { var t = TimeSpan.FromMilliseconds(Math.Max(0, Now() - since)); return (int)t.TotalHours + ":" + t.Minutes.ToString("00") + ":" + t.Seconds.ToString("00") + (exact ? "" : "+"); }
    static void SaveSeen()
    {
        try
        {
            Save(P("seen.json"), Json.Serialize(last.ToDictionary(kv => kv.Key, kv =>
            {
                var d = new Dictionary<string, object> { { "s", kv.Value }, { "t", seenAt.ContainsKey(kv.Key) ? seenAt[kv.Key] : 0 } }; string v; long o;
                if (leftGame.TryGetValue(kv.Key, out v)) d["l"] = v; if (leftAfk.TryGetValue(kv.Key, out v)) d["a"] = v; if (subNow.TryGetValue(kv.Key, out v)) d["u"] = v; if (offAt.TryGetValue(kv.Key, out o)) d["o"] = o; if (StillAfk(kv.Key) && afkOn.TryGetValue(kv.Key, out v)) d["k"] = v; if (kv.Value.StartsWith("2|")) { if (sinceOn.TryGetValue(kv.Key, out v)) d["b"] = v; if (placeOn.TryGetValue(kv.Key, out v)) d["p"] = v; } return d;
            })));
        }
        catch { }
    }
    public static List<string> Cycle(IEnumerable<string> ids)
    {
        Check(new string[0]); // loads what it saw before
        var cfg = Config(); TakeOver(cfg); var before = new Dictionary<string, string>(last);
        var ch = Check(ids); if (ch == null || cfg == null) return new List<string>();
        var news = News(ch, cfg, before).ToList(); Remember(ch, cfg, before, news);
        return news.Select(n => n[1]).ToList();
    }
    public static List<Dictionary<string, object>> Check(IEnumerable<string> ids)
    {
        string cookie = Login();
        if (cookie == null) { Status(false, "no login"); return null; }
        if (!loaded) { loaded = true; try { var saved = Json.Deserialize<Dictionary<string, Dictionary<string, object>>>(File.ReadAllText(P("seen.json"))); foreach (var kv in saved) { last[kv.Key] = Convert.ToString(kv.Value["s"]); seenAt[kv.Key] = Convert.ToInt64(kv.Value["t"]); object x; if (kv.Value.TryGetValue("k", out x)) afkOn[kv.Key] = Convert.ToString(x); if (kv.Value.TryGetValue("l", out x)) leftGame[kv.Key] = Convert.ToString(x); if (kv.Value.TryGetValue("a", out x)) leftAfk[kv.Key] = Convert.ToString(x); if (kv.Value.TryGetValue("u", out x)) subNow[kv.Key] = Convert.ToString(x); if (kv.Value.TryGetValue("o", out x)) offAt[kv.Key] = Convert.ToInt64(x); if (kv.Value.TryGetValue("b", out x)) sinceOn[kv.Key] = Convert.ToString(x); if (kv.Value.TryGetValue("p", out x)) placeOn[kv.Key] = Convert.ToString(x); } } catch { } } // survives restarts
        var changed = new List<Dictionary<string, object>>(); string mine = MyId;
        foreach (var part in ids.Distinct().Select((x, i) => new { x, i }).GroupBy(z => z.i / 50).Select(g => g.Select(z => z.x).ToList()))
        {
            string text;
            try { text = Ask("https://presence.roblox.com/v1/presence/users", "{\"userIds\":[" + string.Join(",", part) + "]}", cookie); }
            catch (Exception e) { Status(e.Message != "signed out", e.Message); Note("check failed: " + e.Message); return null; }
            var r = Json.Deserialize<Dictionary<string, object>>(text); object list;
            if (r == null || !r.TryGetValue("userPresences", out list)) continue;
            foreach (Dictionary<string, object> p in (System.Collections.ArrayList)list)
            {
                Func<string, string> f = k => { object v; return p.TryGetValue(k, out v) && v != null ? Convert.ToString(v) : ""; };
                if (f("userId") == mine) { try { SawMe(mine, f("userPresenceType"), f("universeId"), f("rootPlaceId"), f("lastLocation")); } catch { } continue; } // you: only for your playtime, never in the log
                string id = f("userId"), now = f("userPresenceType") + "|" + f("universeId") + "|" + f("gameId"), was; long prev;
                seenAt.TryGetValue(id, out prev); seenAt[id] = Now();
                if (last.TryGetValue(id, out was) && was == now)
                {
                    if (now.StartsWith("2|"))
                    {
                        string u2 = f("universeId"), s2; if (!subNow.TryGetValue(id, out s2)) s2 = ""; long from = prev > 0 ? prev : Now();
                        if (!Holds(sinceOn, id, u2)) sinceOn[id] = u2 + "|" + from + "|0"; if (!Holds(placeOn, id, u2)) placeOn[id] = u2 + "|" + from + "|0|" + s2;
                        if (!afkOn.ContainsKey(id) && StillAfk(id)) { var at = placeOn[id].Split(new[] { '|' }, 4); afkOn[id] = at[1] + "|" + at[2] + "|" + f("lastLocation"); } // this place counts as AFK only since an update: from when they went in
                    }
                    continue;
                }
                last[id] = now;
                string type = f("userPresenceType"), uni = f("universeId"), named = type == "2" ? SubPlace(uni, f("placeId"), f("rootPlaceId")) : "", left, wasSub; long off;
                string sub = named == "" && type == "2" && IsAfkGame(f("lastLocation")) ? "AFK" : named; // a game that's called AFK counts as an AFK world
                var old = (was ?? "").Split('|'); string wasType = old[0], wasUni = old.Length > 1 ? old[1] : "";
                bool knew = subNow.TryGetValue(id, out wasSub); if (!knew) wasSub = sub; subNow[id] = sub;
                if (wasType == "2" && type != "2") leftGame[id] = wasUni + "|" + Now() + "|" + wasSub;
                bool hop = wasType == "2" && type == "2" && uni != "" && uni == wasUni, moved = hop && sub != wasSub, back = false, blip = wasType == "0" && offAt.TryGetValue(id, out off) && Now() - off < Return;
                if (!hop && type == "2" && uni != "" && leftGame.TryGetValue(id, out left)) { var p2 = left.Split(new[] { '|' }, 3); back = wasType != "2" && p2[0] == uni && Now() - long.Parse(p2[1]) < Return; if (back) moved = sub != (p2.Length > 2 ? p2[2] : ""); }
                // An AFK world they left a moment ago, and they're in it again: only the rejoin (often by way of the main place)
                long afkSince = 0; string afk;
                if (moved && leftAfk.TryGetValue(id, out afk)) { var p3 = afk.Split(new[] { '|' }, 3); if (p3[0] == uni && p3[2] == sub && Now() - long.Parse(p3[1]) < Return) afkSince = long.Parse(p3[1]); }
                if (wasType == "2" && IsAfk(wasSub) && !(hop && sub == wasSub)) leftAfk[id] = wasUni + "|" + Now() + "|" + wasSub; else if (afkSince > 0) leftAfk.Remove(id);
                if (type == "2" && leftAfk.TryGetValue(id, out afk) && !afk.StartsWith(uni + "|")) leftAfk.Remove(id); // another game: that's a real switch
                bool looked = Now() - prev <= 1800000, saw = was != null && Now() - prev < 360000; // nobody looked for a long time and it's another server: could be a new visit
                if (type == "2") // since when in this game, and in this exact place (for everyone, not only AFK ones)
                {
                    string lg3; bool stay = looked && (hop || (wasType != "2" && leftGame.TryGetValue(id, out lg3) && lg3.StartsWith(uni + "|") && Now() - long.Parse(lg3.Split('|')[1]) < 180000));
                    if (!stay || !Holds(sinceOn, id, uni)) sinceOn[id] = uni + "|" + Now() + "|" + (saw && !stay ? "1" : "0");
                    if (!stay || moved || !Holds(placeOn, id, uni)) placeOn[id] = uni + "|" + Now() + "|" + (saw && knew || saw && !hop ? "1" : "0") + "|" + sub;
                }
                if (type == "2" && IsAfk(sub)) // AFK now: the clock goes on if it's the same AFK world, otherwise it starts here
                {
                    string was2; var lg2 = wasType != "2" && leftGame.TryGetValue(id, out was2) ? was2.Split(new[] { '|' }, 3) : null;
                    bool same = (hop && IsAfk(wasSub) && knew && looked) || afkSince > 0 || (lg2 != null && lg2[0] == uni && lg2.Length > 2 && IsAfk(lg2[2]) && Now() - long.Parse(lg2[1]) < Return);
                    if (same && !afkOn.ContainsKey(id) && Holds(placeOn, id, uni)) { var at = placeOn[id].Split(new[] { '|' }, 4); afkOn[id] = at[1] + "|" + at[2] + "|" + f("lastLocation"); }
                    else if (!same || !afkOn.ContainsKey(id)) afkOn[id] = Now() + "|" + (!same && was != null && knew && Now() - prev < 360000 ? "1" : "0") + "|" + f("lastLocation");
                }
                if (type == "0") offAt[id] = Now();
                // afk = an AFK world (or the main place of a game they were only AFK in: the rejoin passing through), unless they came from another game
                string gone; var lg = wasType != "2" && leftGame.TryGetValue(id, out gone) ? gone.Split(new[] { '|' }, 3) : null;
                bool fromAfk = wasType == "2" ? IsAfk(wasSub) : lg != null && lg.Length > 2 && IsAfk(lg[2]) && Now() - long.Parse(lg[1]) < Return;
                bool onlyAfk = type == "2" && (IsAfk(sub) || (sub == "" && lg != null && lg[0] == uni && lg.Length > 2 && IsAfk(lg[2])));
                bool quiet = (hop && !moved) || (back && !moved) || afkSince > 0 || (blip && type == "1");
                changed.Add(new Dictionary<string, object> { { "t", Now() }, { "prev", prev }, { "id", id }, { "p", f("userPresenceType") }, { "k", f("universeId") }, { "g", f("gameId") }, { "n", f("lastLocation") }, { "pl", f("rootPlaceId") }, { "first", was == null }, { "pp", named != "" ? f("placeId") : "" }, { "sub", named == NoName ? "" : named }, { "isAfk", type == "2" && IsAfk(sub) }, { "fromAfk", fromAfk },
                     { "leftGame", wasType == "2" && !hop && !IsAfk(wasSub) }, { "moved", moved }, { "hop", hop }, { "quiet", quiet }, { "back", back }, { "afk", onlyAfk }, { "afkSince", afkSince } });
            }
        }
        FromLog();
        if (changed.Count > 0) Locked(() => File.AppendAllLines(P("events.jsonl"), changed.Select(c => Json.Serialize(c))), "events");
        SaveSeen();
        Status(true, "");
        return changed;
    }

    // Notifications while the browser is closed: someone you picked joined a game / came online
    public static IEnumerable<string[]> News(List<Dictionary<string, object>> changes, Dictionary<string, object> cfg, Dictionary<string, string> before)
    {
        var picked = new HashSet<string>(Ids(cfg, "picked"));
        foreach (var c in changes)
        {
            string id = (string)c["id"]; if (!picked.Contains(id) || (bool)c["first"] || (bool)c["quiet"] || (bool)c["back"] || (bool)c["afk"]) continue;
            string was; before.TryGetValue(id, out was); string wasType = (was ?? "").Split('|')[0], type = (string)c["p"];
            string name = NameOf(cfg, id);
            string game = (string)c["n"] != "" ? (string)c["n"] : "a game";
            if (type == "2" && wasType == "2" && (bool)c["moved"] && On(cfg, "subplaces", false) && !((bool)c["fromAfk"] && InMainPlace(c))) yield return new[] { id, name + " is now in " + game, "game", SubText(c) }; // "Switches sub-places" in Roblarx
            bool wantGame = On(cfg, "game", true), wantOnline = On(cfg, "online", true); // your switches in Roblarx (Settings > Notifications)
            string host = type == "2" ? HostOf(id, before, cfg) : null; // "joined Ari in <game>"
            if (type == "2" && wasType == "0" && wantGame && wantOnline) yield return new[] { id, name + (host != null ? " is on, joined " + host + " in " + game : " is on, playing " + game), "game", SubText(c) }; // straight into a game: both in one
            else if (type == "2" && wasType != "2" && wantGame) yield return new[] { id, name + (host != null ? " joined " + host + " in " + game : " joined " + game), "game", SubText(c) };
            else if (type == "2" && wasType == "0" && wantOnline) yield return new[] { id, name + " is online", "online" };
            else if (wasType == "0" && type != "0" && On(cfg, "online", true)) yield return new[] { id, name + " is online", "online" };
        }
    }

    // ---------- Your own games, for My Playtime: also while the browser is closed ----------
    // Roblox writes every join and leave in its own log files on this PC, also while nothing of Roblarx runs: read here, only for the account
    // Roblarx is used with. What Roblox shows for you during a normal check goes along (a phone or a console). Kept in mygames.json, 40 days
    static readonly Regex Joined = new Regex(@"^(\S+?Z),.*game_join_loadtime:.*?placeid:(\d+).*?universeid:(\d+).*?userid:(\d+)", RegexOptions.IgnoreCase);
    static string Logs { get { return Environment.GetEnvironmentVariable("ROBLARX_TEST_LOGS") ?? (Api != null ? "" : Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Roblox", "logs")); } } // tests never read the real ones
    const long Pause = 180000, Quiet = 2700000; static long gamesAt, meAt;
    static string MyId { get { object v; var c = Config(); return c != null && c.TryGetValue("me", out v) ? Convert.ToString(v) : ""; } }
    static long Num(Dictionary<string, object> d, string k) { object v; return d.TryGetValue(k, out v) && v != null ? Convert.ToInt64(v) : 0; }
    static string Str(Dictionary<string, object> d, string k) { object v; return d.TryGetValue(k, out v) && v != null ? Convert.ToString(v) : ""; }
    static List<Dictionary<string, object>> Rows(Dictionary<string, object> all) { object v; return all.TryGetValue("rows", out v) && v is System.Collections.ArrayList ? ((System.Collections.ArrayList)v).OfType<Dictionary<string, object>>().ToList() : new List<Dictionary<string, object>>(); }
    static bool TimeOf(string line, out long t)
    {
        t = 0; int z = line.IndexOf('Z'); DateTime d; if (z < 19 || z > 30 || !DateTime.TryParse(line.Substring(0, z + 1), System.Globalization.CultureInfo.InvariantCulture, System.Globalization.DateTimeStyles.AdjustToUniversal | System.Globalization.DateTimeStyles.AssumeUniversal, out d)) return false;
        t = (long)(d - new DateTime(1970, 1, 1, 0, 0, 0, DateTimeKind.Utc)).TotalMilliseconds; return true;
    }
    // One log file: from when to when in which game. Switching servers or places in between is still the same session
    static List<Dictionary<string, object>> Read(string file, bool open)
    {
        var found = new List<Dictionary<string, object>>(); Dictionary<string, object> on = null; long seen = 0, t;
        using (var r = new StreamReader(new FileStream(file, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete)))
            for (string line; (line = r.ReadLine()) != null;)
            {
                if (!TimeOf(line, out t)) continue;
                if (on != null && t - seen > Quiet) { on["to"] = seen; found.Add(on); on = new Dictionary<string, object>(on); on["from"] = t; } // nothing for 45 minutes: the PC slept
                seen = t; bool left = line.Contains("leaveUGCGameInternal") || line.Contains("returnToLuaApp") || (line.Contains("Client:Disconnect") && !(on != null && t - Num(on, "from") < 5000)); // right after a join, that's still the server you came from
                var m = left ? Match.Empty : line.IndexOf("game_join_loadtime", StringComparison.OrdinalIgnoreCase) < 0 ? Match.Empty : Joined.Match(line);
                if (on != null && (left || m.Success)) { on["to"] = t; found.Add(on); on = null; }
                if (m.Success && m.Groups[3].Value != "0") on = new Dictionary<string, object> { { "f", Path.GetFileName(file) }, { "u", m.Groups[4].Value }, { "k", m.Groups[3].Value }, { "from", t }, { "to", t } };
            }
        if (on != null) { bool now = open && Now() - seen < Quiet; on["to"] = now ? Now() : seen; if (now) on["live"] = true; found.Add(on); }
        var one = new List<Dictionary<string, object>>();
        foreach (var s in found) { var l = one.LastOrDefault(); if (l != null && Str(l, "k") == Str(s, "k") && Str(l, "u") == Str(s, "u") && Num(s, "from") - Num(l, "to") <= Pause) { l["to"] = s["to"]; if (s.ContainsKey("live")) l["live"] = true; } else one.Add(s); }
        return one;
    }
    // Is Roblox still writing in it? Nobody else can have it to themselves then
    static bool InUse(string file)
    {
        if (Api == null && System.Diagnostics.Process.GetProcessesByName("RobloxPlayerBeta").Length == 0) return false;
        try { using (new FileStream(file, FileMode.Open, FileAccess.Read, FileShare.None)) return false; } catch (IOException) { return true; } catch { return false; }
    }
    // From when to when there is a record: now, back to the last look, or as far back as Roblox's own log files go. A hole in it is a stretch nobody wrote down
    static void Recorded(Dictionary<string, object> all)
    {
        object v; var list = new List<long[]>(); if (all.TryGetValue("periods", out v) && v is System.Collections.ArrayList) foreach (var o in (System.Collections.ArrayList)v) { var a = o as System.Collections.ArrayList; if (a != null && a.Count == 2) list.Add(new[] { Convert.ToInt64(a[0]), Convert.ToInt64(a[1]) }); }
        var l = list.LastOrDefault();
        if (l == null || Now() - l[1] > 3600000)
        {
            long first = Now(), t; if (Logs != "" && Directory.Exists(Logs)) foreach (var f in Directory.GetFiles(Logs, "*Player*.log")) try { using (var r = new StreamReader(new FileStream(f, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete))) for (int i = 0; i < 20; i++) { string line = r.ReadLine(); if (line == null) break; if (TimeOf(line, out t)) { first = Math.Min(first, t); break; } } } catch (IOException) { } catch (UnauthorizedAccessException) { }
            if (l == null || first > l[1]) list.Add(l = new[] { first, first });
        }
        l[1] = Now(); all["periods"] = list.Where(p => p[1] > Now() - 400L * 86400000).Select(p => (object)new List<long>(p)).ToList();
    }
    static List<object> Periods() { try { object v; var all = Json.Deserialize<Dictionary<string, object>>(File.ReadAllText(P("mygames.json"))); return all.TryGetValue("periods", out v) && v is System.Collections.ArrayList ? ((System.Collections.ArrayList)v).Cast<object>().ToList() : new List<object>(); } catch { return new List<object>(); } }
    static List<Dictionary<string, object>> MyGames(Action<List<Dictionary<string, object>>> also = null)
    {
        var rows = new List<Dictionary<string, object>>();
        Locked(() =>
        {
            Dictionary<string, object> all = null; string was = ""; try { was = File.ReadAllText(P("mygames.json")); all = Json.Deserialize<Dictionary<string, object>>(was); } catch { } if (all == null) all = new Dictionary<string, object>();
            rows = Rows(all); object v; var done = all.TryGetValue("done", out v) && v is Dictionary<string, object> ? (Dictionary<string, object>)v : new Dictionary<string, object>(); var still = also != null ? done : new Dictionary<string, object>();
            if (also == null) Recorded(all);
            if (also == null && Logs != "" && Directory.Exists(Logs)) foreach (var file in new DirectoryInfo(Logs).GetFiles("*Player*.log")) try
            {
                bool open = InUse(file.FullName); long size; using (var s = new FileStream(file.FullName, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete)) size = s.Length;
                if (!open && done.TryGetValue(file.Name, out v) && Convert.ToInt64(v) == size) { still[file.Name] = size; continue; } // read before, nothing new
                var fresh = Read(file.FullName, open); rows.RemoveAll(r => Str(r, "f") == file.Name); rows.AddRange(fresh); if (!open) still[file.Name] = size;
            }
            catch (IOException) { } catch (UnauthorizedAccessException) { }
            if (also != null) also(rows);
            rows.RemoveAll(r => Num(r, "to") < Now() - 40L * 86400000);
            string text = Json.Serialize(new Dictionary<string, object> { { "done", still }, { "rows", rows }, { "periods", all.TryGetValue("periods", out v) ? v : new List<object>() } }); if (text != was) Save(P("mygames.json"), text);
        }, "mygames");
        return rows;
    }
    // Roblox shows you in a game (any device): the time between two looks counts when they're close together
    static void SawMe(string me, string type, string universe, string root, string name)
    {
        if (type != "2" || universe == "" || root == "") return;
        MyGames(rows =>
        {
            var l = rows.LastOrDefault(r => Str(r, "f") == "" && Str(r, "u") == me);
            if (l != null && Str(l, "k") == universe && Now() - Num(l, "to") <= Pause) { if (Now() - Num(l, "to") >= 15000) l["to"] = Now(); return; }
            rows.Add(new Dictionary<string, object> { { "u", me }, { "k", universe }, { "root", root }, { "n", name }, { "from", Now() }, { "to", Now() } });
        });
    }
    static List<object> GamesSince(long since)
    {
        string me = MyId; if (me == "") return new List<object>();
        return MyGames().Where(r => Str(r, "u") == me && Num(r, "to") >= since && Num(r, "to") > Num(r, "from")).Select(r => (object)new Dictionary<string, object> { { "k", Str(r, "k") }, { "root", Str(r, "root") }, { "name", Str(r, "n") }, { "from", Num(r, "from") }, { "to", Num(r, "to") }, { "live", r.ContainsKey("live") } }).ToList();
    }

    // The loop the tray runs
    public static bool paused; // from the tray menu; Roblarx shows it
    public static void Run(Action<string[]> notify, Func<bool> stopping)
    {
        Directory.CreateDirectory(Dir);
        long nextAll = 0;
        while (!stopping())
        {
            var cfg = Config(); TakeOver(cfg);
            if (cfg != null && HasLogin && !BrowserOn() && !paused && DateTime.Now >= pauseUntil) // the browser open = Roblarx does it all; the helper stands by. Roblox asked to wait = no lookups at all until then
            {
                var picked = Ids(cfg, "picked"); bool all = Now() > nextAll;
                var ids = all ? Ids(cfg, "friends") : picked;
                if (all) nextAll = Now() + Jitter(300000); // everyone: about every 5 minutes (3.25 to 6.75), light on Roblox
                string me = MyId; if (Regex.IsMatch(me, @"^\d+$") && (ids.Count > 0 || Now() - meAt > 60000)) { meAt = Now(); ids = ids.Where(x => x != me).Concat(new[] { me }).ToList(); } // you go along in the same lookup
                if (ids.Count > 0)
                {
                    var before = new Dictionary<string, string>(last);
                    var ch = Check(ids);
                    bool woke = lastCheck > 0 && Now() - lastCheck > 180000; lastCheck = Now(); // the PC slept / was busy: this check only refreshes, it doesn't announce old changes
                    var news = ch == null || woke ? new List<string[]>() : News(ch, cfg, before).Where(n => { string k = n[0] + "|" + n[2] + "|" + n[1]; long t; if (toldAt.TryGetValue(k, out t) && Now() - t < 600000) return false; toldAt[k] = Now(); return true; }).ToList(); // the same news at most every 10 min
                    if (ch != null) Remember(ch, cfg, before, news); // the helper menu's Activity list
                    if (Pref("notify", true)) foreach (var n in news) notify(n); // "Windows notifications" in the helper menu
                }
            }
            if (Now() - gamesAt > 60000) { gamesAt = Now(); try { MyGames(); } catch (Exception e) { Note("own games: " + e.GetType().Name); } } // before Roblox deletes its old log files
            if (Now() - lastPrune > 3600000) { lastPrune = Now(); Prune(); }
            if (Now() - lastTrim > 60000) { lastTrim = Now(); Trim(); } // about every minute
            for (int i = 0, n = Wait / 100; i < n && !stopping(); i++) Thread.Sleep(100); // check speed from the helper menu (2 s / 5 s / 30 s)
        }
    }

    // ---------- Talking to Roblarx in the browser (native messaging: 4-byte length + JSON, over stdin/stdout) ----------
    public static void Bridge()
    {
        var input = Console.OpenStandardInput(); var output = Console.OpenStandardOutput();
        var len = new byte[4];
        while (input.Read(len, 0, 4) == 4)
        {
            int n = BitConverter.ToInt32(len, 0); if (n <= 0 || n > 8 << 20) return;
            var buf = new byte[n]; int got = 0; while (got < n) { int r = input.Read(buf, got, n - got); if (r <= 0) return; got += r; }
            var msg = Json.Deserialize<Dictionary<string, object>>(Encoding.UTF8.GetString(buf));
            Dictionary<string, object> reply;
            try { reply = Answer(msg); } catch (Exception e) { reply = new Dictionary<string, object> { { "error", e.Message } }; }
            var o = Encoding.UTF8.GetBytes(Json.Serialize(reply));
            output.Write(BitConverter.GetBytes(o.Length), 0, 4); output.Write(o, 0, o.Length); output.Flush();
        }
    }
    // The helper shows every notification, also while the browser is open (off unless turned on; needs "Windows notifications")
    static bool SendsAll { get { return Pref("overrideBrowser", false) && Pref("notify", true); } }
    // Is Roblox on this PC? Windows knows which program opens Roblox's Join links. true / false, or null when it can't be told for sure
    static bool? HasRoblox(params string[] links)
    {
        try
        {
            bool unsure = false;
            foreach (var link in links) using (var k = Microsoft.Win32.Registry.ClassesRoot.OpenSubKey(link))
            {
                if (k == null) continue;
                using (var c = k.OpenSubKey(@"shell\open\command")) { bool? there = ProgramThere(c == null ? "" : Convert.ToString(c.GetValue(""))); if (there == true) return true; if (there == null) unsure = true; }
            }
            using (var store = Microsoft.Win32.Registry.CurrentUser.OpenSubKey(@"Software\Classes\Local Settings\Software\Microsoft\Windows\CurrentVersion\AppModel\Repository\Packages")) // the one from the Microsoft Store
                if (store != null && store.GetSubKeyNames().Any(n => n.StartsWith("ROBLOXCORPORATION.ROBLOX", StringComparison.OrdinalIgnoreCase))) return true;
            return unsure ? null : (bool?)false;
        }
        catch { return null; }
    }
    static bool? ProgramThere(string command)
    {
        var m = Regex.Match(command ?? "", "^\\s*(?:\"([^\"]+)\"|(.+?\\.exe))", RegexOptions.IgnoreCase); if (!m.Success) return null;
        return File.Exists(Environment.ExpandEnvironmentVariables(m.Groups[1].Success ? m.Groups[1].Value : m.Groups[2].Value));
    }
    static Dictionary<string, object> Answer(Dictionary<string, object> msg)
    {
        object ty; if (msg.TryGetValue("type", out ty) && Convert.ToString(ty) == "update") { Core.Update(null); return new Dictionary<string, object> { { "version", Convert.ToString(Core.Installed()) } }; } // the "Update" button: nothing in the message is used
        Directory.CreateDirectory(Dir);
        if (msg.TryGetValue("type", out ty) && Convert.ToString(ty) == "notify") // "Override browser notifications": the browser noticed it, we show it
        {
            Func<string, string> part = k => { object v; string s = msg.TryGetValue(k, out v) && v != null ? Convert.ToString(v) : ""; return s.Length > 200 ? s.Substring(0, 200) : s; };
            bool ok = SendsAll && Regex.IsMatch(part("id"), @"^\d{1,19}$") && part("title") != "" && Popup.Send(part("id"), part("title"), part("sub"), part("small")) == "";
            if (ok) Note("notification: shown by Windows (from the browser)" + Popup.Now());
            return new Dictionary<string, object> { { "shown", ok } };
        }
        if (Convert.ToString(ty) == "prefs") // the same switch, flipped in Roblarx (Settings > Notifications)
        {
            object want; if (msg.TryGetValue("overrideBrowser", out want) && want is bool) { SetPref("overrideBrowser", want); if ((bool)want) SetPref("notify", true); }
            var now = new Dictionary<string, object> { { "notifies", SendsAll } };
            if (msg.ContainsKey("roblox")) now["roblox"] = HasRoblox("roblox", "roblox-player"); // asked right after a Join. An older launcher just leaves it out
            return now;
        }
        MoveGamesOnly(); object cfg, rows, kd; double newDays = PrefNum("keepDaysNew", -1);
        if (msg.TryGetValue("config", out cfg) && cfg != null)
        {
            var c = cfg as Dictionary<string, object>;
            if (newDays >= 0 && c != null && c.TryGetValue("keepDays", out kd) && kd != null && Convert.ToInt32(kd) == (int)newDays) { newDays = -1; } // Roblarx has it now
            else if (newDays >= 0 && c != null) c["keepDays"] = (int)newDays;
            double onl = PrefNum("onlineNew", -1); if (onl >= 0 && c != null) { if (On(c, "online", true) == (onl == 1)) SetPref("onlineNew", -1); else c["online"] = onl == 1; }
            double sub = PrefNum("subplacesNew", -1); if (sub >= 0 && c != null) { if (On(c, "subplaces", false) == (sub == 1)) SetPref("subplacesNew", -1); else c["subplaces"] = sub == 1; } // taken over / not yet
            Save(P("config.json"), Json.Serialize(cfg)); if (newDays < 0 && PrefNum("keepDaysNew", -1) >= 0) SetPref("keepDaysNew", -1);
        }
        var undo = msg.TryGetValue("undo", out rows) ? rows as System.Collections.ArrayList : null; if (undo != null && undo.Count > 0) Undo(undo); // first what's gone, then what's new
        int took = msg.TryGetValue("activity", out rows) ? TakeActivity(rows) : 0;
        string browser = BrowserId(); File.WriteAllText(P("active.txt"), Now() + (browser == "" ? "" : "|" + browser));
        var events = new List<object>(); string log = P("events.jsonl"), taking = P("events.taking");
        // What we saw while the browser was closed. Kept until Roblarx says "got it" (its batch number), so a browser that closes in
        // the middle of this loses nothing. Roblarx skips what it already knows, so getting it twice is harmless
        string batch = ""; bool acks = On(msg, "acks", false); object gotIt; string note = P("events.batch");
        Locked(() =>
        {
            if (msg.TryGetValue("got", out gotIt) && gotIt != null && File.Exists(note) && File.ReadAllText(note) == Convert.ToString(gotIt)) { File.Delete(taking); File.Delete(note); }
            if (File.Exists(log)) { File.AppendAllLines(taking, File.ReadAllLines(log)); File.Delete(log); }
            if (!File.Exists(taking)) return;
            foreach (var l in File.ReadAllLines(taking)) try { events.Add(Json.Deserialize<Dictionary<string, object>>(l)); } catch { }
            if (acks) { batch = Now() + "-" + events.Count; File.WriteAllText(note, batch); } else File.Delete(taking); // an older Roblarx can't say "got it"
        }, "events");
        Dictionary<string, object> st = null; try { st = Json.Deserialize<Dictionary<string, object>>(File.ReadAllText(P("status.json"))); } catch { }
        UpdatesForHelper(); // also for whoever was logged in before this existed
        object from; List<object> games = null; if (msg.TryGetValue("games", out from) && from != null) try { games = GamesSince(Convert.ToInt64(from)); } catch (Exception e) { Note("own games: " + e.GetType().Name); }
        return new Dictionary<string, object> { { "games", games }, { "recorded", games == null ? null : Periods() }, { "events", events }, { "batch", batch }, { "clocks", Clocks() }, { "subplaces", PrefNum("subplacesNew", -1) }, { "online", PrefNum("onlineNew", -1) }, { "loggedIn", HasLogin }, { "status", st }, { "version", Build.AppVersion }, { "paused", File.Exists(P("paused")) }, { "took", took }, { "notifies", SendsAll }, { "everyone", true }, { "keepDays", newDays } };
    }
}
