// The helper in the system tray: a small Roblarx icon (click: the helper menu; right-click: pause, change login, log out, quit) and Roblarx notifications.
using System;
using System.Diagnostics;
using System.IO;
using System.Threading;
using Microsoft.Win32;
using WinForms = System.Windows.Forms;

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
    public static bool Running { get { bool fresh; using (var m = new Mutex(false, "Roblarx-helper-" + Folder(), out fresh)) { if (!fresh) return true; } return false; } }
    static string Folder() { return Math.Abs(Core.Folder.ToLowerInvariant().GetHashCode()).ToString(); }

    // Turn on: starts with Windows, the browser can talk to it, and it starts now
    public static void TurnOn()
    {
        Directory.CreateDirectory(Helper.Dir);
        string manifest = Manifest;
        File.WriteAllText(manifest, "{\"name\":\"com.roblarx.helper\",\"description\":\"Roblarx helper\",\"path\":" + new System.Web.Script.Serialization.JavaScriptSerializer().Serialize(App) + ",\"type\":\"stdio\",\"allowed_origins\":[\"chrome-extension://" + Build.ExtensionId + "/\"]}");
        foreach (var h in Hosts) using (var k = Registry.CurrentUser.CreateSubKey(h)) k.SetValue("", manifest);
        if (Helper.Pref("startWithWindows", true)) using (var k = Registry.CurrentUser.CreateSubKey(RunKey)) k.SetValue(RunName, "\"" + App + "\" --helper");
        if (!Running) Process.Start(new ProcessStartInfo(App, "--helper") { UseShellExecute = false });
        Helper.Note("turned on");
    }
    // Turn off: stops it, removes it from Windows' start list and forgets the login
    public static void TurnOff()
    {
        if (OurRun()) using (var k = Registry.CurrentUser.OpenSubKey(RunKey, true)) if (k != null) k.DeleteValue(RunName, false);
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
    public static void StartIfStopped() { if (Enabled && Helper.HasLogin && !Running) try { Process.Start(new ProcessStartInfo(App, "--helper") { UseShellExecute = false }); } catch { } }

    // After the app updated itself: a running helper stops and starts again from the new app (nothing shows up)
    public static void Restart()
    {
        if (!Enabled || !Running) return;
        try { using (var stop = EventWaitHandle.OpenExisting("Roblarx-helper-stop-" + Folder())) stop.Set(); } catch { return; }
        for (int i = 0; i < 40 && Running; i++) Thread.Sleep(250);
        if (!Running) Process.Start(new ProcessStartInfo(App, "--helper") { UseShellExecute = false });
    }

    // --helper: run in the tray
    public static int RunTray()
    {
        bool first; var one = new Mutex(true, "Roblarx-helper-" + Folder(), out first);
        if (!first) return 0; // already running
        var stop = new EventWaitHandle(false, EventResetMode.ManualReset, "Roblarx-helper-stop-" + Folder());
        WinForms.Application.EnableVisualStyles();
        var icon = new WinForms.NotifyIcon { Icon = System.Drawing.Icon.ExtractAssociatedIcon(Process.GetCurrentProcess().MainModule.FileName), Text = "Roblarx helper", Visible = Helper.Pref("tray", true) };
        DateTime shownFor = DateTime.MinValue; // icon off: it only shows while a notification is up
        string clickTo = null;
        // Clicking the icon opens the helper menu
        icon.MouseClick += (o, e) => { if (e.Button == WinForms.MouseButtons.Left) try { Process.Start(new ProcessStartInfo(App, "--helper-setup") { UseShellExecute = false }); } catch { } };
        icon.BalloonTipClicked += (o, e) => { if (clickTo != null) Process.Start(new ProcessStartInfo("https://www.roblox.com/users/" + clickTo + "/profile") { UseShellExecute = true }); };
        var menu = new WinForms.ContextMenuStrip();
        var state = new WinForms.ToolStripMenuItem("Roblarx helper: checking") { Enabled = false };
        var pause = new WinForms.ToolStripMenuItem("Pause");
        bool paused = false;
        pause.Click += (o, e) => { paused = !paused; Helper.paused = paused; pause.Text = paused ? "Resume" : "Pause"; try { if (paused) File.WriteAllText(Path.Combine(Helper.Dir, "paused"), ""); else File.Delete(Path.Combine(Helper.Dir, "paused")); } catch { } };
        menu.Items.Add(state); menu.Items.Add(new WinForms.ToolStripSeparator()); menu.Items.Add(pause);
        menu.Items.Add("Change login...", null, (o, e) => Process.Start(new ProcessStartInfo(App, "--helper-setup") { UseShellExecute = false }));
        menu.Items.Add("Log Out", null, (o, e) => { if (WinForms.MessageBox.Show("Logging out removes your saved login. To log back in, you'll have to copy your Roblox login cookie again.", "Are you sure?", WinForms.MessageBoxButtons.OKCancel, WinForms.MessageBoxIcon.Question) == WinForms.DialogResult.OK) Helper.LogOut(); });
        menu.Items.Add("Close Helper Menu", null, (o, e) => { if (WinForms.MessageBox.Show("This stops the helper completely, so no stats or notifications until it runs again. You stay logged in. It starts again when you open Roblarx.", "Are you sure?", WinForms.MessageBoxButtons.OKCancel, WinForms.MessageBoxIcon.Question) == WinForms.DialogResult.OK) stop.Set(); });
        icon.ContextMenuStrip = menu;
        var ui = new WinForms.Form { ShowInTaskbar = false, WindowState = WinForms.FormWindowState.Minimized, Opacity = 0 };
        ui.Load += (o, e) => ui.Hide();
        var worker = new Thread(() => Helper.Run(n => ui.BeginInvoke((Action)(() =>
        {
            clickTo = n[0]; icon.BalloonTipTitle = n[1]; icon.BalloonTipText = "Roblarx · click to see their profile"; icon.BalloonTipIcon = WinForms.ToolTipIcon.None; icon.Visible = true; shownFor = DateTime.Now.AddSeconds(8); icon.ShowBalloonTip(6000);
        })), () => stop.WaitOne(0))) { IsBackground = true };
        worker.Start();
        var tick = new WinForms.Timer { Interval = 1000 };
        tick.Tick += (o, e) =>
        {
            if (stop.WaitOne(0)) { icon.Visible = false; WinForms.Application.Exit(); return; }
            bool want = Helper.Pref("tray", true) || DateTime.Now < shownFor; if (icon.Visible != want) icon.Visible = want; // "System tray icon"
            state.Text = paused ? "Roblarx helper: paused" : !Helper.HasLogin ? "Roblarx helper: needs your login" : Helper.BrowserOn() ? "Roblarx helper: browser is open, standing by" : "Roblarx helper: checking";
        };
        tick.Start();
        WinForms.Application.Run(ui);
        icon.Visible = false; icon.Dispose(); GC.KeepAlive(one);
        return 0;
    }
    static bool WaitPaused(EventWaitHandle stop, Func<bool> paused) { while (paused() && !stop.WaitOne(500)) { } return stop.WaitOne(0); }
}
