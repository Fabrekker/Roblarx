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
    public static bool HasLogin { get { return File.Exists(P("login.bin")); } }

    // ---------- The helper's own settings (helper menu), kept in prefs.json so they stay through updates ----------
    // speed: "fast" (2 s) / "normal" (5 s) / "saver" (30 s); notify, tray, openHelper: on unless turned off
    static Dictionary<string, object> Prefs() { try { return Json.Deserialize<Dictionary<string, object>>(File.ReadAllText(P("prefs.json"))) ?? new Dictionary<string, object>(); } catch { return new Dictionary<string, object>(); } }
    public static bool Pref(string key, bool fallback) { object v; return Prefs().TryGetValue(key, out v) && v is bool ? (bool)v : fallback; }
    public static string Speed { get { object v; var s = Prefs().TryGetValue("speed", out v) ? Convert.ToString(v) : ""; return s == "fast" || s == "saver" ? s : "normal"; } }
    public static void SetPref(string key, object value)
    {
        var p = Prefs(); p[key] = value; Directory.CreateDirectory(Dir);
        File.WriteAllText(P("prefs.json"), Json.Serialize(p));
    }
    // Never on a perfect clock: each wait is at least 65% of the chosen speed, then a random moment up to 135% (2 s = 1.3 to 2.7 s)
    static readonly Random Dice = new Random();
    static int Jitter(int ms) { lock (Dice) return (int)(ms * (0.65 + 0.7 * Dice.NextDouble())); }
    static int Wait { get { var s = Speed; return Jitter(s == "fast" ? 2000 : s == "saver" ? 30000 : 5000); } }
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
    // Whose login it is ("Display name (@username)"), so people can see it's the account they meant
    public static string Account { get { try { return File.ReadAllText(P("account.txt")).Trim(); } catch { return ""; } } }
    // Checks a pasted login with Roblox; keeps it only if it works (and belongs to the same account as Roblarx, if known)
    public static string SetLogin(string pasted)
    {
        string c = (pasted ?? "").Trim().Trim('"');
        int at = c.IndexOf(".ROBLOSECURITY=", StringComparison.OrdinalIgnoreCase); if (at >= 0) c = c.Substring(at + 15).Split(';')[0];
        if (c.Length < 100 || c.Any(char.IsWhiteSpace)) return "That doesn't look like a Roblox login. Copy the whole value and try again.";
        string me, who = "";
        try { me = Me(c, out who); } catch (Exception e) { return "Roblox didn't accept it (" + e.Message + "). Copy it again and retry."; }
        if (me == null) return "Roblox didn't accept it. Make sure you're signed in and copy it again.";
        KeepLogin(c); try { File.WriteAllText(P("account.txt"), who); } catch { } Note("login saved");
        return null;
    }

    // ---------- Requests: lookups only ----------
    static readonly Regex[] Get = { new Regex(@"^users\.roblox\.com/v1/users/authenticated$"), new Regex(@"^friends\.roblox\.com/v1/users/\d+/friends/find$") };
    static readonly Regex[] Post = { new Regex(@"^presence\.roblox\.com/v1/presence/users$"), new Regex(@"^users\.roblox\.com/v1/users$") };
    static string csrf = ""; static DateTime pauseUntil = DateTime.MinValue;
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
            q.Headers["Cookie"] = ".ROBLOSECURITY=" + cookie;
            if (body != null) { q.ContentType = "application/json"; if (csrf != "") q.Headers["x-csrf-token"] = csrf; var b = Encoding.UTF8.GetBytes(body); using (var s = q.GetRequestStream()) s.Write(b, 0, b.Length); }
            try
            {
                using (var r = (HttpWebResponse)q.GetResponse()) using (var rd = new StreamReader(r.GetResponseStream()))
                {
                    var turned = Regex.Match(r.Headers["Set-Cookie"] ?? "", @"\.ROBLOSECURITY=([^;]+)"); // Roblox sometimes hands out a fresh login
                    if (turned.Success && turned.Groups[1].Value.Length > 100 && cookie == Login()) KeepLogin(turned.Groups[1].Value);
                    return rd.ReadToEnd();
                }
            }
            catch (WebException e)
            {
                var r = e.Response as HttpWebResponse; int code = r == null ? 0 : (int)r.StatusCode;
                if (code == 403 && body != null && tries == 0 && !string.IsNullOrEmpty(r.Headers["x-csrf-token"])) { csrf = r.Headers["x-csrf-token"]; continue; }
                if (code == 429) pauseUntil = DateTime.Now.AddMinutes(5);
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
    public static bool BrowserOn() { try { return Now() - long.Parse(File.ReadAllText(P("active.txt"))) < 150000; } catch { return false; } }

    // ---------- One check: who's online / in which game; changes go into the log ----------
    static readonly Dictionary<string, string> last = new Dictionary<string, string>(); // id -> "type|universe|server"
    static bool loaded;
    static readonly Dictionary<string, long> seenAt = new Dictionary<string, long>(); // id -> when we last saw them (so time in between counts)
    public static List<Dictionary<string, object>> Check(IEnumerable<string> ids)
    {
        string cookie = Login();
        if (cookie == null) { Status(false, "no login"); return null; }
        if (!loaded) { loaded = true; try { var saved = Json.Deserialize<Dictionary<string, Dictionary<string, object>>>(File.ReadAllText(P("seen.json"))); foreach (var kv in saved) { last[kv.Key] = Convert.ToString(kv.Value["s"]); seenAt[kv.Key] = Convert.ToInt64(kv.Value["t"]); } } catch { } } // survives restarts
        var changed = new List<Dictionary<string, object>>();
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
                string id = f("userId"), now = f("userPresenceType") + "|" + f("universeId") + "|" + f("gameId"), was; long prev;
                seenAt.TryGetValue(id, out prev); seenAt[id] = Now();
                if (last.TryGetValue(id, out was) && was == now) continue;
                last[id] = now;
                changed.Add(new Dictionary<string, object> { { "t", Now() }, { "prev", prev }, { "id", id }, { "p", f("userPresenceType") }, { "k", f("universeId") }, { "g", f("gameId") }, { "n", f("lastLocation") }, { "pl", f("rootPlaceId") }, { "first", was == null } });
            }
        }
        if (changed.Count > 0) File.AppendAllLines(P("events.jsonl"), changed.Select(c => Json.Serialize(c)));
        try { File.WriteAllText(P("seen.json"), Json.Serialize(last.ToDictionary(kv => kv.Key, kv => new Dictionary<string, object> { { "s", kv.Value }, { "t", seenAt.ContainsKey(kv.Key) ? seenAt[kv.Key] : 0 } }))); } catch { }
        Status(true, "");
        return changed;
    }

    // Notifications while the browser is closed: someone you picked joined a game / came online
    public static IEnumerable<string[]> News(List<Dictionary<string, object>> changes, Dictionary<string, object> cfg, Dictionary<string, string> before)
    {
        var picked = new HashSet<string>(Ids(cfg, "picked"));
        foreach (var c in changes)
        {
            string id = (string)c["id"]; if (!picked.Contains(id) || (bool)c["first"]) continue;
            string was; before.TryGetValue(id, out was); string wasType = (was ?? "").Split('|')[0], type = (string)c["p"];
            string name = NameOf(cfg, id);
            if (type == "2" && wasType != "2" && On(cfg, "game", true)) yield return new[] { id, name + " joined " + ((string)c["n"] != "" ? (string)c["n"] : "a game"), "game" };
            else if (wasType == "0" && type != "0" && On(cfg, "online", true)) yield return new[] { id, name + " is online", "online" };
        }
    }

    // The loop the tray runs
    public static bool paused; // from the tray menu; Roblarx shows it
    public static void Run(Action<string[]> notify, Func<bool> stopping)
    {
        Directory.CreateDirectory(Dir);
        long nextAll = 0;
        while (!stopping())
        {
            var cfg = Config();
            if (cfg != null && HasLogin && !BrowserOn() && !paused) // the browser open = Roblarx does it all; the helper stands by
            {
                var picked = Ids(cfg, "picked"); bool all = Now() > nextAll;
                var ids = all ? Ids(cfg, "friends") : picked;
                if (all) nextAll = Now() + Jitter(120000); // everyone: about every 2 minutes (1.3 to 2.7)
                if (ids.Count > 0)
                {
                    var before = new Dictionary<string, string>(last);
                    var ch = Check(ids);
                    if (ch != null && Pref("notify", true)) foreach (var n in News(ch, cfg, before)) notify(n); // "Windows notifications" in the helper menu
                }
            }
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
    static Dictionary<string, object> Answer(Dictionary<string, object> msg)
    {
        Directory.CreateDirectory(Dir);
        object cfg; if (msg.TryGetValue("config", out cfg) && cfg != null) File.WriteAllText(P("config.json"), Json.Serialize(cfg));
        File.WriteAllText(P("active.txt"), Now().ToString());
        var events = new List<object>(); string log = P("events.jsonl"), taking = P("events.taking");
        if (File.Exists(log)) { File.Move(log, taking); foreach (var l in File.ReadAllLines(taking)) try { events.Add(Json.Deserialize<Dictionary<string, object>>(l)); } catch { } File.Delete(taking); }
        Dictionary<string, object> st = null; try { st = Json.Deserialize<Dictionary<string, object>>(File.ReadAllText(P("status.json"))); } catch { }
        return new Dictionary<string, object> { { "events", events }, { "loggedIn", HasLogin }, { "status", st }, { "version", Build.AppVersion }, { "paused", File.Exists(P("paused")) } };
    }
}
