// Run: node build.js <owner/repo> <out.exe> [version] - makes the Roblarx app with the C# compiler that comes with Windows.
const fs = require("fs"), path = require("path"), os = require("os"), { execFileSync } = require("child_process");
const [repo, out] = process.argv.slice(2), icons = path.join(__dirname, "..", "..", "roblox-extension", "icons"), net = "C:/Windows/Microsoft.NET/Framework64/v4.0.30319";
const key = JSON.parse(fs.readFileSync(path.join(icons, "..", "manifest.json"), "utf8")).key, version = process.argv[4] || fs.readFileSync(path.join(__dirname, "version.txt"), "utf8").trim(); // a 3rd word: another version (tests only)
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "roblarx-build-"));
// The icon: our sticker R in every size
const pics = [16, 32, 48, 128, 256].map(n => ({ n, data: fs.readFileSync(n === 256 ? path.join(__dirname, "icon256.png") : path.join(icons, `icon${n}.png`)) }));
const head = Buffer.alloc(6 + 16 * pics.length); head.writeUInt16LE(1, 2); head.writeUInt16LE(pics.length, 4);
let at = head.length;
pics.forEach((p, i) => { const o = 6 + 16 * i; head[o] = head[o + 1] = p.n % 256; head.writeUInt16LE(1, o + 4); head.writeUInt16LE(32, o + 6); head.writeUInt32LE(p.data.length, o + 8); head.writeUInt32LE(at, o + 12); at += p.data.length; });
fs.writeFileSync(path.join(tmp, "icon.ico"), Buffer.concat([head, ...pics.map(p => p.data)]));
fs.writeFileSync(path.join(tmp, "Build.cs"), `using System.Reflection;
[assembly: AssemblyTitle("Roblarx")] [assembly: AssemblyProduct("Roblarx")] [assembly: AssemblyCompany("Roblarx")] [assembly: AssemblyDescription("Installs Roblarx and keeps it up to date")] [assembly: AssemblyVersion("${version}")] [assembly: AssemblyFileVersion("${version}")]
static class Build { public const string Repo = "${repo}", Key = "${key}", AppVersion = "${version}", ExtensionId = "fodiogmoifkkibmfgncojodknnpfobdo"; }`);
try {
    execFileSync(`${net}/csc.exe`, ["/nologo", "/target:winexe", "/optimize+", "/debug-", "/platform:anycpu", `/out:${out}`, `/win32icon:${path.join(tmp, "icon.ico")}`, `/win32manifest:${path.join(__dirname, "app.manifest")}`,
        ...["PresentationFramework", "PresentationCore", "WindowsBase"].map(d => `/r:${net}/WPF/${d}.dll`), ...["System.Xaml", "System.Web.Extensions", "System.IO.Compression", "System.Core", "System.Security", "System.Windows.Forms", "System.Drawing", "System.Management", "System.Runtime", "System.Runtime.InteropServices.WindowsRuntime"].map(d => `/r:${net}/${d}.dll`),
        ...["Windows.UI", "Windows.Data", "Windows.Foundation"].map(d => `/r:${process.env.windir || "C:/Windows"}/System32/WinMetadata/${d}.winmd`), // Windows' own notifications
        `/resource:${path.join(icons, "..", "core", "patch-notes.json")},patch-notes.json`,
        path.join(__dirname, "Core.cs"), path.join(__dirname, "App.cs"), path.join(__dirname, "Helper.cs"), path.join(__dirname, "Tray.cs"), path.join(__dirname, "Starter.cs"), path.join(tmp, "Build.cs")], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
    console.log(`built ${path.basename(out)} ${version}, ${Math.round(fs.statSync(out).size / 1024)} KB`);
} catch (e) { console.log(String(e.stdout || e.message).split(/\r?\n/).filter(l => /error/.test(l)).map(l => l.replace(/^.*[\\/]/, "")).slice(0, 12).join("\n")); process.exitCode = 1; }
fs.rmSync(tmp, { recursive: true, force: true });
