// The window: welcome > installing (our stickers get stuck on one by one) > how to add it to the browser; and, once installed,
// the on/off switch for updates and uninstall. All art is our own, the same stickers as in the Roblarx popup.
using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Threading;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Controls.Primitives;
using System.Windows.Input;
using System.Windows.Media;
using System.Windows.Media.Animation;
using System.Windows.Media.Effects;
using System.Windows.Media.Imaging;
using System.Windows.Shapes;

static class App
{
    [STAThread]
    static int Main(string[] args)
    {
        if (args.Length > 0 && args[0].StartsWith("chrome-extension://")) { Helper.Bridge(); return 0; } // the browser talking to the helper
        string mode = "", shots = null;
        for (int i = 0; i < args.Length; i++)
        {
            string next = i + 1 < args.Length ? args[i + 1] : "";
            if (args[i] == "--folder") { Core.Folder = next; i++; }
            else if (args[i] == "--task") { Core.Task = next; i++; }
            else if (args[i] == "--site") { Core.Site = next; i++; }
            else if (args[i] == "--zip") { Core.Zip = next; i++; }
            else if (args[i] == "--shots") { shots = next; i++; }
            else if (args[i].StartsWith("--")) mode = args[i]; // other words (like people's IDs for --helper-check) are not commands
        }
        try
        {
            if (mode == "--update") { Core.Update(null); return 0; }
            if (mode == "--install") { Core.Install(null); Console.WriteLine("installed " + Core.Installed()); return 0; }
            if (mode == "--switch") { Core.AutoUpdates = !Core.AutoUpdates; Console.WriteLine(Core.AutoUpdates ? "ON" : "OFF"); return 0; }
            if (mode == "--uninstall") { Tray.TurnOff(); Core.Uninstall(); return 0; }
            if (mode == "--helper") return Tray.RunTray();
            if (mode == "--helper-cycle") { foreach (var n in Helper.Cycle(args.Skip(1).Where(a => System.Text.RegularExpressions.Regex.IsMatch(a, @"^\d+$")))) Console.WriteLine("NEWS: " + n); return 0; } // one round, for the automatic checks
            if (mode == "--status") { Console.WriteLine("folder=" + Core.Folder + "\nme=" + System.Reflection.Assembly.GetExecutingAssembly().Location + "\nhelperOn=" + Tray.Enabled + "\nhasLogin=" + Helper.HasLogin + "\naccount=" + Helper.Account + "\nrunning=" + Tray.Running + "\nsetUp=" + Core.IsSetUp()); return 0; } // what the app sees (for fixing problems)
            if (mode == "--helper-login") { var why = Helper.SetLogin(Console.In.ReadLine()); Console.WriteLine(why ?? "saved: " + Helper.Account); return why == null ? 0 : 1; } // reads the login from input, never from the command line
            if (mode == "--helper-check") { var c = Helper.Check(args.Skip(1).Where(a => System.Text.RegularExpressions.Regex.IsMatch(a, @"^\d+$"))); Console.WriteLine(c == null ? "failed" : c.Count + " changes"); return 0; }
        }
        catch (Exception e) { Core.Note("Couldn't update: " + e.Message); Console.WriteLine(e.Message); return 1; }
        // Opened normally while the helper is already running in the system tray: say so instead of opening a second copy
        if (shots == null && mode == "" && Tray.Running && Helper.HasLogin)
        {
            System.Windows.MessageBox.Show("Roblarx is already open. It's in the system tray: click its icon there to open the menu.", "Roblarx", System.Windows.MessageBoxButton.OK, System.Windows.MessageBoxImage.Information);
            return 0;
        }
        Win.shotsMode = shots;
        var win = new Win();
        if (shots != null) { win.Shots(shots); return 0; }
        if (mode == "--helper-setup") win.Loaded += (o, e) => win.HelperScreen();
        if (mode == "--idle-test") { win.ShowInTaskbar = false; win.WindowStartupLocation = WindowStartupLocation.Manual; win.Left = -5000; win.Top = -5000; win.ShowActivated = false; var quit = new System.Windows.Threading.DispatcherTimer { Interval = TimeSpan.FromSeconds(45) }; quit.Tick += (o, e) => win.Close(); quit.Start(); } // memory check: the window sits open off-screen for 45 s
        new Application().Run(win);
        return 0;
    }
}

class Win : Window
{
    static Brush C(string hex) { var b = (Brush)new BrushConverter().ConvertFromString(hex); b.Freeze(); return b; }
    static readonly Brush Edge = C("#121215"), Page = C("#1b1d1f"), Card = C("#24262a"), Line = C("#3c3f48"), Ink = C("#f7f7f8"), Quiet = C("#a9acb4"), Blue = C("#335fff");
    readonly Grid body = new Grid();

    public Win()
    {
        Title = "Roblarx"; Width = 600; Height = 470; WindowStyle = WindowStyle.None; AllowsTransparency = true; Background = Brushes.Transparent; ResizeMode = ResizeMode.CanMinimize;
        WindowStartupLocation = WindowStartupLocation.CenterScreen; FontFamily = new FontFamily("Segoe UI"); FontSize = 14; Foreground = Ink; UseLayoutRounding = true;
        TextOptions.SetTextFormattingMode(this, TextFormattingMode.Display);
        Icon = Picture(Art.R(true), 64);
        var bar = new DockPanel { Height = 44, Background = Brushes.Transparent, LastChildFill = true };
        bar.MouseLeftButtonDown += (o, e) => { if (e.ButtonState == MouseButtonState.Pressed) DragMove(); };
        var close = Cross(); close.Click += (o, e) => Close(); DockPanel.SetDock(close, Dock.Right); bar.Children.Add(close);

        bar.Children.Add(new StackPanel { Orientation = Orientation.Horizontal, Margin = new Thickness(18, 0, 0, 0), VerticalAlignment = VerticalAlignment.Center, Children = { Img(Art.R(false), 24), T("Roblarx", 13, true, Quiet, new Thickness(8, 0, 0, 0)) } });
        // "← Main menu" sits under the Roblarx logo, at the top left of the page (only on the helper menu)
        backSlot = new Border { Margin = new Thickness(18, 0, 0, 0), HorizontalAlignment = HorizontalAlignment.Left };
        var inside = new DockPanel(); DockPanel.SetDock(bar, Dock.Top); DockPanel.SetDock(backSlot, Dock.Top); inside.Children.Add(bar); inside.Children.Add(backSlot); inside.Children.Add(body);
        // the same look as the Roblarx popup: a rounded frame on a darker edge
        Content = new Border { LayoutTransform = new ScaleTransform(Size, Size), Margin = new Thickness(14), CornerRadius = new CornerRadius(20), Background = Edge, Padding = new Thickness(7), Effect = new DropShadowEffect { BlurRadius = 22, ShadowDepth = 3, Opacity = .5 },
            Child = new Border { CornerRadius = new CornerRadius(14), Background = Page, BorderBrush = Line, BorderThickness = new Thickness(1), Child = inside } };
        var trim = new System.Windows.Threading.DispatcherTimer { Interval = TimeSpan.FromSeconds(3) }; trim.Tick += (o, e) => { Helper.Trim(); trim.Interval = TimeSpan.FromSeconds(20); }; trim.Start(); // light on memory while open
        bool here = false; try { here = Core.IsSetUp(); } catch { }
        // "Start with the helper menu open" (on by default): straight to the helper menu when the helper is on
        if (here && shotsMode == null) Tray.StartIfStopped(); // closed earlier with "Close Helper Menu": opening Roblarx starts it again
        if (here && Helper.HasLogin && Helper.Pref("openHelper", true)) HelperScreen(); else if (here) Manage(); else Welcome();
    }

    // ---------- Pieces ----------
    static TextBlock T(string text, double size, bool bold, Brush color, Thickness margin, TextAlignment align = TextAlignment.Left) { return new TextBlock { Text = text, FontSize = size, FontWeight = bold ? FontWeights.SemiBold : FontWeights.Normal, Foreground = color, Margin = margin, TextWrapping = TextWrapping.Wrap, TextAlignment = align, VerticalAlignment = VerticalAlignment.Center }; }
    static Image Img(Drawing d, double size) { return new Image { Source = new DrawingImage(d), Width = size, Height = size, Stretch = Stretch.Uniform }; }
    static BitmapSource Picture(Drawing d, int size) { var v = new DrawingVisual(); using (var c = v.RenderOpen()) c.DrawImage(new DrawingImage(d), new Rect(0, 0, size, size)); var b = new RenderTargetBitmap(size, size, 96, 96, PixelFormats.Pbgra32); b.Render(v); return b; }
    static Button Btn(string text, bool main, Action go)
    {
        var face = new FrameworkElementFactory(typeof(Border)); face.Name = "f";
        face.SetValue(Border.CornerRadiusProperty, new CornerRadius(9)); face.SetValue(Border.BackgroundProperty, main ? Blue : Brushes.Transparent);
        face.SetValue(Border.BorderBrushProperty, main ? Blue : Line); face.SetValue(Border.BorderThicknessProperty, new Thickness(1)); face.SetValue(Border.PaddingProperty, main ? new Thickness(30, 9, 30, 10) : new Thickness(13, 5, 13, 6));
        var cp = new FrameworkElementFactory(typeof(ContentPresenter)); cp.SetValue(HorizontalAlignmentProperty, HorizontalAlignment.Center); cp.SetValue(VerticalAlignmentProperty, VerticalAlignment.Center); face.AppendChild(cp);
        var t = new ControlTemplate(typeof(Button)) { VisualTree = face };
        var over = new Trigger { Property = IsMouseOverProperty, Value = true }; over.Setters.Add(new Setter(Border.BackgroundProperty, C(main ? "#4a72ff" : "#33363f"), "f")); t.Triggers.Add(over);
        var b = new Button { Content = text, Template = t, Foreground = Ink, FontSize = main ? 15 : 13, FontWeight = FontWeights.SemiBold, Cursor = Cursors.Hand };
        b.Click += (o, e) => go(); return b;
    }
    static Button Cross()
    {
        var face = new FrameworkElementFactory(typeof(Border)); face.Name = "f"; face.SetValue(Border.BackgroundProperty, Brushes.Transparent); face.SetValue(Border.CornerRadiusProperty, new CornerRadius(8));
        var x = new FrameworkElementFactory(typeof(System.Windows.Shapes.Path)); x.SetValue(System.Windows.Shapes.Path.DataProperty, Geometry.Parse("M0 0 L10 10 M10 0 L0 10")); x.SetValue(Shape.StrokeProperty, Quiet); x.SetValue(Shape.StrokeThicknessProperty, 1.5); x.SetValue(HorizontalAlignmentProperty, HorizontalAlignment.Center); x.SetValue(VerticalAlignmentProperty, VerticalAlignment.Center); face.AppendChild(x);
        var t = new ControlTemplate(typeof(Button)) { VisualTree = face }; var over = new Trigger { Property = IsMouseOverProperty, Value = true }; over.Setters.Add(new Setter(Border.BackgroundProperty, C("#33363f"), "f")); t.Triggers.Add(over);
        return new Button { Template = t, Width = 32, Height = 28, Margin = new Thickness(0, 8, 8, 8), ToolTip = "Close" };
    }
    static Border Box(UIElement child, Thickness margin) { return new Border { Background = Card, BorderBrush = Line, BorderThickness = new Thickness(1), CornerRadius = new CornerRadius(12), Padding = new Thickness(14, 11, 14, 11), Margin = margin, Child = child }; }
    bool tall; // the helper's screen has more to say
    public static string shotsMode; // set while taking pictures (never starts the helper then)
    Border backSlot; // "← Main menu", top left, on the helper menu
    bool tallest; // the helper menu has the most rows
    const double Size = 0.88; // the whole window, scaled down evenly so it isn't big on screen
    void Show(UIElement screen) { if (backSlot != null) backSlot.Child = null; Height = Math.Round((tallest ? 720 : tall ? 600 : 470) * Size); Width = Math.Round((tallest ? 880 : 600) * Size); tall = false; tallest = false; body.Children.Clear(); body.Children.Add(screen); screen.BeginAnimation(OpacityProperty, new DoubleAnimation(0, 1, TimeSpan.FromMilliseconds(220))); }
    static void Pop(FrameworkElement e, double from, int ms, double turn)
    {
        var s = new ScaleTransform(1, 1); var r = new RotateTransform(0); e.RenderTransformOrigin = new Point(.5, .5); e.RenderTransform = new TransformGroup { Children = { s, r } };
        var a = new DoubleAnimation(from, 1, TimeSpan.FromMilliseconds(ms)) { EasingFunction = new BackEase { Amplitude = .9, EasingMode = EasingMode.EaseOut } };
        s.BeginAnimation(ScaleTransform.ScaleXProperty, a); s.BeginAnimation(ScaleTransform.ScaleYProperty, a);
        r.BeginAnimation(RotateTransform.AngleProperty, new DoubleAnimation(turn, 0, TimeSpan.FromMilliseconds(ms)) { EasingFunction = new BackEase { Amplitude = .6, EasingMode = EasingMode.EaseOut } });
        e.BeginAnimation(OpacityProperty, new DoubleAnimation(0, 1, TimeSpan.FromMilliseconds(ms / 3)));
    }

    // ---------- 1. Welcome ----------
    void Welcome()
    {
        var r = Img(Art.R(false), 128);
        Show(new StackPanel { VerticalAlignment = VerticalAlignment.Center, Margin = new Thickness(40, 0, 40, 26), Children = {
            r, T("Roblarx", 30, true, Ink, new Thickness(0, 12, 0, 0), TextAlignment.Center),
            T("Makes the Roblox website better: see what friends are\nplaying, join in one click, and give it your own colors.", 15, false, Quiet, new Thickness(0, 6, 0, 22), TextAlignment.Center),
            Center(Btn("Install", true, Install)), T("Keeps itself up to date after this", 12.5, false, Quiet, new Thickness(0, 12, 0, 0), TextAlignment.Center) } });
        Pop(r, .5, 520, -16);
    }
    static UIElement Center(FrameworkElement e) { e.HorizontalAlignment = HorizontalAlignment.Center; return e; }

    // ---------- 2. Installing ----------
    static readonly string[] Steps = { "Getting Roblarx", "Checking that it's the real one", "Putting it in place", "Turning on automatic updates" };
    readonly FrameworkElement[] stickers = new FrameworkElement[4];
    TextBlock doing; Border fill; double full = 420;
    UIElement Installing()
    {
        var row = new UniformGrid { Rows = 1, Width = full, Margin = new Thickness(0, 0, 0, 30) };
        for (int i = 0; i < 4; i++)
        {
            stickers[i] = Img(Art.Stickers[i](), 92); stickers[i].Opacity = 0;
            row.Children.Add(new Grid { Children = { new Border { Width = 76, Height = 76, CornerRadius = new CornerRadius(20), BorderBrush = Line, BorderThickness = new Thickness(1.5), Background = Card }, stickers[i] } }); // an empty spot, then its sticker
        }
        doing = T(Steps[0], 17, true, Ink, new Thickness(0, 0, 0, 14), TextAlignment.Center);
        fill = new Border { Background = Blue, CornerRadius = new CornerRadius(5), HorizontalAlignment = HorizontalAlignment.Left, Width = 10 };
        return new StackPanel { VerticalAlignment = VerticalAlignment.Center, Margin = new Thickness(0, 0, 0, 34), Children = { row, doing, new Border { Width = full, Height = 10, CornerRadius = new CornerRadius(5), Background = C("#33363f"), Child = fill } } };
    }
    void Reached(int done) // "done" stickers are on
    {
        if (done < 4) doing.Text = Steps[done] + "..."; else doing.Text = "Done!";
        fill.BeginAnimation(WidthProperty, new DoubleAnimation(Math.Max(10, full * done / 4), TimeSpan.FromMilliseconds(420)) { EasingFunction = new CubicEase { EasingMode = EasingMode.EaseOut } });
        if (done > 0 && stickers[done - 1].Opacity == 0) Pop(stickers[done - 1], 1.9, 430, done % 2 == 0 ? 18 : -18); // slapped on
    }
    void Install()
    {
        Show(Installing()); Reached(0);
        new Thread(() =>
        {
            Exception wrong = null; int at = 0;
            Action<int> to = n => { while (at < n) { at++; Thread.Sleep(480); int k = at; Dispatcher.Invoke(() => Reached(k)); } }; // slow enough to see
            try { Core.Install(to); to(4); Thread.Sleep(900); } catch (Exception e) { wrong = e; Core.Note("Couldn't install: " + e.Message); }
            Dispatcher.Invoke(() => { if (wrong == null) Add(); else Wrong(); });
        }) { IsBackground = true }.Start();
    }
    void Wrong()
    {
        Show(new StackPanel { VerticalAlignment = VerticalAlignment.Center, Margin = new Thickness(60, 0, 60, 34), Children = {
            T("That didn't work", 22, true, Ink, new Thickness(0, 0, 0, 6), TextAlignment.Center), T("Check your internet connection and try again. Nothing on your PC was changed for the worse.", 14, false, Quiet, new Thickness(0, 0, 0, 20), TextAlignment.Center), Center(Btn("Try again", true, Install)) } });
    }

    // ---------- 3. Add it to the browser ----------
    void Add()
    {
        var browsers = new WrapPanel { HorizontalAlignment = HorizontalAlignment.Right };
        foreach (var b in Core.Browsers().Take(3)) { var which = b; var x = Btn("Open " + b.Key, false, () => { try { Core.OpenExtensions(which); } catch { } }); x.Margin = new Thickness(6, 0, 0, 0); browsers.Children.Add(x); }
        Button copy = null; copy = Btn("Copy the folder", false, () => { try { Clipboard.SetText(Core.Extension); copy.Content = "Copied!"; } catch { } });
        Show(new StackPanel { Margin = new Thickness(26, 0, 26, 0), Children = {
            T("One last thing", 22, true, Ink, new Thickness(0)), T("Your browser needs you to add it yourself. Only this once.", 14, false, Quiet, new Thickness(0, 2, 0, 12)),
            Step(1, "Open your extensions page", "Or type chrome://extensions in the address bar", browsers),
            Step(2, "Turn on Developer mode", "The switch at the top right. Leave it on.", null),
            Step(3, "Click Load unpacked and pick the folder", "Paste it in the bar at the top, Enter, Select Folder", copy),
            new Grid { Margin = new Thickness(0, 13, 0, 0), Children = { new StackPanel { VerticalAlignment = VerticalAlignment.Center, Children = { T("Then open roblox.com. From now on it updates itself.", 13, false, Quiet, new Thickness(0)), HelperLink() } }, new Border { HorizontalAlignment = HorizontalAlignment.Right, VerticalAlignment = VerticalAlignment.Center, Child = Btn("Done", true, Close) } } } } });
    }
    // A small, quiet line: only for people looking for it
    UIElement HelperLink()
    {
        var link = new System.Windows.Documents.Hyperlink(new System.Windows.Documents.Run("Set up the helper")) { Foreground = C("#8fb0ff"), TextDecorations = null, Cursor = Cursors.Hand };
        link.Click += (o, e) => HelperScreen();
        var t = new TextBlock { FontSize = 11.5, Foreground = C("#7d818b"), Margin = new Thickness(0, 3, 0, 0) };
        t.Inlines.Add("Want stats with the browser closed? "); t.Inlines.Add(link); t.Inlines.Add(" (optional)");
        return t;
    }
    static Border Step(int n, string what, string how, UIElement right)
    {
        var d = new DockPanel { LastChildFill = true };
        var dot = new Border { Width = 28, Height = 28, CornerRadius = new CornerRadius(14), Background = Blue, Margin = new Thickness(0, 0, 13, 0), VerticalAlignment = VerticalAlignment.Center, Child = new TextBlock { Text = n.ToString(), FontWeight = FontWeights.Bold, HorizontalAlignment = HorizontalAlignment.Center, VerticalAlignment = VerticalAlignment.Center } };
        DockPanel.SetDock(dot, Dock.Left); d.Children.Add(dot);
        if (right != null) { DockPanel.SetDock(right, Dock.Right); ((FrameworkElement)right).VerticalAlignment = VerticalAlignment.Center; d.Children.Add(right); }
        d.Children.Add(new StackPanel { VerticalAlignment = VerticalAlignment.Center, Children = { T(what, 14, true, Ink, new Thickness(0)), T(how, 12.5, false, Quiet, new Thickness(0, 1, 0, 0)) } });
        return Box(d, new Thickness(0, 0, 0, 8));
    }

    // ---------- Already installed ----------
    void Manage()
    {
        var on = new ToggleButton { IsChecked = Core.AutoUpdates, Template = SwitchLook(), Cursor = Cursors.Hand, VerticalAlignment = VerticalAlignment.Center };
        on.Click += (o, e) => { bool want = on.IsChecked == true; if (launcherTick != null) launcherTick.IsEnabled = want; ThreadPool.QueueUserWorkItem(x => { try { Core.AutoUpdates = want; } catch { } }); };
        launcherWanted = on.IsChecked == true;
        var row = new DockPanel(); DockPanel.SetDock(on, Dock.Right); row.Children.Add(on);
        TextBlock extTip;
        var extInfo = InfoDot(new[] {
            "Updates Roblarx itself: the extension in your browser. New versions arrive within a few minutes, get checked first (only lookups on roblox.com, nothing extra allowed), and your browser switches over by itself.",
            "Your order, colors and settings stay through every update.",
            "Off: Roblarx stays on the version you have. The launcher updates below use the same check, so they pause too." }, out extTip);
        shotExtTip = extTip;
        row.Children.Add(new StackPanel { Margin = new Thickness(0, 0, 14, 0), Children = { new StackPanel { Orientation = Orientation.Horizontal, Children = { T("Automatic extension updates", 14, true, Ink, new Thickness(0)), extInfo } }, T("Keeps Roblarx in your browser up to date by itself", 12.5, false, Quiet, new Thickness(0, 1, 0, 0)) } });
        var foot = new StackPanel { Orientation = Orientation.Horizontal, HorizontalAlignment = HorizontalAlignment.Center, Margin = new Thickness(0, 16, 0, 0) };
        foot.Children.Add(Btn("How to add it to a browser", false, Add)); var hp = Btn(Tray.Enabled ? "Helper: on" : "Helper (optional)", false, HelperScreen); hp.Margin = new Thickness(8, 0, 0, 0); foot.Children.Add(hp); var un = Btn("Uninstall", false, Remove); un.Margin = new Thickness(8, 0, 0, 0); foot.Children.Add(un);
        var r = Img(Art.R(false), 80);
        tall = true;
        Show(new StackPanel { VerticalAlignment = VerticalAlignment.Center, Margin = new Thickness(40, 0, 40, 30), Children = { r, T("Roblarx is installed", 24, true, Ink, new Thickness(0, 10, 0, 0), TextAlignment.Center), T("Version " + Core.Installed(), 14, false, Quiet, new Thickness(0, 2, 0, 18), TextAlignment.Center), Box(row, new Thickness(0)), Box(LauncherPart(), new Thickness(0, 10, 0, 0)), foot } });
        Pop(r, .5, 520, -16);
    }
    // ---------- The launcher (this app): automatic updates + check for updates ----------
    Core.AppRelease shotFound; // pictures only
    ToggleButton launcherTick; bool launcherWanted = true; // the launcher's automatic updates ride on the same check: greyed out while that's off
    TextBlock shotTip, shotExtTip; // pictures only: the hover texts, drawn on their own
    UIElement LauncherPart()
    {
        var tick = new ToggleButton { IsChecked = Core.AppAutoUpdates, Template = TickLook(), Cursor = Cursors.Hand, VerticalAlignment = VerticalAlignment.Center, Margin = new Thickness(0, 0, 9, 0) };
        tick.Click += (o, e) => { try { Core.AppAutoUpdates = tick.IsChecked == true; } catch { } };
        launcherTick = tick; tick.IsEnabled = launcherWanted; tick.IsEnabledChanged += (o, e) => tick.Opacity = tick.IsEnabled ? 1 : .45; tick.Opacity = tick.IsEnabled ? 1 : .45;
        TextBlock tipText;
        var info = InfoDot(new[] {
            "Two kinds of updates: Automatic extension updates (above) update Roblarx in your browser. This one updates the launcher: this app, which also runs the helper.",
            "Turn this on only if you use the helper and want it to update by itself. Not using the helper? Leave it off: the launcher only matters for the helper.",
            "How it updates: every couple of minutes the launcher checks Roblarx's GitHub page. When there's a newer launcher, it downloads it and checks it against the fingerprint published with it (anything that doesn't match is refused), then swaps it in quietly: no window, no pop-up, and only while you're not using it.",
            "Why: the launcher runs the helper. Updates keep the helper working with new Roblarx versions and bring fixes.",
            "Off: nothing changes by itself. Use Check for updates whenever you like. It uses the same check as Automatic extension updates above, so it only works while that one is on." }, out tipText);
        shotTip = tipText;
        var said = new TextBlock { FontSize = 12.5, Foreground = Quiet, Margin = new Thickness(0, 1, 0, 0), Text = "Keeps this app and the helper up to date · launcher " + Build.AppVersion, TextWrapping = TextWrapping.Wrap };
        var title = new StackPanel { Orientation = Orientation.Horizontal, Children = { tick, T("Automatic launcher updates", 14, true, Ink, new Thickness(0)), info } };
        var left = new StackPanel { VerticalAlignment = VerticalAlignment.Center, Children = { title, new Border { Margin = new Thickness(27, 0, 0, 0), Child = said } } };
        var right = new Border { VerticalAlignment = VerticalAlignment.Center };
        Action<Core.AppRelease> ready = null;
        Action check = null; check = () =>
        {
            said.Text = "Checking..."; said.Foreground = Quiet; right.Child = null;
            new Thread(() => { Core.AppRelease a = null; string fail = null; try { a = Core.CheckApp(); } catch (Exception e) { fail = e.Message; }
                Dispatcher.Invoke(() => { if (fail != null) { said.Text = "Couldn't check (" + fail + ")"; said.Foreground = C("#ff8a80"); right.Child = Btn("Try again", false, () => { }); ((Button)right.Child).Click += (o, e) => check(); }
                    else if (a == null) { said.Text = "You're up to date (launcher " + Build.AppVersion + ")"; said.Foreground = C("#7ee2a8"); right.Child = Btn("Check for updates", false, () => { }); ((Button)right.Child).Click += (o, e) => check(); }
                    else ready(a); }); }) { IsBackground = true }.Start();
        };
        ready = a =>
        {
            said.Text = "Launcher " + a.Version + " is ready (you have " + Build.AppVersion + ")"; said.Foreground = C("#8fb0ff");
            right.Child = Btn("Install", true, () =>
            {
                said.Text = "Installing..."; said.Foreground = Quiet; right.Child = null;
                new Thread(() => { string fail = null; try { Core.InstallApp(a); } catch (Exception e) { fail = e.Message; }
                    Dispatcher.Invoke(() => { if (fail != null) { said.Text = "Couldn't install (" + fail + ")"; said.Foreground = C("#ff8a80"); right.Child = Btn("Try again", false, () => { }); ((Button)right.Child).Click += (o, e) => ready(a); return; }
                        System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo(System.IO.Path.Combine(Core.Folder, Core.AppName)) { UseShellExecute = false }); Close(); }); }) { IsBackground = true }.Start();
            });
        };
        var checkBtn = Btn("Check for updates", false, () => check()); checkBtn.ToolTip = Tip("Looks for a newer launcher right now. You choose whether to install it.");
        right.Child = checkBtn;
        if (shotFound != null) ready(shotFound);
        var row = new DockPanel(); DockPanel.SetDock(right, Dock.Right); row.Children.Add(right); row.Children.Add(left);
        return row;
    }
    // A small (i): hover it to read what something does
    Border InfoDot(string[] lines, out TextBlock text)
    {
        var t = new TextBlock { TextWrapping = TextWrapping.Wrap, MaxWidth = 330, FontSize = 12.5, Foreground = Ink, LineHeight = 18 };
        foreach (var line in lines) { if (t.Inlines.Count > 0) { t.Inlines.Add(new System.Windows.Documents.LineBreak()); t.Inlines.Add(new System.Windows.Documents.LineBreak()); } t.Inlines.Add(line); }
        var dot = new Border { Width = 18, Height = 18, CornerRadius = new CornerRadius(9), BorderBrush = Quiet, BorderThickness = new Thickness(1.4), Margin = new Thickness(8, 0, 0, 0), VerticalAlignment = VerticalAlignment.Center, Cursor = Cursors.Help, Background = Brushes.Transparent,
            Child = new TextBlock { Text = "i", FontSize = 11.5, FontWeight = FontWeights.Bold, FontFamily = new FontFamily("Georgia"), Foreground = Quiet, HorizontalAlignment = HorizontalAlignment.Center, VerticalAlignment = VerticalAlignment.Center, Margin = new Thickness(0, -1, 0, 0) },
            ToolTip = Tip(t) };
        ToolTipService.SetInitialShowDelay(dot, 120); ToolTipService.SetShowDuration(dot, 60000);
        text = t; return dot;
    }
    static ToolTip Tip(object content) { return new ToolTip { Content = content, Background = C("#2b2e35"), Foreground = Ink, BorderBrush = Line, Padding = new Thickness(12, 10, 12, 10), HasDropShadow = true }; }
    static ControlTemplate TickLook() // our own tick box: rounded square, blue with a white tick when on
    {
        var face = new FrameworkElementFactory(typeof(Border)); face.Name = "f"; face.SetValue(WidthProperty, 18.0); face.SetValue(HeightProperty, 18.0); face.SetValue(Border.CornerRadiusProperty, new CornerRadius(5)); face.SetValue(Border.BackgroundProperty, Brushes.Transparent); face.SetValue(Border.BorderBrushProperty, C("#6b6f7a")); face.SetValue(Border.BorderThicknessProperty, new Thickness(1.5));
        var mark = new FrameworkElementFactory(typeof(System.Windows.Shapes.Path)); mark.Name = "m"; mark.SetValue(System.Windows.Shapes.Path.DataProperty, Geometry.Parse("M3.5 8.5 L7 12 L13.5 4.5")); mark.SetValue(Shape.StrokeProperty, Brushes.White); mark.SetValue(Shape.StrokeThicknessProperty, 2.2); mark.SetValue(Shape.StrokeStartLineCapProperty, PenLineCap.Round); mark.SetValue(Shape.StrokeEndLineCapProperty, PenLineCap.Round); mark.SetValue(Shape.StrokeLineJoinProperty, PenLineJoin.Round); mark.SetValue(VisibilityProperty, Visibility.Hidden); face.AppendChild(mark);
        var t = new ControlTemplate(typeof(ToggleButton)) { VisualTree = face }; var on = new Trigger { Property = ToggleButton.IsCheckedProperty, Value = true };
        on.Setters.Add(new Setter(Border.BackgroundProperty, Blue, "f")); on.Setters.Add(new Setter(Border.BorderBrushProperty, Blue, "f")); on.Setters.Add(new Setter(VisibilityProperty, Visibility.Visible, "m")); t.Triggers.Add(on); return t;
    }
    static ControlTemplate SegLook(bool first, bool last) // one part of a side-by-side choice
    {
        var face = new FrameworkElementFactory(typeof(Border)); face.Name = "f"; face.SetValue(Border.BackgroundProperty, Brushes.Transparent); face.SetValue(Border.BorderBrushProperty, Line);
        face.SetValue(Border.BorderThicknessProperty, new Thickness(first ? 1 : 0, 1, 1, 1)); face.SetValue(Border.CornerRadiusProperty, new CornerRadius(first ? 8 : 0, last ? 8 : 0, last ? 8 : 0, first ? 8 : 0)); face.SetValue(Border.PaddingProperty, new Thickness(10, 5, 10, 6));
        var cp = new FrameworkElementFactory(typeof(ContentPresenter)); cp.SetValue(HorizontalAlignmentProperty, HorizontalAlignment.Center); face.AppendChild(cp);
        var t = new ControlTemplate(typeof(ToggleButton)) { VisualTree = face };
        var on = new Trigger { Property = ToggleButton.IsCheckedProperty, Value = true }; on.Setters.Add(new Setter(Border.BackgroundProperty, Blue, "f")); on.Setters.Add(new Setter(Border.BorderBrushProperty, Blue, "f")); t.Triggers.Add(on);
        var over = new MultiTrigger(); over.Conditions.Add(new Condition(IsMouseOverProperty, true)); over.Conditions.Add(new Condition(ToggleButton.IsCheckedProperty, false)); over.Setters.Add(new Setter(Border.BackgroundProperty, C("#33363f"), "f")); t.Triggers.Add(over);
        return t;
    }
    static ControlTemplate SwitchLook()
    {
        var face = new FrameworkElementFactory(typeof(Border)); face.Name = "f"; face.SetValue(WidthProperty, 42.0); face.SetValue(HeightProperty, 24.0); face.SetValue(Border.CornerRadiusProperty, new CornerRadius(12)); face.SetValue(Border.BackgroundProperty, C("#5a5d66"));
        var knob = new FrameworkElementFactory(typeof(Ellipse)); knob.Name = "k"; knob.SetValue(WidthProperty, 18.0); knob.SetValue(HeightProperty, 18.0); knob.SetValue(Shape.FillProperty, Brushes.White); knob.SetValue(HorizontalAlignmentProperty, HorizontalAlignment.Left); knob.SetValue(MarginProperty, new Thickness(3)); face.AppendChild(knob);
        var t = new ControlTemplate(typeof(ToggleButton)) { VisualTree = face }; var on = new Trigger { Property = ToggleButton.IsCheckedProperty, Value = true };
        on.Setters.Add(new Setter(Border.BackgroundProperty, Blue, "f")); on.Setters.Add(new Setter(HorizontalAlignmentProperty, HorizontalAlignment.Right, "k")); t.Triggers.Add(on); return t;
    }
    // ---------- The helper (optional): warning first, then the login, then on ----------
    // "Are you sure?" before logging out: the login is removed and has to be copied from Roblox again
    void ConfirmLogOut()
    {
        tall = true;
        Show(new StackPanel { VerticalAlignment = VerticalAlignment.Center, Margin = new Thickness(60, 0, 60, 40), Children = {
            T("Are you sure?", 22, true, Ink, new Thickness(0, 0, 0, 8), TextAlignment.Center),
            T("Logging out removes your saved login. To log back in, you'll have to copy your Roblox login cookie again.", 14, false, Quiet, new Thickness(0, 0, 0, 20), TextAlignment.Center),
            new StackPanel { Orientation = Orientation.Horizontal, HorizontalAlignment = HorizontalAlignment.Center, Children = { Btn("Cancel", false, HelperScreen), new Border { Width = 10 }, Btn("Log Out", true, () => { Helper.LogOut(); HelperScreen(); }) } } } });
    }
    // "Are you sure?" before stopping the helper completely (still logged in; it starts again when Roblarx opens)
    void ConfirmClose()
    {
        tall = true;
        Show(new StackPanel { VerticalAlignment = VerticalAlignment.Center, Margin = new Thickness(60, 0, 60, 40), Children = {
            T("Are you sure?", 22, true, Ink, new Thickness(0, 0, 0, 8), TextAlignment.Center),
            T("This stops the helper completely, so no stats or notifications until it runs again. " + (Helper.Pref("rememberLogin", true) ? "You stay logged in." : "Your login is forgotten (Remember my login is off).") + " It starts again when you open Roblarx" + (Tray.StartsWithWindows ? " or restart your PC." : "."), 14, false, Quiet, new Thickness(0, 0, 0, 20), TextAlignment.Center),
            new StackPanel { Orientation = Orientation.Horizontal, HorizontalAlignment = HorizontalAlignment.Center, Children = { Btn("Cancel", false, HelperScreen), new Border { Width = 10 }, Btn("Close Helper Menu", true, () => { Tray.Stop(); Close(); }) } } } });
    }
    // One real lookup, shown as a real Windows notification (and written under the button)
    void SendTest(TextBlock said)
    {
        said.Text = "Checking with Roblox..."; said.Foreground = Quiet;
        new Thread(() =>
        {
            var r = Helper.TestLookup();
            Dispatcher.Invoke(() =>
            {
                bool ok = r[1].StartsWith("Test:"); said.Text = ok ? "Sent: " + r[1].Substring(6) : r[1] + ": " + r[2]; said.Foreground = ok ? C("#7ee2a8") : C("#ff8a80");
                var icon = new System.Windows.Forms.NotifyIcon { Icon = System.Drawing.Icon.ExtractAssociatedIcon(System.Diagnostics.Process.GetCurrentProcess().MainModule.FileName), Visible = true, Text = "Roblarx" };
                icon.ShowBalloonTip(6000, r[1], r[2], System.Windows.Forms.ToolTipIcon.None);
                var t = new System.Windows.Threading.DispatcherTimer { Interval = TimeSpan.FromSeconds(9) }; t.Tick += (o, e) => { t.Stop(); icon.Visible = false; icon.Dispose(); }; t.Start();
            });
        }) { IsBackground = true }.Start();
    }
    // The Activity list on the right of the helper menu: what people did, newest first, for the time you pick
    List<Dictionary<string, object>> shotActivity; // pictures only
    UIElement ActivityPanel()
    {
        var rows = new StackPanel();
        var pick = new StackPanel { Orientation = Orientation.Horizontal, VerticalAlignment = VerticalAlignment.Center };
        var segs = new List<ToggleButton>();
        Action fill = null;
        foreach (var o in new[] { new object[] { 24, "24h" }, new object[] { 72, "3 days" }, new object[] { 168, "Week" } })
        {
            var b = new ToggleButton { Content = o[1], Tag = o[0], IsChecked = Helper.PrefNum("activityHours", 24) == Convert.ToDouble(o[0]), Template = SegLook(segs.Count == 0, (int)o[0] == 168), Cursor = Cursors.Hand, Foreground = Ink, FontSize = 12, FontWeight = FontWeights.SemiBold };
            b.Click += (x, e) => { Helper.SetPref("activityHours", (int)b.Tag); foreach (var y in segs) y.IsChecked = y == b; fill(); };
            segs.Add(b); pick.Children.Add(b);
        }
        fill = () =>
        {
            rows.Children.Clear();
            int hours = (int)Helper.PrefNum("activityHours", 24);
            bool everyone = Helper.Pref("activityEveryone", false); var bells = Helper.Belled();
            var items = (shotActivity ?? Helper.Activity(hours)).Where(x => (everyone || shotActivity != null || bells.Contains(Convert.ToString(x["id"]))) && (!Helper.Pref("activityGamesOnly", false) || x.ContainsKey("game"))).ToList(); // your bell people unless "Everyone"
            if (items.Count == 0) { rows.Children.Add(T(everyone ? "Nothing yet. Activity shows up here while the helper is running (the browser closed)." : "Nothing from your bell people yet. Put the bell on someone in Roblarx, or switch to Everyone.", 12.5, false, Quiet, new Thickness(4, 6, 4, 0))); return; }
            string day = null;
            foreach (var a in items)
            {
                var when = new DateTime(1970, 1, 1, 0, 0, 0, DateTimeKind.Utc).AddMilliseconds(Convert.ToDouble(a["t"])).ToLocalTime();
                string d = (when.Date == DateTime.Today ? "Today" : when.Date == DateTime.Today.AddDays(-1) ? "Yesterday" : when.ToString("dddd")) + ", " + when.ToString("MMM d"); // a new header at 12 AM each day, with the date
                if (d != day) { day = d; rows.Children.Add(T(d, 12, true, Quiet, new Thickness(2, rows.Children.Count == 0 ? 0 : 10, 0, 4))); }
                bool bell = a.ContainsKey("bell") && (bool)a["bell"];
                var line = new TextBlock { TextWrapping = TextWrapping.Wrap, FontSize = 13, Foreground = Ink, Margin = new Thickness(2, 3, 2, 3) };
                line.Inlines.Add(new System.Windows.Documents.Run(when.ToString("h:mm tt") + "  ") { Foreground = Quiet, FontSize = 12 });
                line.Inlines.Add(new System.Windows.Documents.Run(Convert.ToString(a["name"])) { FontWeight = FontWeights.SemiBold });
                string what = Convert.ToString(a["what"]), game = a.ContainsKey("game") ? Convert.ToString(a["game"]) : "";
                if (game != "" && what.EndsWith(game))
                {
                    // the game: hover for details (how long, when, who with), click to open its page
                    var after = items.Where(x => Convert.ToString(x["id"]) == Convert.ToString(a["id"]) && Convert.ToDouble(x["t"]) > Convert.ToDouble(a["t"])).OrderBy(x => Convert.ToDouble(x["t"])).FirstOrDefault();
                    double mins = Math.Max(1, Math.Round(((after != null ? Convert.ToDouble(after["t"]) : (DateTime.UtcNow - new DateTime(1970, 1, 1)).TotalMilliseconds) - Convert.ToDouble(a["t"])) / 60000));
                    string howLong = mins < 60 ? "~" + mins + " min" : "~" + Math.Round(mins / 6) / 10 + " h";
                    var pic = new Image { Width = 200, Height = 112, Stretch = Stretch.UniformToFill, Margin = new Thickness(0, 0, 0, 6), Visibility = Visibility.Collapsed };
                    var summary = new TextBlock { FontSize = 11.5, Foreground = Quiet, TextWrapping = TextWrapping.Wrap, MaxWidth = 200, Margin = new Thickness(0, 2, 0, 4), Visibility = Visibility.Collapsed };
                    var tip = new StackPanel { MaxWidth = 210, Children = { pic, T(game, 13, true, Ink, new Thickness(0)), summary, T(after != null ? "Played " + howLong : "Playing for " + howLong + " so far", 12, false, Ink, new Thickness(0, 2, 0, 0)), T("Started " + when.ToString("h:mm tt"), 12, false, Quiet, new Thickness(0)) } };
                    if (a.ContainsKey("with")) tip.Children.Add(T("With " + Convert.ToString(a["with"]), 12, false, Quiet, new Thickness(0)));
                    string pl = a.ContainsKey("pl") ? Convert.ToString(a["pl"]) : "";
                    if (pl != "" && pl != "0") tip.Children.Add(T("Click to open the game page", 12, false, C("#8fb0ff"), new Thickness(0, 2, 0, 0)));
                    var tt = new ToolTip { Content = tip, Background = C("#2b2e35"), BorderBrush = Line, Padding = new Thickness(10, 8, 10, 8) };
                    string uni = a.ContainsKey("k") ? Convert.ToString(a["k"]) : ""; bool asked = false;
                    tt.Opened += (x, y) => { if (asked || uni == "") return; asked = true; new Thread(() => { var g = Helper.GameInfo(uni); if (g == null) return; Dispatcher.Invoke(() => { if (g[0] != "") { summary.Text = g[0]; summary.Visibility = Visibility.Visible; } if (g[1] != "") try { pic.Source = new BitmapImage(new Uri(g[1])); pic.Visibility = Visibility.Visible; } catch { } }); }) { IsBackground = true }.Start(); };
                    var link = new System.Windows.Documents.Hyperlink(new System.Windows.Documents.Run(game)) { Foreground = Ink, TextDecorations = null, Cursor = Cursors.Hand, ToolTip = tt };
                    ToolTipService.SetInitialShowDelay(link, 150);
                    link.TextDecorations = new TextDecorationCollection { new TextDecoration { Location = TextDecorationLocation.Underline, Pen = new Pen(C("#6b6f7a"), 1) { DashStyle = DashStyles.Dot }, PenOffset = 2 } };
                    if (pl != "" && pl != "0") link.Click += (x, y) => { try { System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo("https://www.roblox.com/games/" + pl) { UseShellExecute = true }); } catch { } };
                    line.Inlines.Add(" " + what.Substring(0, what.Length - game.Length)); line.Inlines.Add(link);
                }
                else line.Inlines.Add(" " + what);
                if (bell) line.Inlines.Add(new System.Windows.Documents.Run("  🔔") { FontSize = 11 });
                rows.Children.Add(line);
            }
        };
        fill();
        var whoPick = new StackPanel { Orientation = Orientation.Horizontal }; var whoSegs = new List<ToggleButton>();
        foreach (var o in new[] { new object[] { false, "🔔 Bell" }, new object[] { true, "Everyone" } })
        {
            var b = new ToggleButton { Content = o[1], Tag = o[0], IsChecked = Helper.Pref("activityEveryone", false) == (bool)o[0], Template = SegLook(whoSegs.Count == 0, (bool)o[0]), Cursor = Cursors.Hand, Foreground = Ink, FontSize = 12, FontWeight = FontWeights.SemiBold };
            b.Click += (x, e) => { Helper.SetPref("activityEveryone", (bool)b.Tag); foreach (var y in whoSegs) y.IsChecked = y == b; fill(); };
            whoSegs.Add(b); whoPick.Children.Add(b);
        }
        var head = new DockPanel { Margin = new Thickness(0, 0, 0, 8) }; DockPanel.SetDock(pick, Dock.Right); head.Children.Add(pick); head.Children.Add(whoPick);
        // "Games only": just people joining games (no online / offline / left)
        var gamesBox = new CheckBox { IsChecked = Helper.Pref("activityGamesOnly", false), Content = T("Games only", 12, false, Quiet, new Thickness(4, 0, 0, 0)), HorizontalAlignment = HorizontalAlignment.Right, Margin = new Thickness(0, -2, 2, 6), Cursor = Cursors.Hand };
        gamesBox.Click += (x, e) => { Helper.SetPref("activityGamesOnly", gamesBox.IsChecked == true); fill(); };
        var scroll = new ScrollViewer { Content = rows, VerticalScrollBarVisibility = ScrollBarVisibility.Auto, Height = 496 };
        return new StackPanel { Margin = new Thickness(0, 4, 18, 20), Width = 300, Children = { head, gamesBox, Box(scroll, new Thickness(0)) } };
    }
    string shotAccount; // pictures only: shows the "helper is on" screen with a made-up name
    public void HelperScreen()
    {
        string who = shotAccount ?? Helper.Account;
        if (shotAccount == null && Helper.HasLogin && !Tray.Enabled) try { Tray.TurnOn(); } catch { } // logged in but the Brave link is missing: put it back (never a fake "logged out")
        if (shotAccount != null || Helper.HasLogin)
        {
            tall = true;
            var list = new StackPanel();
            Action<string, string, UIElement> row = (title, sub, right) =>
            {
                var d = new DockPanel { Margin = new Thickness(0, list.Children.Count == 0 ? 0 : 0, 0, 0) };
                if (list.Children.Count > 0) list.Children.Add(new Border { Height = 1, Background = C("#33363f"), Margin = new Thickness(0, 9, 0, 9) });
                DockPanel.SetDock(right, Dock.Right); d.Children.Add(right);
                d.Children.Add(new StackPanel { VerticalAlignment = VerticalAlignment.Center, Margin = new Thickness(0, 0, 12, 0), Children = { T(title, 14, true, Ink, new Thickness(0)), T(sub, 12.5, false, Quiet, new Thickness(0, 1, 0, 0)) } });
                list.Children.Add(d);
            };
            Func<bool, Action<bool>, ToggleButton> sw = (now, go) => { var t = new ToggleButton { IsChecked = now, Template = SwitchLook(), Cursor = Cursors.Hand, VerticalAlignment = VerticalAlignment.Center }; t.Click += (o, e) => { try { go(t.IsChecked == true); } catch { } }; return t; };
            // Check speed: three choices side by side
            var seg = new StackPanel { Orientation = Orientation.Horizontal, VerticalAlignment = VerticalAlignment.Center };
            var segs = new List<ToggleButton>();
            foreach (var pick in new[] { new[] { "fast", "Fastest · ~2 s" }, new[] { "normal", "Normal · ~5 s" }, new[] { "saver", "Saver · ~30 s" } })
            {
                var b = new ToggleButton { Content = pick[1], Tag = pick[0], IsChecked = Helper.Speed == pick[0], Template = SegLook(segs.Count == 0, pick[0] == "saver"), Cursor = Cursors.Hand, Foreground = Ink, FontSize = 12.5, FontWeight = FontWeights.SemiBold };
                b.Click += (o, e) => { Helper.SetPref("speed", (string)b.Tag); foreach (var x in segs) x.IsChecked = x == b; };
                segs.Add(b); seg.Children.Add(b);
            }
            TextBlock speedTip; var speedInfo = InfoDot(new[] { "How often the helper checks the people you picked for notifications (everyone else: about every 2 minutes).", "The timing is never on a perfect clock: each check waits at least 65% of the speed you pick, then a random moment up to 135% (so ~2 s = 1.3 to 2.7 s).", "Fastest is as quick as Roblox safely allows. Truly instant would need Roblox's private live connection, which Roblarx never uses: it only looks things up.", "Saver checks less often and uses even less of your PC and internet." }, out speedTip);
            var speedTitle = new StackPanel { Orientation = Orientation.Horizontal, Children = { T("Check speed", 14, true, Ink, new Thickness(0)), speedInfo } };
            var speedRow = new DockPanel(); DockPanel.SetDock(seg, Dock.Right); speedRow.Children.Add(seg);
            speedRow.Children.Add(new StackPanel { VerticalAlignment = VerticalAlignment.Center, Margin = new Thickness(0, 0, 12, 0), Children = { speedTitle, T("How often it checks the people you picked", 12.5, false, Quiet, new Thickness(0, 1, 0, 0)) } });
            list.Children.Add(speedRow);
            row("Windows notifications", "When people you picked join a game or get on", sw(Helper.Pref("notify", true), v => Helper.SetPref("notify", v)));
            row("Remember my login", "Off = forgotten when you close the helper or restart your PC", sw(Helper.Pref("rememberLogin", true), v => { Helper.SetPref("rememberLogin", v); Helper.SetPref("loginBoot", Helper.BootStamp); }));
            row("Start with Windows", "Keeps working after you restart your PC", sw(shotAccount != null || Tray.StartsWithWindows, v => Tray.StartsWithWindows = v));
            row("System tray icon", "Off = it keeps running, just without the icon", sw(Helper.Pref("tray", true), v => Helper.SetPref("tray", v)));
            row("Start with the helper menu open", "Off = the app opens on the main menu", sw(Helper.Pref("openHelper", true), v => Helper.SetPref("openHelper", v)));
            tallest = true;
            var testSaid = T("", 12.5, false, Quiet, new Thickness(0, 6, 0, 0), TextAlignment.Center);
            var leftSide = new StackPanel { VerticalAlignment = VerticalAlignment.Top, Margin = new Thickness(24, 4, 12, 20), Width = 470, Children = {
                T("The helper is on", 22, true, Ink, new Thickness(0, 0, 0, 4), TextAlignment.Center),
                T(who == "" ? "Signed in" : "Signed in as " + who, 15, true, C("#8fb0ff"), new Thickness(0, 0, 0, 10), TextAlignment.Center),
                new StackPanel { Orientation = Orientation.Horizontal, HorizontalAlignment = HorizontalAlignment.Center, Margin = new Thickness(0, 0, 0, 16), Children = { Btn("Change login", false, () => { Helper.ForgetLogin(); HelperScreen(); }), new Border { Width = 8 }, Btn("Log Out", false, ConfirmLogOut), new Border { Width = 8 }, Btn("Close Helper Menu", false, ConfirmClose) } },
                new StackPanel { HorizontalAlignment = HorizontalAlignment.Center, Margin = new Thickness(0, -6, 0, 14), Children = { Btn("Send test notification", false, () => SendTest(testSaid)), testSaid } },
                T("Helper settings", 13, true, Quiet, new Thickness(2, 0, 0, 6)),
                Box(list, new Thickness(0)) } };
            Show(new DockPanel { Children = { leftSide, ActivityPanel() } });
            DockPanel.SetDock(leftSide, Dock.Left);
            backSlot.Child = Btn("← Main menu", false, Manage);
            return;
        }
        tall = true;
        var warn = new Border { Background = C("#3a2a12"), BorderBrush = C("#8a6420"), BorderThickness = new Thickness(1), CornerRadius = new CornerRadius(10), Padding = new Thickness(12, 9, 12, 10), Margin = new Thickness(0, 0, 0, 10),
            Child = new StackPanel { Children = { T("Read this first", 13.5, true, C("#ffd27a"), new Thickness(0, 0, 0, 3)),
                T("The helper needs your Roblox login to check while the browser is closed. Your login is the key to your account, so being skeptical is smart. Here it's 100% encrypted on this PC with Windows' own encryption, never saved as plain text, only opens for your Windows account, and is only ever sent to Roblox. Roblarx is open source: anyone can read what the helper does on its GitHub page. The honest part: no program can protect your login if your PC already has a virus. Roblox may sign it out now and then; you'd paste it again. Turn the helper off any time and it forgets the login.", 12.5, false, C("#f3e3c3"), new Thickness(0)) } } };
        var box = new PasswordBox { Height = 34, Padding = new Thickness(8, 6, 8, 6), Background = C("#121215"), Foreground = Ink, BorderBrush = Line, CaretBrush = Ink, FontSize = 13 };
        var ok = new CheckBox { Content = T("I understand. Turn the helper on.", 13, false, Ink, new Thickness(4, 0, 0, 0)), Foreground = Ink, Margin = new Thickness(0, 8, 0, 0) };
        var said = T("", 12.5, false, C("#ff8a80"), new Thickness(0, 6, 0, 0));
        Show(new StackPanel { Margin = new Thickness(26, 0, 26, 0), Children = {
            T("Helper (optional)", 20, true, Ink, new Thickness(0, 0, 0, 2)), T("Stats and notifications while the browser is closed, using far less memory than keeping the browser open.", 13, false, Quiet, new Thickness(0, 0, 0, 10)),
            warn,
            T("Your Roblox login: in the browser on roblox.com press F12 > Application > Cookies > www.roblox.com > .ROBLOSECURITY, and copy its value.", 12.5, false, Quiet, new Thickness(0, 0, 0, 5)),
            box, ok, said,
            new StackPanel { Orientation = Orientation.Horizontal, HorizontalAlignment = HorizontalAlignment.Right, Margin = new Thickness(0, 10, 0, 0), Children = { Btn("Back", false, Manage), new Border { Width = 8 }, Btn("Turn on", true, () => {
                if (ok.IsChecked != true) { said.Text = "Tick the box first."; return; }
                said.Foreground = Quiet; said.Text = "Checking with Roblox...";
                string pasted = box.Password; box.Clear();
                new Thread(() => { string why = Helper.SetLogin(pasted); pasted = null; Dispatcher.Invoke(() => { if (why != null) { said.Foreground = C("#ff8a80"); said.Text = why; } else { Tray.TurnOn(); HelperScreen(); } }); }) { IsBackground = true }.Start();
            }) } } } });
    }

    void Remove()
    {
        Show(new StackPanel { VerticalAlignment = VerticalAlignment.Center, Margin = new Thickness(60, 0, 60, 34), Children = {
            T("Uninstall Roblarx?", 22, true, Ink, new Thickness(0, 0, 0, 6), TextAlignment.Center), T("This turns off updates and removes its files from this PC.", 14, false, Quiet, new Thickness(0, 0, 0, 20), TextAlignment.Center),
            new StackPanel { Orientation = Orientation.Horizontal, HorizontalAlignment = HorizontalAlignment.Center, Children = { Btn("Uninstall", true, () => { try { Core.Uninstall(); } catch { } Gone(); }), new Border { Width = 8 }, Btn("Keep it", false, Manage) } } } });
    }
    void Gone()
    {
        Show(new StackPanel { VerticalAlignment = VerticalAlignment.Center, Margin = new Thickness(60, 0, 60, 34), Children = {
            T("Roblarx is gone", 22, true, Ink, new Thickness(0, 0, 0, 6), TextAlignment.Center), T("Last step: remove it on your browser's extensions page too. The empty Roblarx folder can be deleted.", 14, false, Quiet, new Thickness(0, 0, 0, 20), TextAlignment.Center), Center(Btn("Close", true, Close)) } });
    }

    // ---------- Pictures of every screen (for previews) ----------
    public void Shots(string dir)
    {
        ShowInTaskbar = false; WindowStartupLocation = WindowStartupLocation.Manual; Left = -5000; Top = -5000; ShowActivated = false; Show();
        Action<string, int> snap = (name, ms) => { var f = new System.Windows.Threading.DispatcherFrame(); var t = new System.Windows.Threading.DispatcherTimer { Interval = TimeSpan.FromMilliseconds(ms) }; t.Tick += (o, e) => { t.Stop(); f.Continue = false; }; t.Start(); System.Windows.Threading.Dispatcher.PushFrame(f);
            var b = new RenderTargetBitmap((int)(Width * 1.5), (int)(Height * 1.5), 144, 144, PixelFormats.Pbgra32); b.Render((Visual)Content); var p = new PngBitmapEncoder(); p.Frames.Add(BitmapFrame.Create(b)); using (var s = File.Create(System.IO.Path.Combine(dir, name + ".png"))) p.Save(s); };
        Welcome(); snap("1-welcome", 900);
        Show(Installing()); Reached(0); snap("2-start", 500); Reached(1); Reached(2); snap("3-halfway", 170); snap("3b-halfway", 700); Reached(3); Reached(4); snap("4-done", 900);
        Add(); snap("5-add", 600); Manage(); snap("6-installed", 900);
        shotFound = new Core.AppRelease { Version = new Version(1, 4, 0) }; Manage(); snap("6b-update-ready", 700); shotFound = null;
        foreach (var pair in new[] { Tuple.Create(shotTip, "6c-update-info"), Tuple.Create(shotExtTip, "6d-extension-info") }) { var tt = pair.Item1; var tip = new Border { Background = C("#2b2e35"), BorderBrush = Line, BorderThickness = new Thickness(1), CornerRadius = new CornerRadius(6), Padding = new Thickness(12, 10, 12, 10) };
          if (tt.Parent is ToolTip) ((ToolTip)tt.Parent).Content = null; tip.Child = tt; tip.Measure(new Size(400, 1000)); tip.Arrange(new Rect(tip.DesiredSize)); tip.UpdateLayout();
          var b = new RenderTargetBitmap((int)(tip.ActualWidth * 1.5), (int)(tip.ActualHeight * 1.5), 144, 144, PixelFormats.Pbgra32); b.Render(tip); var p = new PngBitmapEncoder(); p.Frames.Add(BitmapFrame.Create(b)); using (var s = File.Create(System.IO.Path.Combine(dir, pair.Item2 + ".png"))) p.Save(s); } HelperScreen(); snap("8-helper", 700); shotAccount = "Ari (@ari_plays)"; long nowMs = (long)(DateTime.UtcNow - new DateTime(1970, 1, 1)).TotalMilliseconds;
        shotActivity = new List<Dictionary<string, object>> {
            new Dictionary<string, object> { { "t", nowMs - 120000 }, { "id", "10" }, { "name", "Ari" }, { "what", "is on, playing Tycoon Life" }, { "game", "Tycoon Life" }, { "bell", true } },
            new Dictionary<string, object> { { "t", nowMs - 900000 }, { "id", "11" }, { "name", "Kai" }, { "what", "joined Ari in Obby Tower" }, { "game", "Obby Tower" }, { "pl", "606849621" }, { "with", "Ari" }, { "bell", false } },
            new Dictionary<string, object> { { "t", nowMs - 3000000 }, { "id", "12" }, { "name", "Luna" }, { "what", "went offline" }, { "bell", false } },
            new Dictionary<string, object> { { "t", nowMs - 90000000 }, { "id", "10" }, { "name", "Ari" }, { "what", "left their game" }, { "bell", false } } };
        HelperScreen(); snap("9-helper-on", 700); shotActivity = null; shotAccount = null; ConfirmLogOut(); snap("9b-logout", 500); ConfirmClose(); snap("9c-close", 500); Remove(); snap("7-remove", 500); Close();
    }
}

// Our own stickers: white die-cut edge, black outline, flat fill, one shine line
static class Art
{
    static Pen P(string c, double w) { var b = (Brush)new BrushConverter().ConvertFromString(c); return new Pen(b, w) { LineJoin = PenLineJoin.Round, StartLineCap = PenLineCap.Round, EndLineCap = PenLineCap.Round }; }
    static Brush B(string c) { return (Brush)new BrushConverter().ConvertFromString(c); }
    static GeometryDrawing G(string fill, Pen p, Geometry g) { return new GeometryDrawing(fill == null ? null : B(fill), p, g); }
    static Geometry Path(string d) { return Geometry.Parse(d); }
    static Geometry Dot(double x, double y, double r) { return new EllipseGeometry(new Point(x, y), r, r); }
    static Drawing Square(DrawingGroup g, double turn) { g.Transform = new RotateTransform(turn, 64, 64); return new DrawingGroup { Children = { new GeometryDrawing(Brushes.Transparent, null, new RectangleGeometry(new Rect(0, 0, 128, 128))), g } }; }
    static Drawing Sticker(string fill, string body, Geometry[] more, params Drawing[] detail)
    {
        var all = new GeometryGroup { FillRule = FillRule.Nonzero }; all.Children.Add(Path(body)); foreach (var m in more) all.Children.Add(m);
        var g = new DrawingGroup { Children = { G("#fff", P("#fff", 30), all), G("#0b0d12", P("#0b0d12", 17), all), G(fill, P(fill, 3), all) } };
        foreach (var d in detail) g.Children.Add(d);
        return Square(g, -5);
    }
    static Drawing Shine(string d) { return new DrawingGroup { Opacity = .6, Children = { G(null, P("#fff", 5), Path(d)) } }; }
    static readonly Geometry[] None = new Geometry[0];
    public static readonly Func<Drawing>[] Stickers = {
        () => Sticker("#8a7bff", "M26 40 H54 L63 50 H102 V96 H26 Z", None, G(null, P("#fff", 8), Path("M64 60 V82 M54 74 L64 84 L74 74"))),
        () => Sticker("#2fc46f", "M24 97 a26 24 0 0 1 52 0 Z M84 97 a22 20 0 0 1 22 0 Z", new[] { Dot(50, 47, 17), Dot(88, 54, 12) }, G(null, P("#0b0d12", 6), Path("M79 97 V92 a28 26 0 0 0 -9 -18")), Shine("M40 45 a11 11 0 0 1 9 -9")),
        () => Sticker("#ff9a2e", "M26 62 L64 30 L102 62 V98 H26 Z", None, G("#0b0d12", null, Path("M54 98 V76 H74 V98 Z")), Shine("M37 64 L60 45")),
        () => Sticker("#ff5f93", "M62 27 C40 27 25 44 25 64 S42 101 61 101 C70 101 71 93 68 87 S69 75 77 75 H88 C98 75 103 69 103 60 C103 41 86 27 62 27 Z", None, G("#fff", null, Dot(45, 62, 7)), G("#fff", null, Dot(56, 45, 7)), G("#fff", null, Dot(77, 48, 7))),
    };
    public static Drawing R(bool tile) // the Roblarx icon
    {
        const string r = "M42 98 V34 H64 a17 17 0 0 1 0 34 H42 M60 68 L88 98";
        var g = new DrawingGroup { Children = { G(null, P("#fff", 34), Path(r)), G(null, P("#0b0d12", 26), Path(r)), G(null, P("#2f6bff", 16), Path(r)), new DrawingGroup { Opacity = .55, Children = { G(null, P("#fff", 4), Path("M42 84 V40 H62")) } } } };
        var d = (DrawingGroup)Square(g, -6);
        if (tile) d.Children.Insert(1, G("#3a3d44", null, new RectangleGeometry(new Rect(4, 4, 120, 120), 30, 30)));
        return d;
    }
}
