using System;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Collections.Generic;
using System.Linq;
using System.Reflection;
using System.Security.Cryptography;
using System.Windows.Forms;
using Microsoft.Win32;

[assembly: AssemblyTitle("Orvyn Setup")]
[assembly: AssemblyProduct("Orvyn")]
[assembly: AssemblyVersion("0.2.0.0")]
internal static class Setup {
    const string RegistryPath = @"Software\Microsoft\Windows\CurrentVersion\Uninstall\OrvynDesktop";
    static readonly string InstallDir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Programs", "Orvyn");
    static readonly string MenuDir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Programs), "Orvyn");
    static readonly string DesktopLink = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory), "Orvyn.lnk");

    [STAThread]
    static int Main(string[] args) {
        Application.EnableVisualStyles();
        try {
#if UNINSTALLER
            if (Array.IndexOf(args, "--remove") < 0) {
                if (MessageBox.Show("Remove Orvyn Desktop from this account? Your theme preferences will be kept.", "Uninstall Orvyn", MessageBoxButtons.YesNo, MessageBoxIcon.Question) != DialogResult.Yes) return 0;
                string tempDir = Path.Combine(Path.GetTempPath(), "Orvyn-Uninstall-" + Guid.NewGuid().ToString("N"));
                Directory.CreateDirectory(tempDir);
                string tempExe = Path.Combine(tempDir, "Uninstall Orvyn.exe");
                File.Copy(Application.ExecutablePath, tempExe);
                Process.Start(new ProcessStartInfo(tempExe, "--remove " + Process.GetCurrentProcess().Id) { UseShellExecute = false });
                return 0;
            }
            if (args.Length == 2) {
                int parentId;
                if (int.TryParse(args[1], out parentId)) {
                    try {
                        using (Process parent = Process.GetProcessById(parentId)) {
                            if (string.Equals(parent.MainModule.FileName, Path.Combine(InstallDir, "Uninstall Orvyn.exe"), StringComparison.OrdinalIgnoreCase)) parent.WaitForExit(5000);
                        }
                    } catch (ArgumentException) { }
                }
            }
            EnsureClosed();
            RemoveLink(DesktopLink);
            RemoveLink(Path.Combine(MenuDir, "Orvyn.lnk"));
            RemoveLink(Path.Combine(MenuDir, "Uninstall Orvyn.lnk"));
            // Delete only the known application payload. Never recursively delete
            // the user's installation or preferences directory.
            var directories = new HashSet<string>();
            string manifestPath = Path.Combine(InstallDir, "installed-files.txt");
            if (File.Exists(manifestPath)) {
                foreach (string name in File.ReadAllLines(manifestPath)) {
                    string file = SafePath(InstallDir, name);
                    File.Delete(file);
                    string parent = Path.GetDirectoryName(file);
                    while (!string.Equals(parent, InstallDir, StringComparison.OrdinalIgnoreCase) && parent.Length > InstallDir.Length) {
                        directories.Add(parent);
                        parent = Path.GetDirectoryName(parent);
                    }
                }
            }
            foreach (string directory in directories.OrderByDescending(x => x.Length))
                if (Directory.Exists(directory) && Directory.GetFileSystemEntries(directory).Length == 0) Directory.Delete(directory);
            File.Delete(manifestPath);
            File.Delete(Path.Combine(InstallDir, "Uninstall Orvyn.exe"));
            if (Directory.Exists(InstallDir) && Directory.GetFileSystemEntries(InstallDir).Length == 0) Directory.Delete(InstallDir);
            if (Directory.Exists(MenuDir) && Directory.GetFileSystemEntries(MenuDir).Length == 0) Directory.Delete(MenuDir);
            Registry.CurrentUser.DeleteSubKeyTree(RegistryPath, false);
            MessageBox.Show("Orvyn Desktop has been removed.", "Orvyn", MessageBoxButtons.OK, MessageBoxIcon.Information);
#else
            // CI/build verification extracts resources only; it never installs,
            // changes registry entries, creates shortcuts, or launches the app.
            if (args.Length == 2 && args[0] == "--verify-payload") {
                Directory.CreateDirectory(args[1]);
                Extract(args[1]);
                return 0;
            }
            if (MessageBox.Show("Install Orvyn Desktop for this Windows account?\n\nOrvyn includes its computer-control runtime. No Python setup, companion download, or manual PC connection is needed. Internet is required for AI.\n\nScreen sharing and actions start only after you approve them in the app.", "Install Orvyn", MessageBoxButtons.OKCancel, MessageBoxIcon.Information) != DialogResult.OK) return 0;
            EnsureClosed();
            Directory.CreateDirectory(InstallDir);
            Extract(InstallDir);
            Directory.CreateDirectory(MenuDir);
            CreateLink(DesktopLink, "Orvyn.exe");
            CreateLink(Path.Combine(MenuDir, "Orvyn.lnk"), "Orvyn.exe");
            CreateLink(Path.Combine(MenuDir, "Uninstall Orvyn.lnk"), "Uninstall Orvyn.exe");
            using (RegistryKey key = Registry.CurrentUser.CreateSubKey(RegistryPath)) {
                key.SetValue("DisplayName", "Orvyn Desktop");
                key.SetValue("DisplayVersion", "0.2.0");
                key.SetValue("Publisher", "Orvyn");
                key.SetValue("InstallLocation", InstallDir);
                key.SetValue("DisplayIcon", Path.Combine(InstallDir, "Orvyn.exe"));
                key.SetValue("UninstallString", "\"" + Path.Combine(InstallDir, "Uninstall Orvyn.exe") + "\"");
                key.SetValue("NoModify", 1, RegistryValueKind.DWord);
                key.SetValue("NoRepair", 1, RegistryValueKind.DWord);
                key.SetValue("EstimatedSize", (int)(Directory.EnumerateFiles(InstallDir, "*", SearchOption.AllDirectories).Sum(x => new FileInfo(x).Length) / 1024), RegistryValueKind.DWord);
            }
            if (MessageBox.Show("Orvyn is installed. Open it now?", "Orvyn", MessageBoxButtons.YesNo, MessageBoxIcon.Information) == DialogResult.Yes)
                Process.Start(new ProcessStartInfo(Path.Combine(InstallDir, "Orvyn.exe")) { UseShellExecute = true });
#endif
            return 0;
        } catch (Exception error) {
            MessageBox.Show(error.Message, "Orvyn setup", MessageBoxButtons.OK, MessageBoxIcon.Error);
            return 1;
        }
    }

    static void EnsureClosed() {
        foreach (Process process in Process.GetProcessesByName("Orvyn")) {
            try {
                if (string.Equals(process.MainModule.FileName, Path.Combine(InstallDir, "Orvyn.exe"), StringComparison.OrdinalIgnoreCase))
                    throw new InvalidOperationException("Close Orvyn before installing or removing it, then run setup again.");
            } catch (System.ComponentModel.Win32Exception) { }
        }
    }

    static void CreateLink(string path, string file) {
        Type shellType = Type.GetTypeFromProgID("WScript.Shell");
        dynamic shell = Activator.CreateInstance(shellType);
        dynamic link = shell.CreateShortcut(path);
        link.TargetPath = Path.Combine(InstallDir, file);
        link.WorkingDirectory = InstallDir;
        link.Description = "Orvyn Windows support";
        link.IconLocation = Path.Combine(InstallDir, "Orvyn.exe") + ",0";
        link.Save();
    }

    static void RemoveLink(string path) {
        if (!File.Exists(path)) return;
        Type shellType = Type.GetTypeFromProgID("WScript.Shell");
        dynamic shell = Activator.CreateInstance(shellType);
        dynamic link = shell.CreateShortcut(path);
        string target = Path.GetFullPath((string)link.TargetPath);
        if (string.Equals(target, Path.Combine(InstallDir, "Orvyn.exe"), StringComparison.OrdinalIgnoreCase) ||
            string.Equals(target, Path.Combine(InstallDir, "Uninstall Orvyn.exe"), StringComparison.OrdinalIgnoreCase)) File.Delete(path);
    }

    static string SafePath(string folder, string name) {
        string output = Path.GetFullPath(Path.Combine(folder, name));
        if (!output.StartsWith(Path.GetFullPath(folder) + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase))
            throw new InvalidDataException("Invalid application package path.");
        return output;
    }

#if !UNINSTALLER
    static void Extract(string folder) {
        string manifest = Path.Combine(folder, "installed-files.txt");
        string[] previous = File.Exists(manifest) ? File.ReadAllLines(manifest) : new string[0];
        var files = new List<string>();
        using (Stream resource = Assembly.GetExecutingAssembly().GetManifestResourceStream("payload.zip"))
        using (var zip = new ZipArchive(resource, ZipArchiveMode.Read)) {
            foreach (ZipArchiveEntry entry in zip.Entries) {
                string output = SafePath(folder, entry.FullName);
                Directory.CreateDirectory(Path.GetDirectoryName(output));
                using (Stream input = entry.Open()) WritePayload(input, output);
                files.Add(entry.FullName);
            }
        }
        using (Stream input = Assembly.GetExecutingAssembly().GetManifestResourceStream("Uninstall.exe"))
            WritePayload(input, Path.Combine(folder, "Uninstall Orvyn.exe"));
        var installed = new HashSet<string>(files.Select(name => SafePath(folder, name)), StringComparer.OrdinalIgnoreCase);
        foreach (string name in previous.Where(name => !string.IsNullOrWhiteSpace(name))) {
            string oldFile = SafePath(folder, name);
            if (!installed.Contains(oldFile) && File.Exists(oldFile)) File.Delete(oldFile);
        }
        File.WriteAllLines(manifest, files);
    }

    static void WritePayload(Stream input, string output) {
        string stage = output + ".new";
        using (FileStream destination = File.Create(stage)) input.CopyTo(destination);
        if (File.Exists(output)) File.Replace(stage, output, null);
        else File.Move(stage, output);
    }
#endif
}
