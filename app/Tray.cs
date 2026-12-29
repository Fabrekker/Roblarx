// The helper in the system tray: a small Roblarx icon (click: the helper menu; right-click: pause, log out, quit) and Roblarx notifications.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Threading;
using System.Linq;
using Microsoft.Win32;
using WinForms = System.Windows.Forms;

// Windows' own notifications, under the name Roblarx: one per friend (two friends at once = two notifications; the old tray
// bubbles replaced each other), and they stay in the notification center. Clicking one opens that friend's profile.
static class Popup
{
    const string Id = "Roblarx.Helper"; public const string Blocked = "off";
    static bool known;
    // "" = Windows has it, Blocked = turned off for Roblarx in Windows' settings, anything else = this PC can't (then: a tray bubble)
    public static string Send(string person, string title, string sub, string small)
    {
        try { if (!known) { Register(); known = true; } return Show(person, title, sub, small); }
        catch (Exception e) { return e.GetType().Name; }
    }
    [System.Runtime.InteropServices.DllImport("shell32.dll")] static extern int SHQueryUserNotificationState(out int state);
    // Is Windows showing pop-ups right now? It takes every notification, but keeps some quiet (then they're only in its list)
    public static string Now()
    {
        int s; try { if (SHQueryUserNotificationState(out s) != 0) return ""; } catch { return ""; }
        return s == 5 || s == 7 ? ", pop-up visible" : s == 2 || s == 3 ? ", but Windows hid the pop-up: a full-screen game or app was open" : s == 4 ? ", but Windows hid the pop-up: presentation mode" : s == 6 ? ", but Windows hid the pop-up: do not disturb" : s == 1 ? ", but the PC was locked or away" : "";
    }
    static void Register() // the name and picture Windows shows on them
    {
        string pic = Path.Combine(Helper.Dir, "icon.png"); Directory.CreateDirectory(Helper.Dir);
        if (!File.Exists(pic)) using (var i = System.Drawing.Icon.ExtractAssociatedIcon(Process.GetCurrentProcess().MainModule.FileName)) using (var b = i.ToBitmap()) b.Save(pic, System.Drawing.Imaging.ImageFormat.Png);
        using (var k = Registry.CurrentUser.CreateSubKey(@"Software\Classes\AppUserModelId\" + Id)) { k.SetValue("DisplayName", "Roblarx"); k.SetValue("IconUri", pic); }
    }
    public static void Forget() { try { Registry.CurrentUser.DeleteSubKeyTree(@"Software\Classes\AppUserModelId\" + Id, false); } catch { } }
    [System.Runtime.CompilerServices.MethodImpl(System.Runtime.CompilerServices.MethodImplOptions.NoInlining)]
    static string Show(string person, string title, string sub, string small)
    {
        Func<string, string> safe = System.Security.SecurityElement.Escape;
        var x = new Windows.Data.Xml.Dom.XmlDocument();
        x.LoadXml("<toast activationType=\"protocol\" launch=\"https://www.roblox.com/" + (person == "0" ? "home" : "users/" + safe(person) + "/profile") + "\"><visual><binding template=\"ToastGeneric\"><text>" + safe(title) + "</text>" + (sub == "" ? "" : "<text>" + safe(sub) + "</text>") + "<text>" + safe(small) + "</text></binding></visual></toast>");
        var to = Windows.UI.Notifications.ToastNotificationManager.CreateToastNotifier(Id);
        bool off = false; try { off = to.Setting != Windows.UI.Notifications.NotificationSetting.Enabled; } catch { } // not known to Windows before the very first one
        if (off) return Blocked;
        to.Show(new Windows.UI.Notifications.ToastNotification(x) { Tag = person, Group = "friends" }); // the same friend again = replaces their last one
        return "";
    }
}

static class Tray
{
    const string RunKey = @"Software\Microsoft\Windows\CurrentVersion\Run", RunName = "Roblarx helper";
    static readonly string[] Hosts = { @"Software\BraveSoftware\Brave-Browser\NativeMessagingHosts\com.roblarx.helper", @"Software\Google\Chrome\NativeMessagingHosts\com.roblarx.helper", @"Software\Microsoft\Edge\NativeMessagingHosts\com.roblarx.helper", @"Software\Vivaldi\NativeMessagingHosts\com.roblarx.helper" };
    static string App { get { return Path.Combine(Core.Folder, Core.AppName); } }
    // On = the browser can reach it (start with Windows is a separate choice in the helper menu)
    public static bool Enabled { get { return Ours(Hosts[0]); } }
    // Windows keeps one helper link for the whole account: only this copy of Roblarx's own link counts (a test or second copy
    // never turns off the real one)
    static string Manifest { get { return Path.Combine(Helper.Dir, "com.roblarx.helper.json"); } }
    static bool Ours(string hostKey) { using (var k = Registry.CurrentUser.OpenSubKey(hostKey)) return k != null && string.Equals(Convert.ToString(k.GetValue("")), Manifest, StringComparison.OrdinalIgnoreCase); }
    static bool OurRun() { using (var k = Registry.CurrentUser.OpenSubKey(RunKey)) { var v = k == null ? null : Convert.ToString(k.GetValue(RunName)); return v != null && v.IndexOf(App, StringComparison.OrdinalIgnoreCase) >= 0; } }
    public static bool StartsWithWindows
    {
        get { return OurRun(); }
        set { if (value) using (var k = Registry.CurrentUser.CreateSubKey(RunKey)) k.SetValue(RunName, "\"" + App + "\" --helper"); else if (OurRun()) using (var k = Registry.CurrentUser.CreateSubKey(RunKey)) k.DeleteValue(RunName, false); Helper.SetPref("startWithWindows", value); }
    }
    static string Spot { get { return "Roblarx-helper-" + Folder(); } } // whoever holds this is THE helper: only one at a time
    public static bool Running
    {
        get
        {
            Mutex m; if (!Mutex.TryOpenExisting(Spot, out m)) return false;
            using (m) { try { if (!m.WaitOne(0)) return true; } catch (AbandonedMutexException) { } m.ReleaseMutex(); return false; }
        }
    }
    // ---------- Never more than one ----------
    // Other running copies of this Roblarx (from its folder, or one opened somewhere else, like Downloads), by what they were started for: "helper" (in the tray) or "window".
    // The browser's own short link and a running update check are left alone.
    static List<Process> Others(string kind)
    {
        var found = new List<Process>(); int me = Process.GetCurrentProcess().Id; string folder = Core.Folder.TrimEnd('\\'), home = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), "Roblarx");
        try
        {
            using (var ask = new System.Management.ManagementObjectSearcher("SELECT ProcessId, CommandLine, ExecutablePath FROM Win32_Process WHERE Name LIKE 'Roblarx%'"))
            using (var all = ask.Get()) foreach (System.Management.ManagementObject o in all) using (o)
            {
                int id = Convert.ToInt32(o["ProcessId"]); string line = Convert.ToString(o["CommandLine"]), path = Convert.ToString(o["ExecutablePath"]);
                if (id == me || path == "" || line.Contains("chrome-extension://")) continue;
                string sits = Path.GetDirectoryName(path); bool own = string.Equals(sits, folder, StringComparison.OrdinalIgnoreCase); // a copy somewhere else belongs to the Roblarx in your user folder, unless it has its own one next to it
                if (!own && (line.Contains("--folder") || File.Exists(Path.Combine(sits, "extension", "manifest.json")) || !string.Equals(home, folder, StringComparison.OrdinalIgnoreCase))) continue;
                bool helper = System.Text.RegularExpressions.Regex.IsMatch(line, @"--helper(-takeover)?(\s|""|$)"), window = !helper && (!System.Text.RegularExpressions.Regex.IsMatch(line, @"\s""?--") || line.Contains("--helper-setup") || line.Contains("--main-menu"));
                if (kind == "helper" ? helper : window) try { found.Add(Process.GetProcessById(id)); } catch (ArgumentException) { }
            }
        }
        catch { }
        return found;
    }
    // Started before the app on disk was put there = still the version from before the update
    static bool FromBefore(Process p) { try { return p.StartTime < File.GetLastWriteTime(App); } catch { return false; } }
    static void End(Process p) { try { if (p.MainWindowHandle != IntPtr.Zero && p.CloseMainWindow() && p.WaitForExit(1500)) return; p.Kill(); p.WaitForExit(3000); } catch { } }
    // Opening Roblarx while it's open already: the new one takes its place in the same spot, then every older one closes.
    // Settings, login, log and playtime are files that are written right away and in one go, so closing loses nothing.
    static bool Older(Process p) { try { var me = Process.GetCurrentProcess(); return p.StartTime < me.StartTime || (p.StartTime == me.StartTime && p.Id < me.Id); } catch { return false; } } // opened twice at once: the last one stays, never none
    static bool Installing() { Mutex m; if (!Mutex.TryOpenExisting(Core.BusyName, out m)) return false; using (m) { try { if (!m.WaitOne(0)) return true; } catch (AbandonedMutexException) { } m.ReleaseMutex(); return false; } }
    // The one time an open window stays: it's putting an update in place right now. Then that one comes to the front.
    public static bool ShowIfInstalling()
    {
        if (!Installing()) return false;
        foreach (var p in Others("window")) { IntPtr w; try { w = p.MainWindowHandle; } catch { continue; } if (w == IntPtr.Zero) continue; ShowWindow(w, 9); SetForegroundWindow(w); return true; }
        return false;
    }
    public static void TakeTheirSpot(IntPtr mine)
    {
        foreach (var p in Others("window").Where(Older)) { IntPtr w; Box at; try { w = p.MainWindowHandle; } catch { continue; } if (w == IntPtr.Zero || IsIconic(w) || !GetWindowRect(w, out at)) continue; SetWindowPos(mine, IntPtr.Zero, at.L, at.T, 0, 0, 0x15); return; } // only its place: not its size, not what's in front
    }
    public static void CloseOlder() { foreach (var p in Others("window").Where(Older)) End(p); }
    // ...and the helper in the tray: a fresh one gets ready first, then the old one leaves (no gap, still logged in)
    public static void FreshHelper() { if (Enabled && Helper.HasLogin && Running) try { Process.Start(new ProcessStartInfo(App, "--helper-takeover") { UseShellExecute = false }); } catch { } }
    struct Box { public int L, T, R, B; }
    [System.Runtime.InteropServices.DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr window, out Box at);
    [System.Runtime.InteropServices.DllImport("user32.dll")] static extern bool IsIconic(IntPtr window);
    [System.Runtime.InteropServices.DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr window, IntPtr after, int x, int y, int w, int h, uint how);
    public static void CloseOldWindows() { foreach (var p in Others("window").Where(FromBefore)) End(p); }
    [System.Runtime.InteropServices.DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr window);
    [System.Runtime.InteropServices.DllImport("user32.dll")] static extern bool ShowWindow(IntPtr window, int how);
    public static string Folder() { return Math.Abs(Core.Folder.ToLowerInvariant().GetHashCode()).ToString(); }

    // "Outdated: Update" in Roblarx's settings: the browser may ask this launcher for one thing, the normal update (Core.Update: only
    // from our own page, checked like always). Separate from the helper, so it's there without it and with automatic updates off
    public const string UpdateLink = "com.roblarx.updater.json";
    static string LinkFile { get { return Path.Combine(Core.Folder, UpdateLink); } }
    static IEnumerable<string> LinkKeys { get { return Hosts.Select(h => h.Replace("com.roblarx.helper", "com.roblarx.updater")); } }
    static string LinkAt(string key) { using (var k = Registry.CurrentUser.OpenSubKey(key)) return k == null ? "" : Convert.ToString(k.GetValue("")); }
    public static void LinkUpdates()
    {
        try
        {
            if (Core.Site != "https://github.com" || Helper.Api != null || !File.Exists(App)) return; // the automatic checks never touch the real link
            string want = "{\"name\":\"com.roblarx.updater\",\"description\":\"Roblarx updates\",\"path\":" + new System.Web.Script.Serialization.JavaScriptSerializer().Serialize(App) + ",\"type\":\"stdio\",\"allowed_origins\":[\"chrome-extension://" + Build.ExtensionId + "/\"]}";
            if (!File.Exists(LinkFile) || File.ReadAllText(LinkFile) != want) File.WriteAllText(LinkFile, want);
            foreach (var h in LinkKeys) { string at = LinkAt(h); if (at == "" || !File.Exists(at)) using (var k = Registry.CurrentUser.CreateSubKey(h)) k.SetValue("", LinkFile); } // a second copy never takes over the first one's
        }
        catch (Exception e) { Core.Note("Couldn't link the Update button: " + e.Message); }
    }
    public static void UnlinkUpdates() { try { foreach (var h in LinkKeys) if (string.Equals(LinkAt(h), LinkFile, StringComparison.OrdinalIgnoreCase)) Registry.CurrentUser.DeleteSubKeyTree(h, false); } catch { } }

    // Turn on: starts with Windows, the browser can talk to it, and it starts now
    public static void TurnOn()
    {
        Directory.CreateDirectory(Helper.Dir);
        string manifest = Manifest;
        File.WriteAllText(manifest, "{\"name\":\"com.roblarx.helper\",\"description\":\"Roblarx helper\",\"path\":" + new System.Web.Script.Serialization.JavaScriptSerializer().Serialize(App) + ",\"type\":\"stdio\",\"allowed_origins\":[\"chrome-extension://" + Build.ExtensionId + "/\"]}");
        foreach (var h in Hosts) using (var k = Registry.CurrentUser.CreateSubKey(h)) k.SetValue("", manifest);
        if (Helper.Pref("startWithWindows", OurRun())) using (var k = Registry.CurrentUser.CreateSubKey(RunKey)) k.SetValue(RunName, "\"" + App + "\" --helper");
        if (!Running) Process.Start(new ProcessStartInfo(App, "--helper") { UseShellExecute = false });
        Helper.Note("turned on");
    }
    // Turn off: stops it, removes it from Windows' start list and forgets the login
    public static void TurnOff()
    {
        if (OurRun()) using (var k = Registry.CurrentUser.OpenSubKey(RunKey, true)) if (k != null) k.DeleteValue(RunName, false);
        if (Enabled) Popup.Forget();
        foreach (var h in Hosts) if (Ours(h)) Registry.CurrentUser.DeleteSubKeyTree(h, false);
        try { using (var stop = EventWaitHandle.OpenExisting("Roblarx-helper-stop-" + Folder())) stop.Set(); } catch { }
        Helper.ForgetLogin(); Helper.Status(false, "turned off"); Helper.Note("turned off, login forgotten");
    }

    // "Close Helper Menu": stops the helper until Roblarx is opened again (the login stays)
    public static void Stop()
    {
        try { using (var stop = EventWaitHandle.OpenExisting("Roblarx-helper-stop-" + Folder())) stop.Set(); } catch { }
        if (!Helper.Pref("rememberLogin", true)) { Helper.ForgetLogin(); Helper.Note("closed, login not remembered"); } else Helper.Note("closed (still logged in)");
    }
    // Roblarx opened while the helper is on but not running (closed earlier): start it again
    // (or running, but still the version from before an update: the new one takes its place)
    public static void StartIfStopped() { if (Enabled && Helper.HasLogin && (!Running || Others("helper").Any(FromBefore))) try { Process.Start(new ProcessStartInfo(App, "--helper") { UseShellExecute = false }); } catch { } }

    // After the app updated itself: the new helper gets ready first, then takes the old one's place (no gap, nothing shows up).
    // windowsToo = the person pressed Install: other Roblarx windows still on the old version close as well. A quiet update
    // never touches a window (it waits until none is open).
    public static void Restart(bool windowsToo = false)
    {
        if (windowsToo) foreach (var p in Others("window")) End(p);
        if (Enabled && Running) Process.Start(new ProcessStartInfo(App, "--helper-takeover") { UseShellExecute = false });
    }

    // --helper: run in the tray
    static bool Take(Mutex m, int ms) { try { return m.WaitOne(ms); } catch (AbandonedMutexException) { return true; } }
    public static int RunTray(bool takeOver = false)
    {
        var one = new Mutex(false, Spot);
        var stop = new EventWaitHandle(false, EventResetMode.ManualReset, "Roblarx-helper-stop-" + Folder());
        if (!Take(one, takeOver ? 0 : 1000))
        {
            if (!takeOver && !Others("helper").Any(FromBefore)) return 0; // already running, and up to date
            stop.Set(); // ask the old one to finish what it's doing and leave
            if (!Take(one, 6000)) { foreach (var p in Others("helper")) End(p); if (!Take(one, 5000)) return 1; } // it didn't listen
        }
        stop.Reset(); // that was for the old one
        if (OurRun() && !Helper.Pref("startWithWindows", false)) Helper.SetPref("startWithWindows", true); // on from before it became off by default: written down, so it stays on
        foreach (var p in Others("helper").Where(FromBefore)) End(p); // any other leftover
        WinForms.Application.EnableVisualStyles();
        var icon = new WinForms.NotifyIcon { Icon = System.Drawing.Icon.ExtractAssociatedIcon(Process.GetCurrentProcess().MainModule.FileName), Text = "Roblarx helper", Visible = Helper.Pref("tray", true) };
        DateTime shownFor = DateTime.MinValue; // icon off: it only shows while a notification is up
        string clickTo = null;
        // Clicking the icon opens the helper menu
        icon.MouseClick += (o, e) => { if (e.Button == WinForms.MouseButtons.Left) try { Process.Start(new ProcessStartInfo(App, "--helper-setup") { UseShellExecute = false }); } catch { } };
        icon.BalloonTipClicked += (o, e) => { if (clickTo != null) Process.Start(new ProcessStartInfo("https://www.roblox.com/users/" + clickTo + "/profile") { UseShellExecute = true }); };
        var menu = new WinForms.ContextMenuStrip();
        var state = new WinForms.ToolStripMenuItem("Roblarx helper: on") { Enabled = false };
        var pause = new WinForms.ToolStripMenuItem("Pause");
        bool paused = false;
        pause.Click += (o, e) => { paused = !paused; Helper.paused = paused; pause.Text = paused ? "Resume" : "Pause"; try { if (paused) File.WriteAllText(Path.Combine(Helper.Dir, "paused"), ""); else File.Delete(Path.Combine(Helper.Dir, "paused")); } catch { } };
        menu.Items.Add(state); menu.Items.Add(new WinForms.ToolStripSeparator()); menu.Items.Add(pause);
        menu.Items.Add("Log Out", null, (o, e) => { if (WinForms.MessageBox.Show("Logging out removes your saved login. To log back in, you'll have to copy your Roblox login cookie again.", "Are you sure?", WinForms.MessageBoxButtons.OKCancel, WinForms.MessageBoxIcon.Question) == WinForms.DialogResult.OK) Helper.LogOut(); });
        menu.Items.Add("Close Helper Menu", null, (o, e) => { if (WinForms.MessageBox.Show("This stops the helper completely, so no stats or notifications until it runs again. You stay logged in. It starts again when you open Roblarx.", "Are you sure?", WinForms.MessageBoxButtons.OKCancel, WinForms.MessageBoxIcon.Question) == WinForms.DialogResult.OK) stop.Set(); });
        icon.ContextMenuStrip = menu;
        var ui = new WinForms.Form { ShowInTaskbar = false, WindowState = WinForms.FormWindowState.Minimized, Opacity = 0 };
        ui.Load += (o, e) => ui.Hide();
        var worker = new Thread(() => Helper.Run(n => ui.BeginInvoke((Action)(() =>
        {
            string sub = n.Length > 3 ? n[3] : "", why = Popup.Send(n[0], n[1], sub, "Click to open their profile");
            Helper.Note("notification: " + (why == "" ? "shown by Windows" + Popup.Now() : why == Popup.Blocked ? "Windows has Roblarx notifications turned off" : "old style (" + why + ")"));
            if (why == "" || why == Popup.Blocked) return;
            clickTo = n[0]; icon.BalloonTipTitle = n[1]; icon.BalloonTipText = (n.Length > 3 && n[3] != "" ? n[3] + "\n" : "") + "Roblarx · click to open their profile"; icon.BalloonTipIcon = WinForms.ToolTipIcon.None; icon.Visible = true; shownFor = DateTime.Now.AddSeconds(8); icon.ShowBalloonTip(6000);
        })), () => stop.WaitOne(0))) { IsBackground = true };
        worker.Start();
        new Thread(() => Starter.Run(() => stop.WaitOne(0))) { IsBackground = true }.Start(); // Roblox not starting: noticed and forced
        var tick = new WinForms.Timer { Interval = 1000 };
        tick.Tick += (o, e) =>
        {
            if (stop.WaitOne(0)) { icon.Visible = false; WinForms.Application.Exit(); return; }
            bool want = Helper.Pref("tray", true) || DateTime.Now < shownFor; if (icon.Visible != want) icon.Visible = want; // "System tray icon"
            state.Text = paused ? "Roblarx helper: paused" : !Helper.HasLogin ? "Roblarx helper: needs your login" : Helper.BrowserOn() ? "Roblarx helper: browser is open, standing by" : "Roblarx helper: on";
        };
        tick.Start();
        WinForms.Application.Run(ui);
        icon.Visible = false; icon.Dispose(); GC.KeepAlive(one);
        return 0;
    }
    static bool WaitPaused(EventWaitHandle stop, Func<bool> paused) { while (paused() && !stop.WaitOne(500)) { } return stop.WaitOne(0); }
}
