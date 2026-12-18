// Roblarx for Windows: installs the browser extension and keeps it up to date. One small app, no scripts, no admin rights.
// It only replaces the extension's own files, never runs anything it downloads, and refuses a version that isn't the same
// extension, isn't newer, or asks for more access than Roblarx has today.
using System;
using System.Collections;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Net;
using System.Reflection;
using System.Security;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Web.Script.Serialization;

static class Core
{
    public static string Repo = Build.Repo, Site = "https://github.com", Zip = "https://codeload.github.com", Task = "Roblarx updates", Folder = DefaultFolder();
    public const string AppName = "Roblarx.exe";
    public static string Extension { get { return Path.Combine(Folder, "extension"); } }
    static string StateFile { get { return Path.Combine(Folder, "state.txt"); } }
    static string Me { get { return Assembly.GetExecutingAssembly().Location; } }
    static readonly string[] Kinds = { ".js", ".css", ".html", ".json", ".png", ".svg", ".md" };

    static string DefaultFolder()
    {
        // The folder the app sits in, if Roblarx is there. Opened through a shortcut folder (a junction, like Desktop\Projects\...)?
        // Then the real Roblarx folder, so nothing gets saved under the shortcut's path.
        string home = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), "Roblarx"), here = Path.GetDirectoryName(Me);
        if (!File.Exists(Path.Combine(here, "extension", "manifest.json"))) return home;
        for (var d = new DirectoryInfo(here); d != null; d = d.Parent)
            if ((d.Attributes & FileAttributes.ReparsePoint) != 0) return File.Exists(Path.Combine(home, "extension", "manifest.json")) ? home : here;
        return here;
    }

    static Dictionary<string, object> Json(string text) { return new JavaScriptSerializer().Deserialize<Dictionary<string, object>>(text); }
    static IEnumerable<string> Strings(Dictionary<string, object> m, string key) { object v; return m.TryGetValue(key, out v) && v is IEnumerable && !(v is string) ? ((IEnumerable)v).Cast<object>().Select(Convert.ToString) : new string[0]; }
    static string Text(Dictionary<string, object> m, string key) { object v; return m.TryGetValue(key, out v) ? Convert.ToString(v) : ""; }

    public static Version Installed()
    {
        try { return new Version(Text(Json(File.ReadAllText(Path.Combine(Extension, "manifest.json"))), "version")); } catch { return null; }
    }

    static byte[] Get(string url, int limit)
    {
        ServicePointManager.SecurityProtocol |= (SecurityProtocolType)3072; // TLS 1.2
        var q = (HttpWebRequest)WebRequest.Create(url);
        q.UserAgent = "git/2 Roblarx-updater"; q.Timeout = 25000; q.ReadWriteTimeout = 25000;
        using (var r = q.GetResponse()) using (var s = r.GetResponseStream()) using (var m = new MemoryStream())
        {
            var b = new byte[65536]; int n;
            while ((n = s.Read(b, 0, b.Length)) > 0) { m.Write(b, 0, n); if (m.Length > limit) throw new Exception("the download is far too big"); }
            return m.ToArray();
        }
    }

    // Is there something newer? Then download it, check it, put it in place. Says what it's doing through step(0..2).
    public static bool Update(Action<int> step)
    {
        using (var one = new Mutex(false, "Roblarx-" + Math.Abs(Folder.ToLowerInvariant().GetHashCode())))
        {
            try { if (!one.WaitOne(60000)) return false; } catch (AbandonedMutexException) { }
            try { return UpdateNow(step ?? (i => { })); } finally { one.ReleaseMutex(); }
        }
    }
    static bool UpdateNow(Action<int> step)
    {
        step(0);
        try { File.Delete(Path.Combine(Folder, OldApp)); } catch { } // the app from before the last self-update, once nothing runs it
        var have = Installed();
        // the same question "git" asks: which change is the newest?
        var found = Regex.Match(Encoding.ASCII.GetString(Get(Site + "/" + Repo + ".git/info/refs?service=git-upload-pack", 4 << 20)), "([0-9a-f]{40}) refs/heads/main");
        if (!found.Success) throw new Exception("GitHub gave an odd answer");
        string sha = found.Groups[1].Value;
        if (have != null && File.Exists(StateFile) && File.ReadAllText(StateFile).Trim() == sha) return false;
        var zip = Get(Zip + "/" + Repo + "/zip/" + sha, 30 << 20);
        // The app first: a newer app may be what accepts a newer extension
        bool appDone = true;
        if (AppAutoUpdates && string.Equals(Me, Path.Combine(Folder, AppName), StringComparison.OrdinalIgnoreCase))
            try { appDone = UpdateApp(zip); } catch (Exception e) { appDone = false; Note("Couldn't update the app: " + e.Message); }
        var files = Unpack(zip);
        step(1);
        var version = Check(files);
        bool newer = have == null || version > have;
        if (newer)
        {
            step(2);
            foreach (var f in files.OrderBy(f => f.Key == "manifest.json" ? 1 : 0)) // the manifest last: it tells the browser to switch over
            {
                string to = Path.Combine(Extension, f.Key.Replace('/', '\\'));
                Directory.CreateDirectory(Path.GetDirectoryName(to));
                for (int tries = 0; ; tries++) { try { File.WriteAllBytes(to, f.Value); break; } catch (IOException) { if (tries == 5) throw; Thread.Sleep(300); } }
            }
            foreach (var old in Directory.GetFiles(Extension, "*", SearchOption.AllDirectories))
                if (!files.ContainsKey(old.Substring(Extension.Length + 1).Replace('\\', '/'))) File.Delete(old);
            Note("Roblarx " + version + " is in place");
        }
        if (appDone) File.WriteAllText(StateFile, sha); // otherwise: try again at the next check
        return newer;
    }

    // ---------- The app updates itself too: quietly, no window, no pop-up, no tray icon ----------
    public const string OldApp = "Roblarx.old.exe";
    // Only when it's not in use: the app window closed, and the helper either off or standing by (browser open). Waiting more than a
    // day for that: the helper restarts anyway (its icon blinks for a second, nothing is missed: it remembers where it left off).
    static bool InUse()
    {
        string app = Path.Combine(Folder, AppName);
        bool window = Process.GetProcessesByName(Path.GetFileNameWithoutExtension(AppName)).Any(p => { try { return p.Id != Process.GetCurrentProcess().Id && p.MainWindowHandle != IntPtr.Zero && string.Equals(p.MainModule.FileName, app, StringComparison.OrdinalIgnoreCase); } catch { return false; } });
        if (window) return true;
        if (!Tray.Running || Helper.BrowserOn()) return false;
        string since = Path.Combine(Folder, "app-waiting.txt"); long t;
        if (!File.Exists(since) || !long.TryParse(File.ReadAllText(since), out t)) { File.WriteAllText(since, DateTime.UtcNow.Ticks.ToString()); return true; }
        return DateTime.UtcNow - new DateTime(t, DateTimeKind.Utc) < TimeSpan.FromDays(1);
    }
    // "Automatic launcher updates": off unless the person turns it on (it only matters for the helper). Kept in a file, so it stays
    // through launcher updates and reinstalls.
    public static bool AppAutoUpdates
    {
        get { return File.Exists(Path.Combine(Folder, "app-updates-on")); }
        set { string f = Path.Combine(Folder, "app-updates-on"); if (!value) File.Delete(f); else File.WriteAllText(f, "Automatic launcher updates are on"); }
    }
    public class AppRelease { public Version Version; public string Print; }
    // "Check for updates": is a newer launcher out? (null = this one is the newest)
    public static AppRelease CheckApp()
    {
        var found = Regex.Match(Encoding.ASCII.GetString(Get(Site + "/" + Repo + ".git/info/refs?service=git-upload-pack", 4 << 20)), "([0-9a-f]{40}) refs/heads/main");
        if (!found.Success) throw new Exception("GitHub gave an odd answer");
        return NewerApp(Get(Zip + "/" + Repo + "/zip/" + found.Groups[1].Value, 30 << 20));
    }
    // "Install": the person asked for it, so it happens now; the window opens again from the new launcher
    public static void InstallApp(AppRelease a) { PutAppInPlace(a); Tray.Restart(); }
    static bool UpdateApp(byte[] zip)
    {
        var a = NewerApp(zip);
        if (a == null) return true; // nothing newer
        if (InUse()) return false; // try again at the next check
        PutAppInPlace(a); Tray.Restart(); // the helper, if it's on, switches to the new app
        return true;
    }
    static AppRelease NewerApp(byte[] zip)
    {
        Dictionary<string, object> info = null;
        using (var z = new ZipArchive(new MemoryStream(zip)))
            foreach (var e in z.Entries)
                if (Regex.IsMatch(e.FullName, "^[^/]+/app-release\\.json$") && e.Length < 4096)
                    using (var r = new StreamReader(e.Open())) info = Json(r.ReadToEnd());
        Version want;
        if (info == null || !Version.TryParse(Text(info, "version"), out want) || want <= new Version(Build.AppVersion)) return null;
        string print = Text(info, "sha256").ToLowerInvariant();
        if (!Regex.IsMatch(print, "^[0-9a-f]{64}$")) throw new Exception("the new app's fingerprint is odd");
        return new AppRelease { Version = want, Print = print };
    }
    static void PutAppInPlace(AppRelease a)
    {
        Version want = a.Version; string print = a.Print;
        var exe = Get(Site + "/" + Repo + "/releases/download/app-" + want + "/" + AppName, 8 << 20); // the download is Roblarx.exe
        using (var h = SHA256.Create()) if (BitConverter.ToString(h.ComputeHash(exe)).Replace("-", "").ToLowerInvariant() != print) throw new Exception("the new app doesn't match its fingerprint");
        string app = Path.Combine(Folder, AppName), fresh = app + ".new", old = Path.Combine(Folder, OldApp);
        File.WriteAllBytes(fresh, exe);
        var v = FileVersionInfo.GetVersionInfo(fresh);
        if (v.ProductName != "Roblarx" || v.FileVersion != want.ToString()) { File.Delete(fresh); throw new Exception("that isn't the Roblarx app"); }
        if (File.Exists(old)) File.Delete(old);
        File.Move(app, old); // a running app can be renamed, just not overwritten
        File.Move(fresh, app);
        Note("Roblarx app " + want + " is in place");
        try { File.Delete(Path.Combine(Folder, "app-waiting.txt")); } catch { }
    }

    static Dictionary<string, byte[]> Unpack(byte[] zip)
    {
        var files = new Dictionary<string, byte[]>(StringComparer.OrdinalIgnoreCase);
        long total = 0;
        using (var z = new ZipArchive(new MemoryStream(zip)))
            foreach (var e in z.Entries)
            {
                var at = Regex.Match(e.FullName, "^[^/]+/extension/(.+[^/])$");
                if (!at.Success) continue;
                string name = at.Groups[1].Value;
                if (!Regex.IsMatch(name, @"^[\w\-. /]+$") || name.Split('/').Any(p => p == "" || p == "." || p == "..")) throw new Exception("it holds a file with an odd name");
                if ((total += e.Length) > 10 << 20) throw new Exception("it is far too big");
                using (var s = e.Open()) using (var m = new MemoryStream()) { s.CopyTo(m); files[name] = m.ToArray(); }
            }
        return files;
    }

    static Version Check(Dictionary<string, byte[]> files)
    {
        if (!files.ContainsKey("manifest.json")) throw new Exception("there is no extension in it");
        var m = Json(Encoding.UTF8.GetString(files["manifest.json"]).TrimStart('﻿'));
        if (Text(m, "key") != Build.Key || Text(m, "name") != "Roblarx") throw new Exception("that isn't Roblarx");
        if (Strings(m, "permissions").Any(p => p != "storage" && p != "alarms" && p != "notifications" && p != "nativeMessaging") || Strings(m, "optional_permissions").Any(p => p != "background") || m.ContainsKey("optional_host_permissions")) throw new Exception("it asks for more permissions");
        if (Strings(m, "host_permissions").Any(p => p != "https://*.roblox.com/*")) throw new Exception("it asks for other websites");
        object cs; m.TryGetValue("content_scripts", out cs);
        foreach (var c in ((IEnumerable)(cs ?? new object[0])).Cast<Dictionary<string, object>>())
            if (Strings(c, "matches").Any(p => p != "https://www.roblox.com/*")) throw new Exception("it runs on other websites");
        if (files.Keys.Any(f => !Kinds.Contains(Path.GetExtension(f).ToLowerInvariant()))) throw new Exception("it holds a kind of file that does not belong in an extension");
        return new Version(Text(m, "version"));
    }

    public static void Note(string text)
    {
        try
        {
            string log = Path.Combine(Folder, "updates.log");
            var old = File.Exists(log) ? File.ReadAllLines(log) : new string[0];
            File.WriteAllLines(log, old.Skip(Math.Max(0, old.Length - 40)).Concat(new[] { DateTime.Now.ToString("yyyy-MM-dd HH:mm") + "  " + text }));
        }
        catch { }
    }

    // ---------- Install, automatic updates, uninstall ----------
    public static void Install(Action<int> step)
    {
        Directory.CreateDirectory(Folder);
        bool wasOff = Schtasks("/Query", "/TN", Task) == 0 && !AutoUpdates; // installing again keeps "Automatic extension updates" as it was
        Update(step);
        if (step != null) step(3);
        string app = Path.Combine(Folder, AppName);
        if (!string.Equals(Me, app, StringComparison.OrdinalIgnoreCase))
            for (int tries = 0; ; tries++) { try { File.Copy(Me, app, true); Unblock(app); break; } catch (IOException) { if (tries == 10) throw; Schtasks("/End", "/TN", Task); Thread.Sleep(500); } }
        Schedule(app);
        if (wasOff) Schtasks("/Change", "/TN", Task, "/DISABLE");
    }
    static void Unblock(string file) { try { Native.DeleteFile(file + ":Zone.Identifier"); } catch { } } // it's the copy the person just chose to run

    static void Schedule(string app)
    {
        string user = Environment.UserDomainName + "\\" + Environment.UserName, xml = Path.Combine(Path.GetTempPath(), "roblarx-" + Guid.NewGuid().ToString("N") + ".xml");
        File.WriteAllText(xml, "<?xml version=\"1.0\" encoding=\"UTF-16\"?><Task version=\"1.2\" xmlns=\"http://schemas.microsoft.com/windows/2004/02/mit/task\">"
            + "<RegistrationInfo><Description>Keeps the Roblarx browser extension up to date.</Description></RegistrationInfo>"
            + "<Triggers><TimeTrigger><Repetition><Interval>PT2M</Interval></Repetition><StartBoundary>" + DateTime.Now.AddMinutes(1).ToString("s") + "</StartBoundary><Enabled>true</Enabled></TimeTrigger></Triggers>"
            + "<Principals><Principal id=\"Author\"><UserId>" + SecurityElement.Escape(user) + "</UserId><LogonType>InteractiveToken</LogonType><RunLevel>LeastPrivilege</RunLevel></Principal></Principals>"
            + "<Settings><MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy><DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries><StopIfGoingOnBatteries>false</StopIfGoingOnBatteries><StartWhenAvailable>true</StartWhenAvailable><ExecutionTimeLimit>PT3M</ExecutionTimeLimit><Priority>8</Priority></Settings>"
            + "<Actions Context=\"Author\"><Exec><Command>" + SecurityElement.Escape(app) + "</Command><Arguments>" + SecurityElement.Escape(Extra("--update")) + "</Arguments></Exec></Actions></Task>", Encoding.Unicode);
        try { if (Schtasks("/Create", "/TN", Task, "/XML", xml, "/F") != 0) throw new Exception("Windows didn't accept the automatic check"); } finally { File.Delete(xml); }
    }
    static string Extra(string mode) // the test's own addresses, when it uses them
    {
        return mode + (Site == "https://github.com" ? "" : " --site " + Site + " --zip " + Zip);
    }
    static string said = "";
    static int Schtasks(params string[] args)
    {
        var p = Process.Start(new ProcessStartInfo("schtasks.exe", string.Join(" ", args.Select(a => a.StartsWith("/") && !a.Contains(" ") ? a : "\"" + a + "\""))) { UseShellExecute = false, CreateNoWindow = true, RedirectStandardOutput = true, RedirectStandardError = true });
        p.ErrorDataReceived += (o, e) => { }; p.BeginErrorReadLine();
        said = p.StandardOutput.ReadToEnd(); p.WaitForExit();
        return p.ExitCode;
    }
    public static bool IsSetUp() { return Installed() != null && Schtasks("/Query", "/TN", Task) == 0; }
    public static bool AutoUpdates
    {
        get { return Schtasks("/Query", "/TN", Task, "/XML") == 0 && !Regex.IsMatch(said.Substring(Math.Max(0, said.IndexOf("<Settings>"))), "<Enabled>false</Enabled>"); }
        set { Schtasks("/Change", "/TN", Task, value ? "/ENABLE" : "/DISABLE"); if (value) Schtasks("/Run", "/TN", Task); }
    }
    public static void Uninstall()
    {
        Schtasks("/End", "/TN", Task); Schtasks("/Delete", "/TN", Task, "/F");
        if (Directory.Exists(Extension) && File.Exists(Path.Combine(Extension, "manifest.json"))) Directory.Delete(Extension, true);
        foreach (var f in new[] { "state.txt", "updates.log", "app-waiting.txt", "app-updates-on", OldApp, AppName + ".new" }) try { File.Delete(Path.Combine(Folder, f)); } catch { }
        try { if (Directory.Exists(Helper.Dir)) Directory.Delete(Helper.Dir, true); } catch { }
        try { File.Delete(Path.Combine(Folder, AppName)); Directory.Delete(Folder); } catch { /* this app runs from there: the folder can be deleted by hand */ }
    }

    // ---------- Browsers on this PC that can run Roblarx ----------
    public static List<KeyValuePair<string, string>> Browsers()
    {
        var places = new[] { Environment.SpecialFolder.ProgramFiles, Environment.SpecialFolder.ProgramFilesX86, Environment.SpecialFolder.LocalApplicationData }.Select(Environment.GetFolderPath).ToArray();
        var known = new[] { "Brave|BraveSoftware\\Brave-Browser\\Application\\brave.exe", "Chrome|Google\\Chrome\\Application\\chrome.exe", "Opera GX|Programs\\Opera GX\\opera.exe", "Opera|Programs\\Opera\\opera.exe", "Vivaldi|Vivaldi\\Application\\vivaldi.exe", "Edge|Microsoft\\Edge\\Application\\msedge.exe" };
        return known.Select(k => k.Split('|')).Select(k => new KeyValuePair<string, string>(k[0], places.Select(p => Path.Combine(p, k[1])).FirstOrDefault(File.Exists))).Where(k => k.Value != null).ToList();
    }
    public static void OpenExtensions(KeyValuePair<string, string> browser)
    {
        string page = browser.Key.StartsWith("Opera") ? "opera://extensions" : browser.Key == "Edge" ? "edge://extensions" : browser.Key == "Brave" ? "brave://extensions" : browser.Key == "Vivaldi" ? "vivaldi://extensions" : "chrome://extensions";
        Process.Start(new ProcessStartInfo(browser.Value, page) { UseShellExecute = false });
    }
}

static class Native { [System.Runtime.InteropServices.DllImport("kernel32.dll", CharSet = System.Runtime.InteropServices.CharSet.Unicode)] public static extern bool DeleteFile(string name); }
