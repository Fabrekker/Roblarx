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
        string mode = "", shots = null, at = null;
        for (int i = 0; i < args.Length; i++)
        {
            string next = i + 1 < args.Length ? args[i + 1] : "";
            if (args[i] == "--folder") { Core.Folder = next; i++; }
            else if (args[i] == "--task") { Core.Task = next; i++; }
            else if (args[i] == "--site") { Core.Site = next; i++; }
            else if (args[i] == "--zip") { Core.Zip = next; i++; }
            else if (args[i] == "--at") { at = next; i++; }
            else if (args[i] == "--shots") { shots = next; i++; }
            else if (args[i].StartsWith("--")) mode = args[i]; // other words (like people's IDs for --helper-check) are not commands
        }
        if (args.Length > 0 && args[0].StartsWith("chrome-extension://")) { Helper.Bridge(); return 0; } // the browser talking to the helper, or its "Update" button
        try
        {
            if (mode == "--update") { Tray.LinkUpdates(); Core.Update(null); return 0; }
            if (mode == "--install") { Core.Install(null); Console.WriteLine("installed " + Core.Installed()); return 0; }
            if (mode == "--switch") { Core.AutoUpdates = !Core.AutoUpdates; Console.WriteLine(Core.AutoUpdates ? "ON" : "OFF"); return 0; }
            if (mode == "--helper-take") { Helper.Take(); return 0; } // for the automatic checks: take over what Roblarx last said, without looking anyone up
            if (mode == "--clock-rule") { foreach (var l in File.ReadAllLines(args[args.Length - 1])) { var p = l.Split(','); Console.Write(Helper.TakeTheirs(long.Parse(p[0]), p[1] == "1", long.Parse(p[2]), long.Parse(p[3]), p[4] == "1", long.Parse(p[5])) ? "1" : "0"); } return 0; } // for the automatic checks: the same answer as Roblarx's rule
            if (mode == "--afk-now") { foreach (var a in Helper.AfkNow(true)) Console.WriteLine(a[0] + "|" + a[1] + "|" + a[2] + "|" + a[3] + "|" + a[4]); return 0; } // for the automatic checks
            if (mode == "--test-text") { Console.WriteLine(string.Join("|", Helper.TestLookup())); return 0; } // for the automatic checks: what the test says, without showing it
            if (mode == "--prune") { Helper.Prune(); return 0; } // for the automatic checks
            if (mode == "--write-logs") { Console.WriteLine(Helper.WriteLogs()); return 0; } // for the automatic checks
            if (mode == "--uninstall") { Tray.TurnOff(); Core.Uninstall(); return 0; }
            if (mode == "--helper" || mode == "--helper-takeover") return Tray.RunTray(mode == "--helper-takeover"); // takeover = after an update: replaces the one that's running
            if (mode == "--helper-cycle") { foreach (var n in Helper.Cycle(args.Skip(1).Where(a => System.Text.RegularExpressions.Regex.IsMatch(a, @"^\d+$")))) Console.WriteLine("NEWS: " + n); return 0; } // one round, for the automatic checks
            if (mode == "--status") { Console.WriteLine("folder=" + Core.Folder + "\nme=" + System.Reflection.Assembly.GetExecutingAssembly().Location + "\nhelperOn=" + Tray.Enabled + "\nhasLogin=" + Helper.HasLogin + "\naccount=" + Helper.Account + "\nrunning=" + Tray.Running + "\nsetUp=" + Core.IsSetUp()); return 0; } // what the app sees (for fixing problems)
            if (mode == "--helper-login") { var why = Helper.SetLogin(Console.In.ReadLine()); Console.WriteLine(why ?? "saved: " + Helper.Account); return why == null ? 0 : 1; } // reads the login from input, never from the command line
            if (mode == "--helper-check") { var c = Helper.Check(args.Skip(1).Where(a => System.Text.RegularExpressions.Regex.IsMatch(a, @"^\d+$"))); Console.WriteLine(c == null ? "failed" : c.Count + " changes"); return 0; }
        }
        catch (Exception e) { Core.Note("Couldn't update: " + e.Message); Console.WriteLine(e.Message); return 1; }
        // Only one Roblarx at a time: opening it takes the place of every older one (Tray.cs)
        bool opened = shots == null && at == null && (mode == "" || mode == "--helper-setup" || mode == "--main-menu");
        if (opened && Tray.ShowIfInstalling()) return 0;
        if (opened) Tray.LinkUpdates();
        Win.shotsMode = shots;
        var win = new Win();
        if (shots != null) { win.Shots(shots); return 0; }
        if (mode == "--lag-test") { win.LagTest(); return 0; }
        if (mode == "--helper-setup") win.Loaded += (o, e) => win.HelperScreen();
        if (mode == "--main-menu") win.Loaded += (o, e) => win.Manage();
        double x, y; var spot = (at ?? "").Split(','); // --at: an update, the new window opens exactly where the old one is, then that one closes
        if (spot.Length == 2 && double.TryParse(spot[0], out x) && double.TryParse(spot[1], out y)) { win.WindowStartupLocation = WindowStartupLocation.Manual; win.Left = x; win.Top = y; win.ShowActivated = false; }
        if (opened)
        {
            win.SourceInitialized += (o, e) => Tray.TakeTheirSpot(new System.Windows.Interop.WindowInteropHelper(win).Handle);
            win.ContentRendered += (o, e) => new Thread(() => { Tray.CloseOlder(); if (mode == "") Tray.FreshHelper(); }) { IsBackground = true }.Start(); // from the tray icon: the helper that opened it is the current one
        }
        if (at != null) win.ContentRendered += (o, e) => new Thread(() => { Tray.CloseOldWindows(); Tray.CloseOlder(); }) { IsBackground = true }.Start();
        if (mode == "--idle-test") { win.ShowInTaskbar = false; win.WindowStartupLocation = WindowStartupLocation.Manual; win.Left = -5000; win.Top = -5000; win.ShowActivated = false; var quit = new System.Windows.Threading.DispatcherTimer { Interval = TimeSpan.FromSeconds(45) }; quit.Tick += (o, e) => win.Close(); quit.Start(); } // memory check: the window sits open off-screen for 45 s
        new Application().Run(win);
        return 0;
    }
}

// Emojis in color. Windows' own emoji font has the colors, but this kind of window only draws plain outlines, so each emoji is
// put together here from the font's colored layers (made once, then remembered).
static class Emoji
{
    static GlyphTypeface font; static byte[] bases, layers, colors; static bool tried;
    static readonly Dictionary<int, ImageSource> made = new Dictionary<int, ImageSource>();
    static int U16(byte[] b, int at) { return b[at] << 8 | b[at + 1]; }
    static void Load()
    {
        tried = true;
        try
        {
            string path = System.IO.Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Fonts), "seguiemj.ttf");
            using (var f = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.Read))
            {
                Func<long, int, byte[]> take = (at, n) => { var b = new byte[n]; f.Position = at; int got = 0, r; while (got < n && (r = f.Read(b, got, n - got)) > 0) got += r; return b; };
                Func<byte[], int, long> u32 = (b, at) => (long)U16(b, at) << 16 | (uint)U16(b, at + 2);
                var head = take(0, 12); int tables = U16(head, 4); var dir = take(12, tables * 16); long colr = 0, cpal = 0;
                for (int i = 0; i < tables; i++) { string tag = System.Text.Encoding.ASCII.GetString(dir, i * 16, 4); if (tag == "COLR") colr = u32(dir, i * 16 + 8); if (tag == "CPAL") cpal = u32(dir, i * 16 + 8); }
                if (colr == 0 || cpal == 0) return;
                var c = take(colr, 14); var p = take(cpal, 14);
                var bs = take(colr + u32(c, 4), U16(c, 2) * 6); layers = take(colr + u32(c, 8), U16(c, 12) * 4);
                colors = take(cpal + u32(p, 8) + U16(p, 12) * 4, U16(p, 2) * 4);
                font = new GlyphTypeface(new Uri(path)); bases = bs;
            }
        }
        catch { bases = null; }
    }
    static ImageSource Picture(int code)
    {
        if (!tried) Load();
        if (bases == null) return null;
        ImageSource hit; if (made.TryGetValue(code, out hit)) return hit;
        ImageSource result = null; ushort glyph;
        try
        {
            if (font.CharacterToGlyphMap.TryGetValue(code, out glyph))
            {
                int lo = 0, hi = bases.Length / 6 - 1;
                while (lo <= hi)
                {
                    int mid = (lo + hi) / 2, g = U16(bases, mid * 6); if (g < glyph) { lo = mid + 1; continue; } if (g > glyph) { hi = mid - 1; continue; }
                    int first = U16(bases, mid * 6 + 2), count = U16(bases, mid * 6 + 4); var all = new DrawingGroup();
                    for (int i = first; i < first + count; i++)
                    {
                        int color = U16(layers, i * 4 + 2); var ink = color == 0xFFFF ? Colors.White : Color.FromArgb(colors[color * 4 + 3], colors[color * 4 + 2], colors[color * 4 + 1], colors[color * 4]);
                        all.Children.Add(new GeometryDrawing(new SolidColorBrush(ink), null, font.GetGlyphOutline((ushort)U16(layers, i * 4), 32, 32)));
                    }
                    result = new DrawingImage(all); result.Freeze(); break;
                }
            }
        }
        catch { result = null; }
        made[code] = result; return result;
    }
    static int At(string s, int i) { return char.IsHighSurrogate(s[i]) && i + 1 < s.Length && char.IsLowSurrogate(s[i + 1]) ? char.ConvertToUtf32(s[i], s[i + 1]) : s[i]; }
    static bool Extra(int c) { return c == 0xFE0F || c == 0x20E3 || (c >= 0x1F3FB && c <= 0x1F3FF); } // "show it in color", skin tones
    public static bool Any(string s) { for (int i = 0; s != null && i < s.Length; i++) if (s[i] >= 0x2190) return true; return false; }
    // The words of a line, with every emoji as a small color picture
    public static IEnumerable<System.Windows.Documents.Inline> Line(string s, double size)
    {
        if (!Any(s)) { yield return new System.Windows.Documents.Run(s ?? ""); yield break; }
        var plain = new System.Text.StringBuilder();
        for (int i = 0; i < s.Length; )
        {
            int c = At(s, i), n = c > 0xFFFF ? 2 : 1; var pic = c >= 0x2190 && !Extra(c) && !(c >= 0x1F1E6 && c <= 0x1F1FF) ? Picture(c) : null;
            if (pic == null) { if (c != 0xFE0F) plain.Append(s, i, n); i += n; continue; }
            if (plain.Length > 0) { yield return new System.Windows.Documents.Run(plain.ToString()); plain.Clear(); }
            i += n;
            while (i < s.Length) { int x = At(s, i); if (Extra(x)) i += x > 0xFFFF ? 2 : 1; else if (x == 0x200D && i + 1 < s.Length) { i++; i += At(s, i) > 0xFFFF ? 2 : 1; } else break; } // joined ones (families, jobs): the first one stands for all
            yield return new System.Windows.Documents.InlineUIContainer(new Image { Source = pic, Width = Math.Round(size * 1.2), Height = Math.Round(size * 1.2), Stretch = Stretch.Uniform, Margin = new Thickness(1, 0, 1, -size * .18), SnapsToDevicePixels = true }) { BaselineAlignment = BaselineAlignment.Baseline };
        }
        if (plain.Length > 0) yield return new System.Windows.Documents.Run(plain.ToString());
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
        var shade = new Image { Stretch = Stretch.Fill, IsHitTestVisible = false };
        var frame = new Border { LayoutTransform = zoom, Margin = new Thickness(14), CornerRadius = new CornerRadius(20), Background = Edge, Padding = new Thickness(7),
            Child = new Border { CornerRadius = new CornerRadius(14), Background = Page, BorderBrush = Line, BorderThickness = new Thickness(1), Child = front = new Grid { Children = { inside } } } };
        PreviewKeyDown += (o, e) => { if (e.Key == Key.Escape && notesPop != null) { CloseNotes(); e.Handled = true; } };
        var whole = new Grid { Children = { shade, frame } }; Content = whole;
        // (drawing that soft shadow again for every small change is what made the window lag)
        whole.SizeChanged += (o, e) =>
        {
            double w = whole.ActualWidth, h = whole.ActualHeight; if (w < 60 || h < 60) return;
            var like = new Border { Width = w - 28, Height = h - 28, Margin = new Thickness(14), CornerRadius = new CornerRadius(20 * Size), Background = Edge, Effect = new DropShadowEffect { BlurRadius = 22 * Size, ShadowDepth = 3 * Size, Opacity = .5 } };
            like.Measure(new Size(w, h)); like.Arrange(new Rect(0, 0, w, h));
            var pic = new RenderTargetBitmap((int)Math.Ceiling(w), (int)Math.Ceiling(h), 96, 96, PixelFormats.Pbgra32); pic.Render(like); pic.Freeze(); shade.Source = pic;
        };
        var trim = new System.Windows.Threading.DispatcherTimer { Interval = TimeSpan.FromSeconds(3) }; trim.Tick += (o, e) => { if (!IsActive) Helper.Trim(); trim.Interval = TimeSpan.FromSeconds(20); }; trim.Start(); // light on memory while open, but never while you're using it (that made it hitch)
        PreviewMouseMove += (o, e) => touched = DateTime.Now; PreviewKeyDown += (o, e) => touched = DateTime.Now;
        var newer = new System.Windows.Threading.DispatcherTimer { Interval = TimeSpan.FromSeconds(3) }; newer.Tick += (o, e) => SwitchOver(); newer.Start();
        bool here = false; try { here = Core.IsSetUp(); } catch { }
        // "Start with the helper menu open" (on by default): straight to the helper menu when the helper is on
        if (here && shotsMode == null) Tray.StartIfStopped(); // closed earlier with "Close Helper Menu": opening Roblarx starts it again
        if (here && Helper.HasLogin && Helper.Pref("openHelper", true)) HelperScreen(); else if (here) Manage(); else Welcome();
    }

    // ---------- Pieces ----------
    static TextBlock T(string text, double size, bool bold, Brush color, Thickness margin, TextAlignment align = TextAlignment.Left) { var t = Words(text, size, bold, color, margin, align); if (Emoji.Any(text)) { t.Text = ""; t.Inlines.AddRange(Emoji.Line(text, size)); } return t; }
    static TextBlock Words(string text, double size, bool bold, Brush color, Thickness margin, TextAlignment align) { return new TextBlock { Text = text, FontSize = size, FontWeight = bold ? FontWeights.SemiBold : FontWeights.Normal, Foreground = color, Margin = margin, TextWrapping = TextWrapping.Wrap, TextAlignment = align, VerticalAlignment = VerticalAlignment.Center }; }
    static System.Windows.Documents.Span Span(string text, double size, bool bold) { var s = new System.Windows.Documents.Span(); s.Inlines.AddRange(Emoji.Line(text, size)); if (bold) s.FontWeight = FontWeights.SemiBold; return s; }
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
    // Our own scroll bar: slim and rounded, lighter when you point at it, no arrows
    static Style slim;
    static ScrollViewer Slim(ScrollViewer v)
    {
        if (slim == null) slim = (Style)System.Windows.Markup.XamlReader.Parse(@"<Style xmlns='http://schemas.microsoft.com/winfx/2006/xaml/presentation' xmlns:x='http://schemas.microsoft.com/winfx/2006/xaml' TargetType='ScrollBar'>
            <Setter Property='Width' Value='8'/><Setter Property='MinWidth' Value='8'/><Setter Property='Margin' Value='6,0,0,0'/>
            <Setter Property='Template'><Setter.Value><ControlTemplate TargetType='ScrollBar'><Border CornerRadius='4' Background='#1c1e23'>
                <Track x:Name='PART_Track' IsDirectionReversed='True'>
                    <Track.DecreaseRepeatButton><RepeatButton Command='ScrollBar.PageUpCommand' Focusable='False'><RepeatButton.Template><ControlTemplate TargetType='RepeatButton'><Border Background='Transparent'/></ControlTemplate></RepeatButton.Template></RepeatButton></Track.DecreaseRepeatButton>
                    <Track.IncreaseRepeatButton><RepeatButton Command='ScrollBar.PageDownCommand' Focusable='False'><RepeatButton.Template><ControlTemplate TargetType='RepeatButton'><Border Background='Transparent'/></ControlTemplate></RepeatButton.Template></RepeatButton></Track.IncreaseRepeatButton>
                    <Track.Thumb><Thumb MinHeight='28'><Thumb.Template><ControlTemplate TargetType='Thumb'><Border x:Name='t' CornerRadius='4' Background='#4b4f5a'/>
                        <ControlTemplate.Triggers><Trigger Property='IsMouseOver' Value='True'><Setter TargetName='t' Property='Background' Value='#6b6f7a'/></Trigger><Trigger Property='IsDragging' Value='True'><Setter TargetName='t' Property='Background' Value='#335fff'/></Trigger></ControlTemplate.Triggers></ControlTemplate></Thumb.Template></Thumb></Track.Thumb>
                </Track></Border></ControlTemplate></Setter.Value></Setter></Style>");
        v.Resources[typeof(ScrollBar)] = slim; return v;
    }
    static Border Box(UIElement child, Thickness margin) { return new Border { Background = Card, BorderBrush = Line, BorderThickness = new Thickness(1), CornerRadius = new CornerRadius(12), Padding = new Thickness(14, 11, 14, 11), Margin = margin, Child = child }; }
    bool tall; // the helper's screen has more to say
    public static string shotsMode; // set while taking pictures (never starts the helper then)
    // Patch notes: a pop-up over the menu. ✕, Esc or a click next to it closes it. The list is the extension's own (core/patch-notes.json)
    Grid front; Border notesPop;
    void CloseNotes() { if (notesPop != null) front.Children.Remove(notesPop); notesPop = null; }
    public static List<Dictionary<string, object>> Notes()
    {
        using (var s = typeof(Win).Assembly.GetManifestResourceStream("patch-notes.json")) using (var r = new StreamReader(s)) return new System.Web.Script.Serialization.JavaScriptSerializer().Deserialize<List<Dictionary<string, object>>>(r.ReadToEnd()).Take(4).ToList(); // the last 4
    }
    void PatchNotes()
    {
        CloseNotes(); var list = new StackPanel { Margin = new Thickness(0, 0, 8, 4) }; bool first = true;
        foreach (var n in Notes())
        {
            string app = Convert.ToString(n["app"]), day = DateTime.ParseExact(Convert.ToString(n["date"]), "yyyy-MM-dd", null).ToString("MMM d", System.Globalization.CultureInfo.GetCultureInfo("en-US"));
            var head = new DockPanel { Margin = new Thickness(0, first ? 0 : 16, 0, 4) }; first = false; var when = T((app != "" ? "Launcher " + app + " · " : "") + day, 12, false, Quiet, new Thickness(0)); DockPanel.SetDock(when, Dock.Right); head.Children.Add(when); head.Children.Add(T(Convert.ToString(n["v"]), 14.5, true, Ink, new Thickness(0))); list.Children.Add(head);
            foreach (var key in new[] { "added", "fixed" }) foreach (var t in ((System.Collections.IEnumerable)n[key]).Cast<object>())
            {
                var line = new DockPanel { Margin = new Thickness(0, 2, 0, 2) }; var dot = new Ellipse { Width = 5, Height = 5, Fill = Blue, VerticalAlignment = VerticalAlignment.Top, Margin = new Thickness(2, 8, 9, 0) }; DockPanel.SetDock(dot, Dock.Left); line.Children.Add(dot);
                var words = T("", 13, false, Ink, new Thickness(0)); if (key == "fixed") words.Inlines.Add(new System.Windows.Documents.Run("Fixed: ") { Foreground = Quiet, FontWeight = FontWeights.SemiBold }); words.Inlines.Add(new System.Windows.Documents.Run(Convert.ToString(t))); line.Children.Add(words); list.Children.Add(line);
            }
        }
        var close = Cross(); close.Click += (o, e) => CloseNotes(); DockPanel.SetDock(close, Dock.Right);
        var top = new DockPanel { Margin = new Thickness(0, 0, -6, 8), Children = { close, T("Patch notes", 18, true, Ink, new Thickness(0)) } }; DockPanel.SetDock(top, Dock.Top);
        var all = new DockPanel { Children = { top, Slim(new ScrollViewer { Content = list, VerticalScrollBarVisibility = ScrollBarVisibility.Visible }) } };
        var card = new Border { Width = 440, MaxHeight = 560, Margin = new Thickness(20), VerticalAlignment = VerticalAlignment.Center, HorizontalAlignment = HorizontalAlignment.Center, Background = Card, BorderBrush = Line, BorderThickness = new Thickness(1), CornerRadius = new CornerRadius(14), Padding = new Thickness(18, 12, 14, 16), Child = all };
        card.MouseLeftButtonDown += (o, e) => e.Handled = true;
        notesPop = new Border { Background = new SolidColorBrush(Color.FromArgb(150, 8, 9, 12)), CornerRadius = new CornerRadius(13), Child = card }; notesPop.MouseLeftButtonDown += (o, e) => CloseNotes();
        front.Children.Add(notesPop); notesPop.BeginAnimation(OpacityProperty, new DoubleAnimation(0, 1, TimeSpan.FromMilliseconds(140)));
    }
    Border backSlot; // "← Main menu", top left, on the helper menu
    bool tallest; // the helper menu has the most rows
    const double Size = 0.88; // the whole window, scaled down evenly so it isn't big on screen
    void Show(UIElement screen) { CloseNotes(); menu = ""; if (backSlot != null) backSlot.Child = null; pageH = tallest ? 780 : tall ? 600 : 470; pageW = tallest ? 880 : 600; tall = false; tallest = false; body.Children.Clear(); body.Children.Add(screen); Fit(); Dispatcher.BeginInvoke(System.Windows.Threading.DispatcherPriority.DataBind, new Action(Fit)); /* again once the page is complete, still before it's drawn */ screen.BeginAnimation(OpacityProperty, new DoubleAnimation(0, 1, TimeSpan.FromMilliseconds(220))); }
    // Nothing is ever cut off: a page that needs more room makes the window taller (more browsers, longer names, other fonts),
    // and on a small screen the whole window gets a bit smaller, so the buttons at the bottom are always there
    readonly ScaleTransform zoom = new ScaleTransform(Size, Size); double pageH = 470, pageW = 600; double? shotScreen; // shotScreen = the screen's height, pictures only
    void Fit()
    {
        if (body.Children.Count == 0) return; double w = (Math.Round(pageW * Size) - 28) / Size, h = (Math.Round(pageH * Size) - 28) / Size, over = Needs(w) - h; if (over > .5) h += over + 16;
        var area = SystemParameters.WorkArea; double z = Math.Min(Size, ((shotScreen ?? area.Height) - 28) / h); zoom.ScaleX = zoom.ScaleY = z;
        double newH = over > .5 || z < Size ? Math.Ceiling(h * z + 28) : Math.Round(pageH * Size), newW = z < Size ? Math.Ceiling(w * z + 28) : Math.Round(pageW * Size); if (Height != newH) Height = newH; if (Width != newW) Width = newW;
        if (IsLoaded && area.Contains(new Point(Left + 20, Top + 20)) && Top + newH > area.Bottom + 14) Top = Math.Max(area.Top, area.Bottom - newH); // it grew: still on the screen
    }
    // How high the frame has to be for this page: the page itself, the bar above it, "Main menu" and the edges
    double Needs(double frameWidth) { var page = body.Children[0]; page.Measure(new Size(Math.Max(100, frameWidth - 16), double.PositiveInfinity)); backSlot.Measure(new Size(frameWidth, double.PositiveInfinity)); double need = page.DesiredSize.Height + backSlot.DesiredSize.Height + 44 + 16; page.InvalidateMeasure(); backSlot.InvalidateMeasure(); return need; }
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
        var found = (shotBrowsers ?? Core.Browsers()).Take(3).ToList(); bool own = found.Count > 2; if (own) browsers.HorizontalAlignment = HorizontalAlignment.Left; // three don't fit next to the text: they get their own row under it
        foreach (var b in found) { var which = b; var x = Btn("Open " + b.Key, false, () => { try { Core.OpenExtensions(which); } catch { } }); x.Margin = own ? new Thickness(0, 9, 8, 0) : new Thickness(6, 0, 0, 0); browsers.Children.Add(x); }
        Button copy = null; copy = Btn("Copy the folder", false, () => { try { Clipboard.SetText(Core.Extension); copy.Content = "Copied!"; } catch { } }); copy.Margin = new Thickness(10, 0, 0, 0);
        var done = new Border { Margin = new Thickness(12, 0, 0, 0), VerticalAlignment = VerticalAlignment.Center, Child = Btn("Done", true, Close) }; DockPanel.SetDock(done, Dock.Right); // next to the text, never on top of it
        var last = new DockPanel { Margin = new Thickness(0, 13, 0, 0), Children = { done, new StackPanel { VerticalAlignment = VerticalAlignment.Center, Children = { T("Then open roblox.com. From now on it updates itself.", 13, false, Quiet, new Thickness(0)), HelperLink() } } } };
        Show(new StackPanel { Margin = new Thickness(26, 0, 26, 0), Children = {
            T("One last thing", 22, true, Ink, new Thickness(0)), T("Your browser needs you to add it yourself. Only this once.", 14, false, Quiet, new Thickness(0, 2, 0, 12)),
            Step(1, "Open your extensions page", "Or type chrome://extensions in the address bar", browsers, own),
            Step(2, "Turn on Developer mode", "The switch at the top right. Leave it on.", null),
            Step(3, "Click Load unpacked and pick the folder", "Paste it in the bar at the top, Enter, Select Folder", copy),
            last } });
    }
    // A small, quiet line: only for people looking for it
    UIElement HelperLink()
    {
        var link = new System.Windows.Documents.Hyperlink(new System.Windows.Documents.Run("Set up the helper")) { Foreground = C("#8fb0ff"), TextDecorations = null, Cursor = Cursors.Hand };
        link.Click += (o, e) => HelperScreen();
        var t = new TextBlock { TextWrapping = TextWrapping.Wrap, FontSize = 11.5, Foreground = C("#7d818b"), Margin = new Thickness(0, 3, 0, 0) };
        t.Inlines.Add("Want stats with the browser closed? "); t.Inlines.Add(link); t.Inlines.Add(" (optional)");
        return t;
    }
    List<KeyValuePair<string, string>> shotBrowsers; // pictures only
    static Border Step(int n, string what, string how, UIElement right, bool under = false)
    {
        var d = new DockPanel { LastChildFill = true };
        var dot = new Border { Width = 28, Height = 28, CornerRadius = new CornerRadius(14), Background = Blue, Margin = new Thickness(0, 0, 13, 0), VerticalAlignment = VerticalAlignment.Center, Child = new TextBlock { Text = n.ToString(), FontWeight = FontWeights.Bold, HorizontalAlignment = HorizontalAlignment.Center, VerticalAlignment = VerticalAlignment.Center } };
        DockPanel.SetDock(dot, Dock.Left); d.Children.Add(dot);
        if (right != null && !under) { DockPanel.SetDock(right, Dock.Right); ((FrameworkElement)right).VerticalAlignment = VerticalAlignment.Center; d.Children.Add(right); }
        var text = new StackPanel { VerticalAlignment = VerticalAlignment.Center, Children = { T(what, 14, true, Ink, new Thickness(0)), T(how, 12.5, false, Quiet, new Thickness(0, 1, 0, 0)) } }; if (right != null && under) text.Children.Add(right);
        d.Children.Add(text);
        return Box(d, new Thickness(0, 0, 0, 8));
    }

    // ---------- Already installed ----------
    // The launcher was updated while this window is open: the new one opens in the same spot and takes over, once this one
    // isn't being used (not in front, or no mouse or keyboard for 20 seconds) and only from a plain menu, never mid-question
    string menu = ""; DateTime touched = DateTime.Now; readonly DateTime born = System.Diagnostics.Process.GetCurrentProcess().StartTime; bool switching;
    string AppFile { get { return System.IO.Path.Combine(Core.Folder, Core.AppName); } }
    void SwitchOver()
    {
        if (switching || menu == "" || shotsMode != null || !string.Equals(System.Reflection.Assembly.GetExecutingAssembly().Location, AppFile, StringComparison.OrdinalIgnoreCase)) return;
        try { if (!File.Exists(AppFile) || File.GetLastWriteTime(AppFile) <= born) return; } catch { return; }
        if (WindowState == WindowState.Minimized || Keyboard.FocusedElement is TextBox || (IsActive && DateTime.Now - touched < TimeSpan.FromSeconds(20))) return;
        switching = true; OpenNew();
    }
    void OpenNew() { System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo(AppFile, (menu == "" ? "--main-menu" : menu) + " --at " + Math.Round(Left) + "," + Math.Round(Top)) { UseShellExecute = false }); }
    public void Manage()
    {
        var on = new ToggleButton { IsChecked = Core.AutoUpdates, Template = SwitchLook(), Cursor = Cursors.Hand, VerticalAlignment = VerticalAlignment.Center };
        on.Click += (o, e) => { bool want = on.IsChecked == true; if (launcherTick != null) launcherTick.IsEnabled = want; ThreadPool.QueueUserWorkItem(x => { try { Core.AutoUpdates = want; } catch { } }); };
        launcherWanted = on.IsChecked == true;
        var row = new DockPanel(); DockPanel.SetDock(on, Dock.Right); row.Children.Add(on);
        TextBlock extTip;
        var extInfo = InfoDot(new[] {
            "Updates Roblarx itself: the extension in your browser. New versions arrive within a few minutes, get checked first (only lookups on roblox.com, nothing extra allowed), and your browser switches over by itself.",
            "Your order, colors and settings stay through every update.",
            "Off: Roblarx stays on the version you have until you press Update in its settings. The launcher updates below use the same check, so they pause too." }, out extTip);
        shotExtTip = extTip;
        row.Children.Add(new StackPanel { Margin = new Thickness(0, 0, 14, 0), Children = { new StackPanel { Orientation = Orientation.Horizontal, Children = { T("Automatic extension updates", 14, true, Ink, new Thickness(0)), extInfo } }, T("Keeps Roblarx in your browser up to date by itself", 12.5, false, Quiet, new Thickness(0, 1, 0, 0)) } });
        var foot = new StackPanel { Orientation = Orientation.Horizontal, HorizontalAlignment = HorizontalAlignment.Center, Margin = new Thickness(0, 16, 0, 0) };
        foot.Children.Add(Btn("How to add it to a browser", false, Add)); var hp = Btn(Tray.Enabled ? "Helper: on" : "Helper (optional)", false, HelperScreen); hp.Margin = new Thickness(8, 0, 0, 0); foot.Children.Add(hp); var un = Btn("Uninstall", false, Remove); un.Margin = new Thickness(8, 0, 0, 0); foot.Children.Add(un);
        var r = Img(Art.R(false), 80);
        tall = true;
        Show(new StackPanel { VerticalAlignment = VerticalAlignment.Center, Margin = new Thickness(40, 0, 40, 30), Children = { r, T("Roblarx is installed", 24, true, Ink, new Thickness(0, 10, 0, 0), TextAlignment.Center), T("Version " + Core.Installed(), 14, false, Quiet, new Thickness(0, 2, 0, 18), TextAlignment.Center), Box(row, new Thickness(0)), Box(LauncherPart(), new Thickness(0, 10, 0, 0)),
            T("Keep the launcher to receive updates, whether manually or automatically", 12.5, false, Quiet, new Thickness(0, 14, 0, 0), TextAlignment.Center), foot } });
        Pop(r, .5, 520, -16);
        menu = "--main-menu";
    }
    // ---------- The launcher (this app): automatic updates + check for updates ----------
    Core.AppRelease shotFound; // pictures only
    ToggleButton launcherTick; bool launcherWanted = true; // the launcher's automatic updates ride on the same check: greyed out while that's off
    TextBlock shotTip, shotExtTip; // pictures only: the hover texts, drawn on their own
    UIElement LauncherPart()
    {
        var tick = new ToggleButton { IsChecked = Core.AppAutoUpdates, Template = TickLook(), Cursor = Cursors.Hand, VerticalAlignment = VerticalAlignment.Center, Margin = new Thickness(0, 0, 9, 0) };
        tick.Click += (o, e) => { try { Core.AppAutoUpdates = tick.IsChecked == true; Helper.SetPref("updatesChosen", true); } catch { } };
        launcherTick = tick; tick.IsEnabled = launcherWanted; tick.IsEnabledChanged += (o, e) => tick.Opacity = tick.IsEnabled ? 1 : .45; tick.Opacity = tick.IsEnabled ? 1 : .45;
        TextBlock tipText;
        var info = InfoDot(new[] {
            "Two kinds of updates: Automatic extension updates (above) update Roblarx in your browser. This one updates the launcher: this app, which also runs the helper.",
            "It turns on by itself when you log in on the helper. Not using the helper? Leave it off: Roblarx in your browser still gets its updates.",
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
                        switching = true; menu = "--main-menu"; OpenNew(); }); }) { IsBackground = true }.Start();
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
    // Our own little bubble to the left of something, with an arrow (the same look as in the extension)
    CheckBox shotGames; // (for the pictures)
    static StackPanel BubbleLook(string text, bool onTop = false) // on its left, or on top of it
    {
        var box = new Border { CornerRadius = new CornerRadius(8), Background = C("#2b2e35"), BorderBrush = C("#444852"), BorderThickness = new Thickness(1), Padding = new Thickness(10, 5, 10, 6), Child = T(text, 12, true, Ink, new Thickness(0)) };
        var arrow = new System.Windows.Shapes.Path { Data = Geometry.Parse(onTop ? "M0,0 L6,6 L12,0" : "M0,0 L6,6 L0,12"), Fill = C("#2b2e35"), Stroke = C("#444852"), StrokeThickness = 1, VerticalAlignment = VerticalAlignment.Center, HorizontalAlignment = onTop ? HorizontalAlignment.Right : HorizontalAlignment.Center, Margin = onTop ? new Thickness(0, -1.2, 20, 0) : new Thickness(-1.2, 0, 0, 0) };
        return new StackPanel { Orientation = onTop ? Orientation.Vertical : Orientation.Horizontal, Margin = onTop ? new Thickness(8, 6, 8, 3) : new Thickness(8, 6, 3, 8), Children = { box, arrow }, Effect = new System.Windows.Media.Effects.DropShadowEffect { BlurRadius = 8, ShadowDepth = 2, Opacity = .45 } };
    }
    static double Beside(FrameworkElement look) { look.Measure(new Size(900, 900)); return -(look.DesiredSize.Width - 43); } // its arrow points at the start of what it's about, the rest goes to the left
    static ToolTip Bubble(string text, UIElement on, bool onTop = false) { var look = BubbleLook(text, onTop); return new ToolTip { Content = look, Background = Brushes.Transparent, BorderThickness = new Thickness(0), Padding = new Thickness(0), HasDropShadow = false, PlacementTarget = on, Placement = onTop ? PlacementMode.Top : PlacementMode.Left, VerticalOffset = onTop ? 0 : -13, HorizontalOffset = onTop ? Beside(look) : 0 }; }
    static ToolTip Tip(object content) { return new ToolTip { Content = content, Background = C("#2b2e35"), Foreground = Ink, BorderBrush = Line, Padding = new Thickness(12, 10, 12, 10), HasDropShadow = true }; }
    static ControlTemplate TickLook(bool words = false) // our own tick box: rounded square, blue with a white tick when on. words = with its text next to it (a whole CheckBox)
    {
        var face = new FrameworkElementFactory(typeof(Border)); face.Name = "f"; face.SetValue(WidthProperty, 18.0); face.SetValue(HeightProperty, 18.0); face.SetValue(Border.CornerRadiusProperty, new CornerRadius(5)); face.SetValue(Border.BackgroundProperty, Brushes.Transparent); face.SetValue(Border.BorderBrushProperty, C("#6b6f7a")); face.SetValue(Border.BorderThicknessProperty, new Thickness(1.5));
        var mark = new FrameworkElementFactory(typeof(System.Windows.Shapes.Path)); mark.Name = "m"; mark.SetValue(System.Windows.Shapes.Path.DataProperty, Geometry.Parse("M3.5 8.5 L7 12 L13.5 4.5")); mark.SetValue(Shape.StrokeProperty, Brushes.White); mark.SetValue(Shape.StrokeThicknessProperty, 2.2); mark.SetValue(Shape.StrokeStartLineCapProperty, PenLineCap.Round); mark.SetValue(Shape.StrokeEndLineCapProperty, PenLineCap.Round); mark.SetValue(Shape.StrokeLineJoinProperty, PenLineJoin.Round); mark.SetValue(VisibilityProperty, Visibility.Hidden); face.AppendChild(mark);
        var all = face;
        if (words)
        {
            face.SetValue(VerticalAlignmentProperty, VerticalAlignment.Center); all = new FrameworkElementFactory(typeof(StackPanel)); all.SetValue(StackPanel.OrientationProperty, Orientation.Horizontal); all.SetValue(Panel.BackgroundProperty, Brushes.Transparent); all.AppendChild(face);
            var text = new FrameworkElementFactory(typeof(ContentPresenter)); text.SetValue(MarginProperty, new Thickness(4, 0, 0, 0)); text.SetValue(VerticalAlignmentProperty, VerticalAlignment.Center); all.AppendChild(text);
        }
        var t = new ControlTemplate(typeof(ToggleButton)) { VisualTree = all }; var over = new Trigger { Property = IsMouseOverProperty, Value = true }; over.Setters.Add(new Setter(Border.BorderBrushProperty, Blue, "f")); t.Triggers.Add(over); var on = new Trigger { Property = ToggleButton.IsCheckedProperty, Value = true };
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
    // "Open logs": the log as text files you can read, one per day, in their own folder
    void OpenLogs(TextBlock said)
    {
        new Thread(() =>
        {
            string fail = null; try { System.Diagnostics.Process.Start("explorer.exe", "\"" + Helper.WriteLogs() + "\""); } catch (Exception e) { fail = e.Message; }
            if (fail != null) Dispatcher.Invoke(() => { said.Text = "Couldn't open the logs (" + fail + ")"; said.Foreground = C("#ff8a80"); });
        }) { IsBackground = true }.Start();
    }
    // One real lookup, shown as a real Windows notification (and written under the button)
    // A short "it worked" goes away by itself after 5 seconds (unless something else is said there by then)
    static void GoneSoon(TextBlock said)
    {
        string now = said.Text; var t = new System.Windows.Threading.DispatcherTimer { Interval = TimeSpan.FromSeconds(5) };
        t.Tick += (o, e) => { t.Stop(); if (said.Text == now) said.Text = ""; }; t.Start();
    }
    void SendTest(TextBlock said)
    {
        said.Text = "Checking with Roblox..."; said.Foreground = Quiet;
        new Thread(() =>
        {
            var r = Helper.TestLookup();
            Dispatcher.Invoke(() =>
            {
                // The same way as the real ones, so seeing this test means you'll see those too
                string why = Popup.Send(r[0] == "" ? "1" : r[0], r[1], r.Length > 3 ? r[3] : "", r[2]);
                if (why == Popup.Blocked) { said.Text = "Windows has Roblarx notifications turned off: Windows Settings > System > Notifications > Roblarx"; said.Foreground = C("#ff8a80"); return; }
                bool ok = r[1].StartsWith("Test:"); said.Text = ok ? "Sent: " + r[1].Substring(6) : r[1] + ": " + r[2]; said.Foreground = ok ? C("#7ee2a8") : C("#ff8a80"); if (ok) GoneSoon(said);
                if (why == "") return;
                var icon = new System.Windows.Forms.NotifyIcon { Icon = System.Drawing.Icon.ExtractAssociatedIcon(System.Diagnostics.Process.GetCurrentProcess().MainModule.FileName), Visible = true, Text = "Roblarx" };
                icon.ShowBalloonTip(6000, r[1], r[2], System.Windows.Forms.ToolTipIcon.None);
                var t = new System.Windows.Threading.DispatcherTimer { Interval = TimeSpan.FromSeconds(9) }; t.Tick += (o, e) => { t.Stop(); icon.Visible = false; icon.Dispose(); }; t.Start();
            });
        }) { IsBackground = true }.Start();
    }
    // The Activity list on the right of the helper menu: what people did, newest first, for the time you pick
    Action afkNow; // draws the AFKers tab again right away
    List<Dictionary<string, object>> shotActivity; List<object[]> shotAfk; bool shotSaved; // pictures only
    UIElement ActivityPanel()
    {
        var rows = new StackPanel();
        Action fill = null; DateTime filled = DateTime.MinValue, drawn = DateTime.MinValue; string filledFor = "";
        var scroll = new ScrollViewer { Content = rows, VerticalScrollBarVisibility = ScrollBarVisibility.Visible, Height = 518 }; Slim(scroll); // the bar is always there, also when everything fits
        // AFKers: who's AFK right now, with a clock that runs. Follows Bell / Everyone; gone when nobody is
        var afkRows = new StackPanel(); var clocks = new List<KeyValuePair<TextBlock, object[]>>();
        // A tab: a click on its name opens and closes it (remembered); Hide takes it away, "Show AFKers" under the log brings it back
        var afkNumber = T("0", 11.5, true, Quiet, new Thickness(0)); var afkPill = new Border { CornerRadius = new CornerRadius(9), Padding = new Thickness(7, 1, 7, 2), Margin = new Thickness(8, 0, 0, 0), VerticalAlignment = VerticalAlignment.Center, Child = afkNumber };
        var afkArrow = new System.Windows.Shapes.Path { Data = Geometry.Parse("M0 0 L5 5 L10 0"), Stroke = Quiet, StrokeThickness = 1.8, StrokeStartLineCap = PenLineCap.Round, StrokeEndLineCap = PenLineCap.Round, VerticalAlignment = VerticalAlignment.Center, Margin = new Thickness(0, 0, 4, 0), RenderTransformOrigin = new Point(.5, .5) }; DockPanel.SetDock(afkArrow, Dock.Right);
        var afkHead = new DockPanel { Background = Brushes.Transparent, Cursor = Cursors.Hand, Children = { afkArrow } };
        var afkHide = T("Hide", 12, true, Quiet, new Thickness(8, 0, 12, 0)); afkHide.MouseEnter += (x, e) => afkHide.Foreground = Ink; afkHide.MouseLeave += (x, e) => afkHide.Foreground = Quiet; DockPanel.SetDock(afkHide, Dock.Right); afkHead.Children.Add(afkHide);
        afkHead.Children.Add(new StackPanel { Orientation = Orientation.Horizontal, Children = { T("AFKers", 13, true, Ink, new Thickness(2, 0, 0, 0)), afkPill } });
        var afkBack = T("Show AFKers", 12, true, Quiet, new Thickness(0, 7, 4, 0), TextAlignment.Right); afkBack.Cursor = Cursors.Hand; afkBack.HorizontalAlignment = HorizontalAlignment.Right; afkBack.MouseEnter += (x, e) => afkBack.Foreground = Ink; afkBack.MouseLeave += (x, e) => afkBack.Foreground = Quiet;
        var afkBody = Slim(new ScrollViewer { Content = afkRows, VerticalScrollBarVisibility = ScrollBarVisibility.Auto, MaxHeight = 112, Margin = new Thickness(0, 5, 0, 0) });
        var afkBox = Box(new StackPanel { Children = { afkHead, afkBody } }, new Thickness(0, 8, 0, 0)); afkBox.Padding = new Thickness(14, 9, 14, 9);
        Action drawAfk = () =>
        {
            var who = shotAfk ?? Helper.AfkNow(Helper.Pref("activityEveryone", false)); afkRows.Children.Clear(); clocks.Clear();
            foreach (var a in who)
            {
                var time = T(Helper.Ticking((long)a[2], (bool)a[3]), 12.5, true, Ink, new Thickness(8, 0, 2, 0)); time.ToolTip = (bool)a[3] ? "AFK since " + new DateTime(1970, 1, 1, 0, 0, 0, DateTimeKind.Utc).AddMilliseconds((long)a[2]).ToLocalTime().ToString("h:mmtt") : "AFK for at least this long";
                var line = new TextBlock { TextTrimming = TextTrimming.CharacterEllipsis, FontSize = 13, Foreground = Ink, Margin = new Thickness(2, 2, 0, 2) }; line.Inlines.Add(Span(Convert.ToString(a[0]), 13, true));
                // name and time, then the game, then which part of it: each line has the whole width
                var where = new StackPanel { Margin = new Thickness(2, -1, 0, 3) }; string sub = Convert.ToString(a[4]);
                var g = new TextBlock { FontSize = 12, Foreground = Quiet, TextTrimming = TextTrimming.CharacterEllipsis }; g.Inlines.Add(Span(Convert.ToString(a[1]), 12, false)); where.Children.Add(g);
                if (sub != "") { var part = new TextBlock { FontSize = 11, Foreground = Ink, TextTrimming = TextTrimming.CharacterEllipsis }; part.Inlines.Add(Span(sub, 11, false)); where.Children.Add(part); }
                where.ToolTip = Convert.ToString(a[1]) + (sub == "" ? "" : " · " + sub);
                var row = new DockPanel(); DockPanel.SetDock(time, Dock.Right); row.Children.Add(time); row.Children.Add(line); afkRows.Children.Add(new StackPanel { Children = { row, where } }); clocks.Add(new KeyValuePair<TextBlock, object[]>(time, a));
            }
            bool show = Helper.Pref("showAfkers", true), open = Helper.Pref("afkOpen", true); double tall = who.Count == 0 ? 22 : Math.Min(who.Count, 2) * 56;
            if (who.Count == 0) afkRows.Children.Add(T("Nobody's AFK right now", 12.5, false, Quiet, new Thickness(2, 1, 0, 2)));
            afkNumber.Text = who.Count.ToString(); afkPill.Background = who.Count > 0 ? Blue : C("#3a3d46"); afkNumber.Foreground = who.Count > 0 ? Brushes.White : Quiet; afkArrow.RenderTransform = new RotateTransform(open ? 0 : -90);
            afkBox.Visibility = show ? Visibility.Visible : Visibility.Collapsed; afkBack.Visibility = show ? Visibility.Collapsed : Visibility.Visible; afkBody.Visibility = open ? Visibility.Visible : Visibility.Collapsed; scroll.Height = !show ? 518 - 24 : open ? 518 - 51 - tall : 518 - 46;
        };
        var beat = new System.Windows.Threading.DispatcherTimer { Interval = TimeSpan.FromSeconds(1) }; beat.Tick += (x, e) => { foreach (var c in clocks) c.Key.Text = Helper.Ticking((long)c.Value[2], (bool)c.Value[3]); };
        // The log can get long: it's read in the background, and rows are made as you scroll to them (60 at a time)
        List<Dictionary<string, object>> items = new List<Dictionary<string, object>>(); int made = 0; string day = null; var nextAt = new Dictionary<Dictionary<string, object>, double>(); Action more = null; int turn = 0;
        Action<List<Dictionary<string, object>>> draw = all =>
        {
            bool everyone = Helper.Pref("activityEveryone", false); var bells = Helper.Belled(); filledFor = string.Join(",", bells.OrderBy(x => x));
            double was = scroll.VerticalOffset; int had = made; rows.Children.Clear(); made = 0; day = null; nextAt.Clear();
            var later = new Dictionary<string, double>(); foreach (var x in all) { string id = Convert.ToString(x["id"]); double l; if (later.TryGetValue(id, out l)) nextAt[x] = l; later[id] = Convert.ToDouble(x["t"]); } // when each person did their next thing
            var mine = all.Where(x => everyone || shotActivity != null || bells.Contains(Convert.ToString(x["id"]))).ToList(); // your bell people unless "Everyone"
            items = mine;
            drawAfk();
            if (items.Count == 0) // short and neat, in the middle
            {
                bool bell = everyone || bells.Count > 0; var empty = new StackPanel { Margin = new Thickness(0, scroll.Height / 2 - 40, 0, 0), Children = { T(!bell ? "Nobody has the bell yet" : "No activity yet", 15, true, Ink, new Thickness(0), TextAlignment.Center) } };
                if (!bell) empty.Children.Add(T("Put the bell on a friend, or pick Everyone", 12.5, false, Quiet, new Thickness(0, 3, 0, 0), TextAlignment.Center)); // only a line that helps: the log itself is for activity
                rows.Children.Add(empty);
                return;
            }
            do more(); while (made < had && made < items.Count); scroll.ScrollToVerticalOffset(was); // it was refreshed: stay where you were
        };
        fill = () =>
        {
            filled = Helper.ActivityChanged; drawn = DateTime.UtcNow; int mineTurn = ++turn;
            if (shotActivity != null) { draw(shotActivity); return; }
            new Thread(() => { var all = Helper.Activity(); Dispatcher.BeginInvoke((Action)(() => { if (mineTurn == turn) draw(all); })); }) { IsBackground = true }.Start();
        };
        more = () =>
        {
            foreach (var a in items.Skip(made).Take(60))
            {
                var when = new DateTime(1970, 1, 1, 0, 0, 0, DateTimeKind.Utc).AddMilliseconds(Convert.ToDouble(a["t"])).ToLocalTime();
                string d = (when.Date == DateTime.Today ? "Today" : when.Date == DateTime.Today.AddDays(-1) ? "Yesterday" : when.ToString("dddd")) + ", " + when.ToString("MMM d"); // a new header at 12 AM each day, with the date
                if (d != day) { day = d; rows.Children.Add(T(d, 12, true, Quiet, new Thickness(2, rows.Children.Count == 0 ? 0 : 10, 0, 4))); }
                bool bell = a.ContainsKey("bell") && (bool)a["bell"];
                var line = new TextBlock { TextWrapping = TextWrapping.Wrap, FontSize = 13, Foreground = Ink, Margin = new Thickness(2, 3, 2, 3) };
                line.Inlines.Add(new System.Windows.Documents.Run(when.ToString("h:mmtt") + "  ") { Foreground = Quiet, FontSize = 12 });
                line.Inlines.Add(Span(Convert.ToString(a["name"]), 13, true));
                string what = Convert.ToString(a["what"]), game = a.ContainsKey("game") ? Convert.ToString(a["game"]) : "";
                if (game != "" && what.EndsWith(game))
                {
                    // the game: hover for details (how long, when, who with), click to open its page
                    double next; bool ended = nextAt.TryGetValue(a, out next);
                    string pl = a.ContainsKey("pl") ? Convert.ToString(a["pl"]) : "", uni = a.ContainsKey("k") ? Convert.ToString(a["k"]) : "";
                    var tt = new ToolTip { Background = C("#2b2e35"), BorderBrush = Line, Padding = new Thickness(10, 8, 10, 8) };
                    tt.Opened += (o, e) =>
                    {
                    if (tt.Content != null) return; // made once, when you first hover it
                    double mins = Math.Max(1, Math.Round(((ended ? next : (DateTime.UtcNow - new DateTime(1970, 1, 1)).TotalMilliseconds) - Convert.ToDouble(a["t"])) / 60000));
                    string howLong = mins < 60 ? mins + "m" : Math.Floor(mins / 60) + "h" + (mins % 60 > 0 ? " " + mins % 60 + "m" : "");
                    var pic = new Image { Width = 236, Height = 133, Stretch = Stretch.UniformToFill, Margin = new Thickness(0, 0, 0, 6), Visibility = Visibility.Collapsed };
                    var summary = new TextBlock { FontSize = 11.5, Foreground = Quiet, TextWrapping = TextWrapping.Wrap, MaxWidth = 200, Margin = new Thickness(0, 2, 0, 4), Visibility = Visibility.Collapsed };
                    var tip = new StackPanel { MaxWidth = 236, Children = { pic, T(game, 13, true, Ink, new Thickness(0)), T(a.ContainsKey("sub") ? Convert.ToString(a["sub"]) : "", 11.5, false, Quiet, new Thickness(0)), summary, T("Playtime: " + howLong, 12, false, Ink, new Thickness(0, 2, 0, 0)), T("Started " + when.ToString("h:mmtt"), 12, false, Quiet, new Thickness(0)) } };
                    if (a.ContainsKey("with")) tip.Children.Add(T("With " + Convert.ToString(a["with"]), 12, false, Quiet, new Thickness(0)));
                    if (pl != "" && pl != "0") tip.Children.Add(T("Click to open the game page", 12, false, C("#8fb0ff"), new Thickness(0, 2, 0, 0)));
                    if (((TextBlock)tip.Children[2]).Text == "") tip.Children.RemoveAt(2);
                    tt.Content = tip; if (uni != "") new Thread(() => { var g = Helper.GameInfo(uni); if (g == null) return; Dispatcher.Invoke(() => { if (g[0] != "") { summary.Text = g[0]; summary.Visibility = Visibility.Visible; } if (g[1] != "") try { pic.Source = new BitmapImage(new Uri(g[1])); pic.Visibility = Visibility.Visible; } catch { } }); }) { IsBackground = true }.Start();
                    };
                    var link = new System.Windows.Documents.Hyperlink(Span(game, 13, false)) { Foreground = Ink, TextDecorations = null, Cursor = Cursors.Hand, ToolTip = tt };
                    ToolTipService.SetInitialShowDelay(link, 150);
                    link.TextDecorations = new TextDecorationCollection { new TextDecoration { Location = TextDecorationLocation.Underline, Pen = new Pen(C("#6b6f7a"), 1) { DashStyle = DashStyles.Dot }, PenOffset = 2 } };
                    if (pl != "" && pl != "0") link.Click += (x, y) => { try { System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo("https://www.roblox.com/games/" + pl) { UseShellExecute = true }); } catch { } };
                    line.Inlines.Add(Span(" " + what.Substring(0, what.Length - game.Length), 13, false)); line.Inlines.Add(link);
                }
                else line.Inlines.Add(Span(" " + what, 13, false));
                if (bell) line.Inlines.Add(Span("  🔔", 11, false));
                if (a.ContainsKey("sub")) { line.Inlines.Add(new System.Windows.Documents.LineBreak()); var place = Span(Convert.ToString(a["sub"]), 11.5, false); place.Foreground = Quiet; place.FontSize = 11.5; line.Inlines.Add(place); }
                rows.Children.Add(line);
            }
            made += 60;
        };
        scroll.ScrollChanged += (x, e) => { if (made < items.Count && e.VerticalOffset + e.ViewportHeight > e.ExtentHeight - 300 && e.VerticalChange > 0) more(); };
        fill();
        var whoPick = new StackPanel { Orientation = Orientation.Horizontal }; var whoSegs = new List<ToggleButton>();
        foreach (var o in new[] { new object[] { false, "🔔 Bell" }, new object[] { true, "Everyone" } })
        {
            var label = new TextBlock(); label.Inlines.AddRange(Emoji.Line((string)o[1], 12)); var b = new ToggleButton { Content = label, Tag = o[0], IsChecked = Helper.Pref("activityEveryone", false) == (bool)o[0], Template = SegLook(whoSegs.Count == 0, (bool)o[0]), Cursor = Cursors.Hand, Foreground = Ink, FontSize = 12, FontWeight = FontWeights.SemiBold };
            b.Click += (x, e) => { Helper.SetPref("activityEveryone", (bool)b.Tag); foreach (var y in whoSegs) y.IsChecked = y == b; fill(); };
            whoSegs.Add(b); whoPick.Children.Add(b);
        }
        // "Games only": no notification for someone who is just online. The log shows everything
        var gamesBox = new CheckBox { Template = TickLook(true), IsChecked = Helper.GamesOnly, Content = T("Games only", 12, false, Quiet, new Thickness(4, 0, 0, 0)), HorizontalAlignment = HorizontalAlignment.Right, VerticalAlignment = VerticalAlignment.Center, VerticalContentAlignment = VerticalAlignment.Center, Margin = new Thickness(0, 0, 2, 0), Cursor = Cursors.Hand };
        gamesBox.Click += (x, e) => { Helper.GamesOnly = gamesBox.IsChecked == true; };
        gamesBox.ToolTip = Bubble("No notification when a friend is just online.\nThe log still shows it.", gamesBox, true); ToolTipService.SetInitialShowDelay(gamesBox, 200); ToolTipService.SetShowDuration(gamesBox, 20000); shotGames = gamesBox;
        var head = new DockPanel { Margin = new Thickness(0, 0, 0, 8) }; DockPanel.SetDock(gamesBox, Dock.Right); head.Children.Add(gamesBox); head.Children.Add(whoPick);
        // "Delete stats after N days", the same setting as in Roblarx (Settings > Activity log settings). Used when you press Enter or
        // click away, never while typing (so "1" on the way to "14" deletes nothing)
        var days = new TextBox { Text = (shotActivity != null ? 7 : Helper.KeepDays).ToString(), Width = 46, Height = 24, MaxLength = 4, TextAlignment = TextAlignment.Center, VerticalContentAlignment = VerticalAlignment.Center, Background = C("#121215"), Foreground = Ink, BorderBrush = Line, CaretBrush = Ink, FontSize = 12.5, Margin = new Thickness(7, 0, 7, 0) };
        var note = T("0 = never deleted", 12, false, Quiet, new Thickness(10, 3, 0, 0)); var back = new System.Windows.Threading.DispatcherTimer { Interval = TimeSpan.FromSeconds(4) };
        back.Tick += (x, e) => { back.Stop(); note.Text = "0 = never deleted"; note.Foreground = Quiet; };
        Action<int> saved = n => { note.Text = n == 0 ? "✓ Saved: forever" : "✓ Saved: " + n + (n == 1 ? " day" : " days"); note.Foreground = C("#7ee2a8"); back.Stop(); back.Start(); }; // "it went through"
        Action<bool> keep = enter => { int n; if (!int.TryParse(days.Text.Trim(), out n) || n < 0) { days.Text = Helper.KeepDays.ToString(); return; } n = Math.Min(n, 3650); days.Text = n.ToString(); if (n == Helper.KeepDays) { if (enter) saved(n); return; } Helper.KeepDays = n; Helper.Prune(); fill(); saved(n); };
        days.PreviewTextInput += (x, e) => e.Handled = !e.Text.All(char.IsDigit); days.LostKeyboardFocus += (x, e) => keep(false); days.KeyDown += (x, e) => { if (e.Key == Key.Enter) keep(true); }; if (shotSaved) saved(7);
        var daysRow = new StackPanel { Orientation = Orientation.Horizontal, Margin = new Thickness(2, 0, 0, 8), Children = { T("Delete stats after", 12.5, false, Ink, new Thickness(0, 3, 0, 0)), days, T("days", 12.5, false, Ink, new Thickness(0, 3, 0, 0)), note } };
        // New things show up by themselves while this is open (not while the mouse is on the list, so nothing moves under it)
        var look = new System.Windows.Threading.DispatcherTimer { Interval = TimeSpan.FromSeconds(2) };
        look.Tick += (x, e) => { if (shotAfk == null && !afkRows.IsMouseOver) drawAfk(); if (shotActivity == null && !rows.IsMouseOver && (Helper.ActivityChanged != filled || DateTime.UtcNow - drawn > TimeSpan.FromMinutes(1) || string.Join(",", Helper.Belled().OrderBy(y => y)) != filledFor)) { fill(); if (!days.IsKeyboardFocused) days.Text = Helper.KeepDays.ToString(); } };
        var logBox = Box(scroll, new Thickness(0)); logBox.Padding = new Thickness(14, 11, 6, 11); logBox.PreviewMouseWheel += (x, e) => { scroll.ScrollToVerticalOffset(scroll.VerticalOffset - e.Delta * 0.5); e.Handled = true; }; // anywhere over the box, not only right on the words
        afkNow = drawAfk; afkHide.MouseLeftButtonUp += (x, e) => { e.Handled = true; Helper.SetPref("showAfkers", false); drawAfk(); }; afkBack.MouseLeftButtonUp += (x, e) => { Helper.SetPref("showAfkers", true); drawAfk(); };
        afkHead.MouseLeftButtonUp += (x, e) => { Helper.SetPref("afkOpen", !Helper.Pref("afkOpen", true)); drawAfk(); };
        var panel = new StackPanel { Margin = new Thickness(0, 4, 18, 20), Width = 300, Children = { head, daysRow, logBox, afkBox, afkBack } };
        panel.Loaded += (x, e) => { look.Start(); beat.Start(); }; panel.Unloaded += (x, e) => { look.Stop(); beat.Stop(); };
        return panel;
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
                if (list.Children.Count > 0) list.Children.Add(new Border { Height = 1, Background = C("#33363f"), Margin = new Thickness(0, 5, 0, 5) });
                DockPanel.SetDock(right, Dock.Right); d.Children.Add(right);
                d.Children.Add(new StackPanel { VerticalAlignment = VerticalAlignment.Center, Margin = new Thickness(0, 0, 12, 0), Children = { T(title, 14, true, Ink, new Thickness(0)), T(sub, 12.5, false, Quiet, new Thickness(0, 1, 0, 0)) } });
                list.Children.Add(d);
            };
            Func<bool, Action<bool>, ToggleButton> sw = (now, go) => { var t = new ToggleButton { IsChecked = now, Template = SwitchLook(), Cursor = Cursors.Hand, VerticalAlignment = VerticalAlignment.Center }; t.Click += (o, e) => { try { go(t.IsChecked == true); } catch { } }; return t; };
            // Check speed: three choices side by side
            var seg = new StackPanel { Orientation = Orientation.Horizontal, VerticalAlignment = VerticalAlignment.Center };
            var segs = new List<ToggleButton>();
            foreach (var pick in new[] { new[] { "fast", "Fastest · ~2s" }, new[] { "normal", "Normal · ~5s" }, new[] { "saver", "Saver · ~30s" } })
            {
                var b = new ToggleButton { Content = pick[1], Tag = pick[0], IsChecked = Helper.Speed == pick[0], Template = SegLook(segs.Count == 0, pick[0] == "saver"), Cursor = Cursors.Hand, Foreground = Ink, FontSize = 12.5, FontWeight = FontWeights.SemiBold };
                b.Click += (o, e) => { Helper.SetPref("speed", (string)b.Tag); foreach (var x in segs) x.IsChecked = x == b; };
                segs.Add(b); seg.Children.Add(b);
            }
            TextBlock speedTip; var speedInfo = InfoDot(new[] { "How often the helper refreshes the friends you picked for notifications (everyone else: about every 2 minutes).", "The timing is never on a perfect clock: each refresh waits at least 65% of the speed you pick, then a random moment up to 135% (so ~2s = 1.3s to 2.7s).", "Fastest is as quick as Roblox safely allows. Truly instant would need Roblox's private live connection, which Roblarx never uses: it only looks things up.", "Saver refreshes less often and uses even less of your PC and internet." }, out speedTip);
            var speedTitle = new StackPanel { Orientation = Orientation.Horizontal, Children = { T("Refresh speed", 14, true, Ink, new Thickness(0)), speedInfo } };
            var speedRow = new DockPanel(); DockPanel.SetDock(seg, Dock.Right); speedRow.Children.Add(seg);
            speedRow.Children.Add(new StackPanel { VerticalAlignment = VerticalAlignment.Center, Margin = new Thickness(0, 0, 12, 0), Children = { speedTitle, T("How often it refreshes your bell friends", 12.5, false, Quiet, new Thickness(0, 1, 0, 0)) } });
            list.Children.Add(speedRow);
            row("Windows notifications", "When friends you pick get on or join a game", sw(Helper.Pref("notify", true), v => Helper.SetPref("notify", v)));
            row("Sub-place notifications", "When a friend moves to another part of their game", sw(Helper.Subplaces, v => Helper.Subplaces = v));
            row("Override browser notifications", "Off = your browser while it's open / On = always the helper", sw(Helper.Pref("overrideBrowser", false), v => Helper.SetPref("overrideBrowser", v)));
            row("Remember my login", "Off = forgotten when you close the helper or restart your PC", sw(Helper.Pref("rememberLogin", true), v => { Helper.SetPref("rememberLogin", v); Helper.SetPref("loginBoot", Helper.BootStamp); }));
            row("Start with Windows", "Keeps working after you restart your PC", sw(shotAccount == null && Tray.StartsWithWindows, v => Tray.StartsWithWindows = v));
            row("System tray icon", "Off = no icon / It keeps running", sw(Helper.Pref("tray", true), v => Helper.SetPref("tray", v)));
            row("Start with the helper menu open", "Off = the app opens on the main menu", sw(Helper.Pref("openHelper", true), v => Helper.SetPref("openHelper", v)));
            tallest = true;
            var testSaid = T("", 12.5, false, Quiet, new Thickness(0, 6, 0, 0), TextAlignment.Center);
            var leftSide = new StackPanel { VerticalAlignment = VerticalAlignment.Top, Margin = new Thickness(24, 4, 12, 20), Width = 470, Children = {
                T("The helper is on", 22, true, Ink, new Thickness(0, 0, 0, 4), TextAlignment.Center),
                T(who == "" ? "Signed in" : "Signed in as " + who, 15, true, C("#8fb0ff"), new Thickness(0, 0, 0, 10), TextAlignment.Center),
                new StackPanel { Orientation = Orientation.Horizontal, HorizontalAlignment = HorizontalAlignment.Center, Margin = new Thickness(0, 0, 0, 16), Children = { Btn("Log Out", false, ConfirmLogOut), new Border { Width = 8 }, Btn("Close Helper Menu", false, ConfirmClose) } },
                new StackPanel { HorizontalAlignment = HorizontalAlignment.Center, Margin = new Thickness(0, -6, 0, 14), Children = { new StackPanel { Orientation = Orientation.Horizontal, HorizontalAlignment = HorizontalAlignment.Center, Children = { Btn("Send test notification", false, () => SendTest(testSaid)), new Border { Width = 8 }, Btn("Open logs", false, () => OpenLogs(testSaid)), new Border { Width = 8 }, Btn("Patch notes", false, PatchNotes) } }, testSaid } },
                T("Helper settings", 13, true, Quiet, new Thickness(2, 0, 0, 6)),
                Box(list, new Thickness(0)) } };
            Show(new DockPanel { Children = { leftSide, ActivityPanel() } }); menu = "--helper-setup";
            DockPanel.SetDock(leftSide, Dock.Left);
            backSlot.Child = Btn("← Main menu", false, Manage);
            return;
        }
        tall = true;
        var warn = new Border { Background = C("#3a2a12"), BorderBrush = C("#8a6420"), BorderThickness = new Thickness(1), CornerRadius = new CornerRadius(10), Padding = new Thickness(12, 9, 12, 10), Margin = new Thickness(0, 0, 0, 10),
            Child = new StackPanel { Children = { T("Read this first", 13.5, true, C("#ffd27a"), new Thickness(0, 0, 0, 3)),
                T("The helper needs your Roblox cookie to keep working while the browser is closed. Your cookie is the key to your account, so being skeptical is smart. Here it's 100% encrypted on this PC with Windows' own encryption, never saved as plain text, only opens for your Windows account, and is only ever sent to Roblox. Roblarx is open source: anyone can read what the helper does on its GitHub page. The honest part: no program can protect your login if your PC already has a virus. Roblox may sign it out now and then; you'd paste it again. Turn the helper off any time and it forgets the login.", 12.5, false, C("#f3e3c3"), new Thickness(0)) } } };
        var box = new PasswordBox { Height = 34, Padding = new Thickness(8, 6, 8, 6), Background = C("#121215"), Foreground = Ink, BorderBrush = Line, CaretBrush = Ink, FontSize = 13 };
        var ok = new CheckBox { Template = TickLook(true), Cursor = Cursors.Hand, Content = T("I understand. Turn the helper on.", 13, false, Ink, new Thickness(4, 0, 0, 0)), Foreground = Ink, Margin = new Thickness(0, 8, 0, 0) };
        var said = T("", 12.5, false, C("#ff8a80"), new Thickness(0, 6, 0, 0));
        Show(new StackPanel { Margin = new Thickness(26, 0, 26, 0), Children = {
            T("Helper (optional)", 20, true, Ink, new Thickness(0, 0, 0, 2)), T("Stats and notifications while the browser is closed, using far less memory than keeping the browser open.", 13, false, Quiet, new Thickness(0, 0, 0, 10)),
            warn,
            T("Your Roblox cookie: in the browser on roblox.com press F12 > Application > Cookies > www.roblox.com > .ROBLOSECURITY, and copy its value.", 12.5, false, Quiet, new Thickness(0, 0, 0, 5)),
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

    // How smooth is the helper menu with a long list? (for checking speed; the window sits off-screen)
    public void LagTest()
    {
        ShowInTaskbar = false; WindowStartupLocation = WindowStartupLocation.Manual; Left = -5000; Top = -5000; ShowActivated = false; Show();
        Action<int> wait = ms => { var f = new System.Windows.Threading.DispatcherFrame(); var t = new System.Windows.Threading.DispatcherTimer { Interval = TimeSpan.FromMilliseconds(ms) }; t.Tick += (o, e) => { t.Stop(); f.Continue = false; }; t.Start(); System.Windows.Threading.Dispatcher.PushFrame(f); };
        wait(1200); shotAccount = "Ari (@ari_plays)"; long now = Helper.Now();
        shotActivity = Enumerable.Range(0, 2000).Select(i => new Dictionary<string, object> { { "t", now - i * 240000L }, { "id", (10 + i % 40).ToString() }, { "name", "Friend " + i % 40 }, { "what", i % 3 == 0 ? "went offline" : "joined Tycoon Life" }, { "bell", i % 2 == 0 } }).ToList();
        foreach (var r in shotActivity) if (((string)r["what"]).EndsWith("Life")) { r["game"] = "Tycoon Life"; r["pl"] = "1"; r["k"] = ""; }
        var w = System.Diagnostics.Stopwatch.StartNew(); HelperScreen(); UpdateLayout(); Dispatcher.Invoke(System.Windows.Threading.DispatcherPriority.Loaded, new Action(() => { })); long open = w.ElapsedMilliseconds; wait(900);
        ScrollViewer sv = null; Action<DependencyObject> find = null; find = d => { for (int i = 0; i < VisualTreeHelper.GetChildrenCount(d) && sv == null; i++) { var c = VisualTreeHelper.GetChild(d, i); if (c is ScrollViewer && ((ScrollViewer)c).ScrollableHeight > 50) sv = (ScrollViewer)c; else find(c); } }; find(this);
        var frames = new List<double>(); var clock = System.Diagnostics.Stopwatch.StartNew(); double last = -1; TimeSpan seen = TimeSpan.Zero;
        EventHandler tick = (o, e) => { var at = ((RenderingEventArgs)e).RenderingTime; if (at == seen) return; seen = at; double ms = clock.Elapsed.TotalMilliseconds; if (last >= 0) frames.Add(ms - last); last = ms; sv.ScrollToVerticalOffset(sv.VerticalOffset + 22); };
        CompositionTarget.Rendering += tick; wait(5000); CompositionTarget.Rendering -= tick;
        { Func<double> tall0 = () => { UpdateLayout(); return sv.ActualHeight; }; var kept = Helper.Pref("afkOpen", true); var keptShow = Helper.Pref("showAfkers", true); Helper.SetPref("showAfkers", true); Helper.SetPref("afkOpen", true); afkNow(); double o1 = tall0(); Helper.SetPref("afkOpen", false); afkNow(); double c1 = tall0(); Helper.SetPref("showAfkers", false); afkNow(); double h1 = tall0(); Console.WriteLine("afkers: log is " + (o1 < c1 && c1 < h1 ? "taller when closed, tallest when hidden" : "WRONG " + o1 + " " + c1 + " " + h1)); Helper.SetPref("afkOpen", kept); Helper.SetPref("showAfkers", keptShow); afkNow(); }
        PatchNotes(); wait(300); bool open1 = front.Children.Contains(notesPop); double tall1 = ((FrameworkElement)notesPop.Child).ActualHeight; var escape = new KeyEventArgs(Keyboard.PrimaryDevice, PresentationSource.FromVisual(this), 0, Key.Escape) { RoutedEvent = Keyboard.PreviewKeyDownEvent }; RaiseEvent(escape); bool shut1 = notesPop == null && front.Children.Count == 1;
        PatchNotes(); notesPop.RaiseEvent(new MouseButtonEventArgs(Mouse.PrimaryDevice, 0, MouseButton.Left) { RoutedEvent = MouseLeftButtonDownEvent }); bool shut2 = notesPop == null;
        PatchNotes(); Button x1 = null; Action<DependencyObject> cross = null; cross = d => { for (int i = 0; i < VisualTreeHelper.GetChildrenCount(d) && x1 == null; i++) { var c = VisualTreeHelper.GetChild(d, i); if (c is Button) x1 = (Button)c; else cross(c); } }; wait(100); cross(notesPop); x1.RaiseEvent(new RoutedEventArgs(ButtonBase.ClickEvent));
        Console.WriteLine("patch notes: " + Notes().Count + " versions, newest " + Notes()[0]["v"] + " / " + Notes()[0]["app"] + ", opens " + open1 + " " + Math.Round(tall1) + " high, Esc closes " + shut1 + ", a click next to it closes " + shut2 + ", the X closes " + (notesPop == null));
        var said1 = T("Sent", 12, false, Quiet, new Thickness(0)); var said2 = T("Sent", 12, false, Quiet, new Thickness(0)); GoneSoon(said1); GoneSoon(said2); said2.Text = "Something new"; wait(4000); bool there = said1.Text == "Sent"; wait(1500); Console.WriteLine("sent message: there after 4 s " + there + ", gone after 5 s " + (said1.Text == "") + ", a newer one stays " + (said2.Text != ""));
        // the wheel on an empty spot of the box scrolls too, and the bar is ours and always there
        sv.ScrollToTop(); wait(100); var box = (UIElement)VisualTreeHelper.GetParent(sv); box.RaiseEvent(new MouseWheelEventArgs(Mouse.PrimaryDevice, 0, -120) { RoutedEvent = Mouse.PreviewMouseWheelEvent }); wait(100);
        var bar = (ScrollBar)sv.Template.FindName("PART_VerticalScrollBar", sv); Console.WriteLine("wheel moved " + Math.Round(sv.VerticalOffset) + ", bar " + bar.Visibility + " " + bar.ActualWidth + " wide, thumb " + (bar.Template.FindName("PART_Track", bar) is Track));
        frames.Sort(); Console.WriteLine("open " + open + " ms, scrolling: " + Math.Round(frames.Count / 5.0) + " frames a second, slowest 5% " + Math.Round(frames[(int)(frames.Count * .95)]) + " ms, worst " + Math.Round(frames.Last()) + " ms"); Close();
    }
    // ---------- Pictures of every screen (for previews) ----------
    public void Shots(string dir)
    {
        ShowInTaskbar = false; WindowStartupLocation = WindowStartupLocation.Manual; Left = -5000; Top = -5000; ShowActivated = false; Show();
        Action<string, int> snap = (name, ms) => { var f = new System.Windows.Threading.DispatcherFrame(); var t = new System.Windows.Threading.DispatcherTimer { Interval = TimeSpan.FromMilliseconds(ms) }; t.Tick += (o, e) => { t.Stop(); f.Continue = false; }; t.Start(); System.Windows.Threading.Dispatcher.PushFrame(f);
            var b = new RenderTargetBitmap((int)(Width * 1.5), (int)(Height * 1.5), 144, 144, PixelFormats.Pbgra32); b.Render((Visual)Content); var p = new PngBitmapEncoder(); p.Frames.Add(BitmapFrame.Create(b)); using (var s = File.Create(System.IO.Path.Combine(dir, name + ".png"))) p.Save(s); };
        { var plain = snap; snap = (name, ms) => { plain(name, ms); double w = front.ActualWidth, need = Needs(w + 16) - 16; Console.WriteLine((need <= front.ActualHeight + 1.5 ? "FITS " : "CUT ") + name + " " + Math.Round(need) + " of " + Math.Round(front.ActualHeight) + ", window " + Width + "x" + Height); }; } // for the automatic check
        Welcome(); snap("1-welcome", 900);
        Show(Installing()); Reached(0); snap("2-start", 500); Reached(1); Reached(2); snap("3-halfway", 170); snap("3b-halfway", 700); Reached(3); Reached(4); snap("4-done", 900);
        Add(); snap("5-add", 600); Manage(); snap("6-installed", 900); foreach (var many in new[] { "Brave", "Brave|Chrome|Edge", "Chrome|Opera GX|Edge", "Opera GX|Opera|Vivaldi" }) { shotBrowsers = many.Split((char)124).Select(k => new KeyValuePair<string, string>(k, "")).ToList(); Add(); snap("5-add-" + shotBrowsers.Count + shotBrowsers.Last().Key, 600); } shotScreen = 400; Add(); snap("5-add-small-screen", 600); shotScreen = null; { var usual = FontFamily; FontFamily = new FontFamily("Verdana"); shotBrowsers = new[] { "Chrome Developer", "Opera GX Developer", "Vivaldi Snapshot" }.Select(k => new KeyValuePair<string, string>(k, "")).ToList(); Add(); snap("5-add-wide-font", 600); FontFamily = usual; } shotBrowsers = null; Manage(); snap("6-again", 300);
        shotFound = new Core.AppRelease { Version = new Version(1, 4, 0) }; Manage(); snap("6b-update-ready", 700); shotFound = null;
        foreach (var pair in new[] { Tuple.Create(shotTip, "6c-update-info"), Tuple.Create(shotExtTip, "6d-extension-info") }) { var tt = pair.Item1; var tip = new Border { Background = C("#2b2e35"), BorderBrush = Line, BorderThickness = new Thickness(1), CornerRadius = new CornerRadius(6), Padding = new Thickness(12, 10, 12, 10) };
          if (tt.Parent is ToolTip) ((ToolTip)tt.Parent).Content = null; tip.Child = tt; tip.Measure(new Size(400, 1000)); tip.Arrange(new Rect(tip.DesiredSize)); tip.UpdateLayout();
          var b = new RenderTargetBitmap((int)(tip.ActualWidth * 1.5), (int)(tip.ActualHeight * 1.5), 144, 144, PixelFormats.Pbgra32); b.Render(tip); var p = new PngBitmapEncoder(); p.Frames.Add(BitmapFrame.Create(b)); using (var s = File.Create(System.IO.Path.Combine(dir, pair.Item2 + ".png"))) p.Save(s); } HelperScreen(); snap("8-helper", 700); shotAccount = "Ari (@ari_plays)"; long nowMs = (long)(DateTime.UtcNow - new DateTime(1970, 1, 1)).TotalMilliseconds;
        shotActivity = new List<Dictionary<string, object>> {
            new Dictionary<string, object> { { "t", nowMs - 120000 }, { "id", "10" }, { "name", "Ari" }, { "what", "is on, playing [🎉 2X] Tycoon Life 🏠" }, { "game", "[🎉 2X] Tycoon Life 🏠" }, { "bell", true } },
            new Dictionary<string, object> { { "t", nowMs - 900000 }, { "id", "11" }, { "name", "Kai" }, { "what", "joined Ari in Obby Tower" }, { "game", "Obby Tower" }, { "pl", "606849621" }, { "with", "Ari" }, { "sub", "Sub-place: Boss Arena" }, { "bell", false } },
            new Dictionary<string, object> { { "t", nowMs - 3000000 }, { "id", "12" }, { "name", "Remy" }, { "what", "went offline" }, { "bell", false } },
            new Dictionary<string, object> { { "t", nowMs - 90000000 }, { "id", "10" }, { "name", "Ari" }, { "what", "left their game" }, { "bell", false } } };
        shotAfk = new List<object[]> { new object[] { "Kai", "Survive a Night", nowMs - 8045000, true, "AFK World" }, new object[] { "Milo", "Volleyball Legends", nowMs - 1200000, false, "Idle" } }; HelperScreen(); snap("9-helper-on", 700);
        { var look = BubbleLook("No notification when a friend is just online.\nThe log still shows it.", true); look.HorizontalAlignment = HorizontalAlignment.Left; look.VerticalAlignment = VerticalAlignment.Top; look.Measure(new Size(900, 900)); var p = shotGames.TranslatePoint(new Point(0, 0), front); look.Margin = new Thickness(p.X + Beside(look), p.Y - look.DesiredSize.Height, 0, 0); front.Children.Add(look); snap("9d-games", 200); front.Children.Remove(look); }
        var few = shotActivity; shotActivity = Enumerable.Range(0, 60).Select(i => new Dictionary<string, object> { { "t", nowMs - i * 1500000L }, { "id", (10 + i % 5).ToString() }, { "name", new[] { "Ari", "Kai", "Remy", "Milo", "Jules" }[i % 5] }, { "what", i % 3 == 0 ? "left their game" : "joined " + (i % 2 == 0 ? "Tycoon Life" : "Sky Wars") }, { "bell", true } }).ToList(); foreach (var r in shotActivity) if (((string)r["what"]).StartsWith("joined")) { r["game"] = ((string)r["what"]).Substring(7); r["pl"] = "1"; r["k"] = ""; } HelperScreen(); snap("9e-scroll", 700); shotActivity = few; PatchNotes(); snap("9f-notes", 500); CloseNotes(); Helper.SetPref("afkOpen", false); afkNow(); snap("9g-afk-closed", 400); Helper.SetPref("showAfkers", false); afkNow(); snap("9h-afk-hidden", 400); Helper.SetPref("showAfkers", true); Helper.SetPref("afkOpen", true); afkNow(); shotSaved = true; HelperScreen(); snap("9d-saved", 700); shotSaved = false; shotActivity = null; shotAccount = null; ConfirmLogOut(); snap("9b-logout", 500); ConfirmClose(); snap("9c-close", 500); Remove(); snap("7-remove", 500); Close();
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
