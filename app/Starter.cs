// Roblox doesn't start: the helper notices it and forces it.
// Roblox allows one copy at a time. A closed Roblox can stay running for a minute without a window, and every new start dies within a
// second until it's gone. Roblox writes exactly that in the new start's own log file: seen here, then the old copy is closed and the same
// link is opened again. Only a copy WITHOUT a window is ever closed, and only right after a start really failed on it.
// Roblox itself isn't touched: its log is read, the leftover program is ended (like in Task Manager) and Roblox's own link is opened.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;

static class Starter
{
    const int Grace = 3000, Most = 3; // the old copy gets 3 more seconds to close by itself; 3 tries, never a loop
    const string Failed = "Failed to send deeplink"; // "SingleInstanceGuard ... Failed to send deeplink": the old copy has no window to hand the link to
    // The automatic checks use their own pretend Roblox under another name, never the real one
    static bool Testing { get { return Helper.Api != null; } }
    static string Name { get { return Testing ? Environment.GetEnvironmentVariable("ROBLARX_TEST_PLAYER") ?? "" : "RobloxPlayerBeta"; } }
    static string Logs { get { return Environment.GetEnvironmentVariable("ROBLARX_TEST_LOGS") ?? (Testing ? "" : Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Roblox", "logs")); } }

    class Go { public string File, Link; public DateTime At; }
    static readonly Queue<Go> fresh = new Queue<Go>(); static readonly AutoResetEvent ring = new AutoResetEvent(false);

    public static void Run(Func<bool> stopping)
    {
        FileSystemWatcher eye = null; DateTime opened = DateTime.MinValue; int tries = 0;
        while (!stopping())
        {
            try
            {
                if (eye == null && Name != "" && Logs != "" && Directory.Exists(Logs))
                {
                    eye = new FileSystemWatcher(Logs, "*_Player_*_last.log") { NotifyFilter = NotifyFilters.FileName };
                    eye.Created += (o, e) => { if (e.Name.IndexOf("CrashHandler", StringComparison.OrdinalIgnoreCase) >= 0) return; var g = new Go { File = e.FullPath, At = DateTime.Now }; g.Link = LinkOf(g.At); lock (fresh) fresh.Enqueue(g); ring.Set(); };
                    var mine = eye; eye.Error += (o, e) => { try { mine.EnableRaisingEvents = false; mine.EnableRaisingEvents = true; } catch { } };
                    eye.EnableRaisingEvents = true;
                }
                if (!ring.WaitOne(1000)) continue;
                for (Go g; (g = Next()) != null && !stopping();)
                {
                    if (g.At < opened) continue; // before our own try
                    if (!Died(g.File)) { tries = 0; continue; } // it started like it should
                    if ((DateTime.Now - opened).TotalMinutes > 2) tries = 0;
                    if (++tries > Most) { if (tries == Most + 1) Helper.Note("Roblox still isn't starting after " + Most + " tries: left alone"); continue; }
                    Force(g, ref opened);
                }
            }
            catch (Exception e) { Helper.Note("starting Roblox: " + e.GetType().Name); Thread.Sleep(1000); }
        }
        if (eye != null) eye.Dispose();
    }
    static Go Next() { lock (fresh) return fresh.Count > 0 ? fresh.Dequeue() : null; }

    // Did this start die on an old copy? A start like that writes about a page and is over within a second; a normal one keeps writing
    static bool Died(string file)
    {
        for (int i = 0; i < 16; i++)
        {
            try
            {
                using (var s = new FileStream(file, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete)) using (var r = new StreamReader(s))
                {
                    if (s.Length > 65536) return false;
                    if (r.ReadToEnd().Contains(Failed)) return true;
                }
            }
            catch (IOException) { } catch (UnauthorizedAccessException) { }
            Thread.Sleep(250);
        }
        return false;
    }

    static void Force(Go g, ref DateTime opened)
    {
        DateTime died = g.At; var until = DateTime.Now.AddMilliseconds(Grace);
        while (DateTime.Now < until && Copies().Any(p => Before(p, died))) Thread.Sleep(100);
        int closed = 0;
        foreach (var p in Copies().Where(p => Before(p, died)))
        {
            if (HasWindow(p.Id)) { Helper.Note("Roblox didn't start, but the other Roblox still has a window: left alone"); return; }
            try { p.Kill(); p.WaitForExit(5000); closed++; } catch (InvalidOperationException) { } catch (System.ComponentModel.Win32Exception) { }
        }
        if (Copies().Any(p => Before(p, died))) { Helper.Note("Roblox didn't start: Windows wouldn't close the old copy"); return; }
        // The failed start itself can need a moment to go. Still there with a window, or after 8 seconds = that's a Roblox that's starting
        for (int i = 0; i < 80 && Copies().Any(p => !HasWindow(p.Id)) && !Copies().Any(p => HasWindow(p.Id)); i++) Thread.Sleep(100);
        if (Copies().Any()) { Helper.Note("Roblox started by itself after the old copy was gone"); return; }
        lock (fresh) foreach (var later in fresh) if (later.Link != "") g.Link = later.Link; // pressed more than once meanwhile: the last one counts
        string link = g.Link != "" ? g.Link : "roblox://"; // the link wasn't caught: at least Roblox itself opens
        opened = DateTime.Now;
        if (Testing) Process.Start(new ProcessStartInfo(Environment.GetEnvironmentVariable("ROBLARX_TEST_OPEN"), "\"" + link + "\"") { UseShellExecute = false });
        else Process.Start(new ProcessStartInfo(link) { UseShellExecute = true });
        Helper.Note("Roblox didn't start: an old copy was still closing. " + (closed > 0 ? "Closed it" : "It's gone now") + ", opened Roblox again" + (g.Link != "" ? " with the same link" : "")); // never the link itself: it's private
    }

    static List<Process> Copies() { int here = Process.GetCurrentProcess().SessionId; return Process.GetProcessesByName(Name).Where(p => { try { return p.SessionId == here && !p.HasExited; } catch (InvalidOperationException) { return false; } catch { return true; } }).ToList(); }
    static bool Before(Process p, DateTime t) { try { return p.StartTime < t.AddSeconds(-2); } catch { return false; } } // not sure = not an old copy
    static bool HasWindow(int id)
    {
        bool any = false; EnumWindows((w, x) => { uint of; GetWindowThreadProcessId(w, out of); if (of == id && IsWindowVisible(w)) { any = true; return false; } return true; }, IntPtr.Zero); return any;
    }
    // What the newest start was asked to open. A failed one only lives for a moment, so this is asked right when its log file appears
    static string LinkOf(DateTime at)
    {
        for (int i = 0; i < 20; i++)
        {
            foreach (var p in Process.GetProcessesByName(Name).Where(p => !Before(p, at)).OrderByDescending(p => { try { return p.StartTime; } catch { return DateTime.MinValue; } }))
            { var m = Regex.Match(CommandLine(p.Id), @"\broblox(-player)?:[^\s""]+", RegexOptions.IgnoreCase); if (m.Success) return m.Value; }
            Thread.Sleep(15);
        }
        return "";
    }
    static string CommandLine(int id)
    {
        IntPtr h = OpenProcess(0x1000, false, id), mem = IntPtr.Zero; if (h == IntPtr.Zero) return ""; // 0x1000 = only its basic facts, nothing of what's in it
        try
        {
            int size; NtQueryInformationProcess(h, 60, IntPtr.Zero, 0, out size); if (size <= 0 || size > 1 << 20) return "";
            mem = Marshal.AllocHGlobal(size); if (NtQueryInformationProcess(h, 60, mem, size, out size) != 0) return "";
            int len = Marshal.ReadInt16(mem) & 0xffff; IntPtr text = Marshal.ReadIntPtr(mem, IntPtr.Size); return text == IntPtr.Zero ? "" : Marshal.PtrToStringUni(text, len / 2);
        }
        finally { if (mem != IntPtr.Zero) Marshal.FreeHGlobal(mem); CloseHandle(h); }
    }
    delegate bool Each(IntPtr window, IntPtr x);
    [DllImport("user32.dll")] static extern bool EnumWindows(Each each, IntPtr x);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr window, out uint id);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr window);
    [DllImport("kernel32.dll")] static extern IntPtr OpenProcess(uint how, bool inherit, int id);
    [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
    [DllImport("ntdll.dll")] static extern int NtQueryInformationProcess(IntPtr h, int what, IntPtr into, int size, out int needed);
}
