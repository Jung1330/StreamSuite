using System.Runtime.InteropServices;
using System.Runtime.InteropServices.ComTypes;
using System.Text;
using System.Text.RegularExpressions;
using StreamGuard.Core.Models;
using StreamGuard.Core.Security;

namespace StreamGuard.Core.Scanners;

public sealed partial class StartupShortcutScanner : IPersistenceScanner
{
    public string DisplayName => "Başlangıç Klasörleri & Tarayıcı Kısayolları";
    public PersistenceCategory Category => PersistenceCategory.StartupShortcut;

    private static readonly HashSet<string> ScriptExtensions = new(StringComparer.OrdinalIgnoreCase)
    {
        ".bat", ".cmd", ".vbs", ".vbe", ".ps1", ".js", ".jse", ".hta", ".wsf"
    };

    public Task<ScannerOutput> ScanAsync(CancellationToken ct = default)
    {
        return Task.Run(() =>
        {
            var output = new ScannerOutput();

            // 1. User & Common Startup Folders
            var startupFolders = new (string Path, string SubCat, bool NeedsAdmin)[]
            {
                (Environment.GetFolderPath(Environment.SpecialFolder.Startup), "Kullanıcı Startup", false),
                (Environment.GetFolderPath(Environment.SpecialFolder.CommonStartup), "Genel Startup", true)
            };

            foreach (var (dir, subCat, needsAdmin) in startupFolders)
            {
                ct.ThrowIfCancellationRequested();
                if (string.IsNullOrWhiteSpace(dir) || !Directory.Exists(dir)) continue;

                foreach (var file in SafeEnumerateFiles(dir, "*", SearchOption.TopDirectoryOnly))
                {
                    var name = Path.GetFileName(file);
                    if (name.Equals("desktop.ini", StringComparison.OrdinalIgnoreCase)) continue;

                    var fi = new FileInfo(file);
                    var ext = fi.Extension;

                    if (ext.Equals(".lnk", StringComparison.OrdinalIgnoreCase))
                    {
                        var lnk = ReadShortcut(file);
                        var target = PrivilegeHelper.ResolveExecutablePath(lnk.TargetPath);
                        var cmd = string.IsNullOrWhiteSpace(lnk.Arguments) ? target : $"\"{target}\" {lnk.Arguments}";

                        output.Items.Add(new PersistenceItem
                        {
                            Id = $"STARTUP|{file}",
                            Category = PersistenceCategory.StartupShortcut,
                            SubCategory = subCat,
                            Name = name,
                            Location = dir,
                            Command = cmd,
                            TargetPath = target,
                            Arguments = lnk.Arguments,
                            CreatedUtc = fi.CreationTimeUtc,
                            ModifiedUtc = fi.LastWriteTimeUtc,
                            CanQuarantine = true,
                            RequiresAdminToClean = needsAdmin,
                            Metadata = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase)
                            {
                                ["FilePath"] = file,
                                ["LnkPath"] = file,
                                ["LnkTarget"] = lnk.TargetPath,
                                ["LnkArgs"] = lnk.Arguments,
                                ["LnkWorkDir"] = lnk.WorkingDirectory,
                                ["IsStartupItem"] = "True"
                            }
                        });
                    }
                    else
                    {
                        var preview = ScriptExtensions.Contains(ext) ? ReadScriptPreview(file) : string.Empty;
                        output.Items.Add(new PersistenceItem
                        {
                            Id = $"STARTUP|{file}",
                            Category = PersistenceCategory.StartupShortcut,
                            SubCategory = subCat,
                            Name = name,
                            Location = dir,
                            Command = string.IsNullOrWhiteSpace(preview) ? file : $"{file}  [{preview}]",
                            TargetPath = file,
                            CreatedUtc = fi.CreationTimeUtc,
                            ModifiedUtc = fi.LastWriteTimeUtc,
                            CanQuarantine = true,
                            RequiresAdminToClean = needsAdmin,
                            Metadata = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase)
                            {
                                ["FilePath"] = file,
                                ["ScriptPreview"] = preview,
                                ["IsStartupItem"] = "True"
                            }
                        });
                    }
                }
            }

            // 2. Desktop, Public Desktop, Taskbar, and Start Menu shortcuts (browser hijacks or suspicious LNKs)
            var shortcutRoots = new (string Path, string Label, bool NeedsAdmin)[]
            {
                (Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory), "Masaüstü Kısayol", false),
                (Environment.GetFolderPath(Environment.SpecialFolder.CommonDesktopDirectory), "Genel Masaüstü Kısayol", true),
                (Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), @"Microsoft\Internet Explorer\Quick Launch\User Pinned\TaskBar"), "Görev Çubuğu Kısayol", false),
                (Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), @"Microsoft\Windows\Start Menu\Programs"), "Başlat Menüsü Kısayol", false),
                (Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData), @"Microsoft\Windows\Start Menu\Programs"), "Genel Başlat Kısayol", true)
            };

            foreach (var (root, label, needsAdmin) in shortcutRoots)
            {
                ct.ThrowIfCancellationRequested();
                if (string.IsNullOrWhiteSpace(root) || !Directory.Exists(root)) continue;

                foreach (var lnkFile in SafeEnumerateFiles(root, "*.lnk", SearchOption.AllDirectories))
                {
                    ct.ThrowIfCancellationRequested();
                    var lnk = ReadShortcut(lnkFile);
                    if (string.IsNullOrWhiteSpace(lnk.TargetPath)) continue;

                    bool isBrowser = BrowserLnkRegex().IsMatch(lnk.TargetPath) || BrowserLnkRegex().IsMatch(Path.GetFileName(lnkFile));
                    bool isSuspiciousArgs = SuspiciousLnkArgsRegex().IsMatch(lnk.Arguments);
                    bool isSuspiciousTarget = SuspiciousLnkTargetRegex().IsMatch(lnk.TargetPath) &&
                        !lnkFile.Contains("Visual Studio", StringComparison.OrdinalIgnoreCase) &&
                        !lnkFile.Contains("Node.js", StringComparison.OrdinalIgnoreCase) &&
                        !lnkFile.Contains("System Tools", StringComparison.OrdinalIgnoreCase) &&
                        !lnkFile.Contains("Windows PowerShell", StringComparison.OrdinalIgnoreCase);

                    if (!isBrowser && !isSuspiciousArgs && !isSuspiciousTarget)
                        continue;

                    var fi = new FileInfo(lnkFile);
                    var resolvedTarget = PrivilegeHelper.ResolveExecutablePath(lnk.TargetPath);
                    var cmd = string.IsNullOrWhiteSpace(lnk.Arguments) ? resolvedTarget : $"\"{resolvedTarget}\" {lnk.Arguments}";

                    output.Items.Add(new PersistenceItem
                    {
                        Id = $"LNK|{lnkFile}",
                        Category = PersistenceCategory.StartupShortcut,
                        SubCategory = isBrowser ? $"{label} (Tarayıcı)" : label,
                        Name = Path.GetFileName(lnkFile),
                        Location = Path.GetDirectoryName(lnkFile) ?? root,
                        Command = cmd,
                        TargetPath = resolvedTarget,
                        Arguments = lnk.Arguments,
                        CreatedUtc = fi.CreationTimeUtc,
                        ModifiedUtc = fi.LastWriteTimeUtc,
                        CanQuarantine = isSuspiciousArgs || isSuspiciousTarget,
                        RequiresAdminToClean = needsAdmin,
                        Metadata = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase)
                        {
                            ["LnkPath"] = lnkFile,
                            ["LnkTarget"] = lnk.TargetPath,
                            ["LnkArgs"] = lnk.Arguments,
                            ["LnkWorkDir"] = lnk.WorkingDirectory,
                            ["IsBrowserShortcut"] = isBrowser.ToString(),
                            ["ShortcutCleanMode"] = (isBrowser && isSuspiciousArgs) ? "StripArgs" : "QuarantineFile"
                        }
                    });
                }
            }

            return output;
        }, ct);
    }

    public sealed record ShortcutInfo(string TargetPath, string Arguments, string WorkingDirectory);

    public static ShortcutInfo ReadShortcut(string lnkPath)
    {
        IShellLinkW? link = null;
        try
        {
            link = (IShellLinkW)new ShellLink();
            ((IPersistFile)link).Load(lnkPath, 0);

            var targetSb = new StringBuilder(1024);
            link.GetPath(targetSb, targetSb.Capacity, IntPtr.Zero, 0);

            var argsSb = new StringBuilder(2048);
            link.GetArguments(argsSb, argsSb.Capacity);

            var wdSb = new StringBuilder(1024);
            link.GetWorkingDirectory(wdSb, wdSb.Capacity);

            return new ShortcutInfo(
                targetSb.ToString().Trim(),
                argsSb.ToString().Trim(),
                wdSb.ToString().Trim());
        }
        catch
        {
            return new ShortcutInfo(string.Empty, string.Empty, string.Empty);
        }
        finally
        {
            if (link is not null && Marshal.IsComObject(link))
                Marshal.ReleaseComObject(link);
        }
    }

    public static bool RewriteShortcutArguments(string lnkPath, string newArguments)
    {
        IShellLinkW? link = null;
        try
        {
            link = (IShellLinkW)new ShellLink();
            var persist = (IPersistFile)link;
            persist.Load(lnkPath, 0);
            link.SetArguments(newArguments);
            persist.Save(lnkPath, true);
            return true;
        }
        catch
        {
            return false;
        }
        finally
        {
            if (link is not null && Marshal.IsComObject(link))
                Marshal.ReleaseComObject(link);
        }
    }

    private static string ReadScriptPreview(string path)
    {
        try
        {
            var text = File.ReadAllText(path);
            var collapsed = Regex.Replace(text, @"\s+", " ").Trim();
            return collapsed.Length > 240 ? collapsed[..240] + "..." : collapsed;
        }
        catch
        {
            return string.Empty;
        }
    }

    private static IEnumerable<string> SafeEnumerateFiles(string root, string pattern, SearchOption option)
    {
        var results = new List<string>();
        var stack = new Stack<string>();
        stack.Push(root);

        while (stack.Count > 0)
        {
            var current = stack.Pop();
            try
            {
                results.AddRange(Directory.GetFiles(current, pattern));
                if (option == SearchOption.AllDirectories)
                {
                    foreach (var sub in Directory.GetDirectories(current))
                    {
                        var attrs = File.GetAttributes(sub);
                        if ((attrs & FileAttributes.ReparsePoint) == 0)
                            stack.Push(sub);
                    }
                }
            }
            catch { /* ignore inaccessible dir */ }
        }
        return results;
    }

    [GeneratedRegex(@"chrome|msedge|vivaldi|firefox|floorp|brave|opera|yandex|waterfox|iexplore", RegexOptions.IgnoreCase)]
    private static partial Regex BrowserLnkRegex();

    [GeneratedRegex(@"https?://|www\.|--load-extension|--proxy-server|cmd\.exe|powershell|mshta|wscript", RegexOptions.IgnoreCase)]
    private static partial Regex SuspiciousLnkArgsRegex();

    [GeneratedRegex(@"(cmd|powershell|pwsh|wscript|cscript|mshta|regsvr32|rundll32)\.exe$", RegexOptions.IgnoreCase)]
    private static partial Regex SuspiciousLnkTargetRegex();

    #region IShellLinkW COM Interop
    [ComImport, Guid("00021401-0000-0000-C000-000000000046")]
    private class ShellLink { }

    [ComImport, InterfaceType(ComInterfaceType.InterfaceIsIUnknown), Guid("000214F9-0000-0000-C000-000000000046")]
    private interface IShellLinkW
    {
        void GetPath([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder pszFile, int cchMaxPath, IntPtr pfd, uint fFlags);
        void GetIDList(out IntPtr ppidl);
        void SetIDList(IntPtr pidl);
        void GetDescription([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder pszName, int cchMaxName);
        void SetDescription([MarshalAs(UnmanagedType.LPWStr)] string pszName);
        void GetWorkingDirectory([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder pszDir, int cchMaxPath);
        void SetWorkingDirectory([MarshalAs(UnmanagedType.LPWStr)] string pszDir);
        void GetArguments([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder pszArgs, int cchMaxPath);
        void SetArguments([MarshalAs(UnmanagedType.LPWStr)] string pszArgs);
        void GetHotkey(out short pwHotkey);
        void SetHotkey(short wHotkey);
        void GetShowCmd(out int piShowCmd);
        void SetShowCmd(int iShowCmd);
        void GetIconLocation([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder pszIconPath, int cchIconPath, out int piIcon);
        void SetIconLocation([MarshalAs(UnmanagedType.LPWStr)] string pszIconPath, int iIcon);
        void SetRelativePath([MarshalAs(UnmanagedType.LPWStr)] string pszPathRel, uint dwReserved);
        void Resolve(IntPtr hwnd, uint fFlags);
        void SetPath([MarshalAs(UnmanagedType.LPWStr)] string pszFile);
    }
    #endregion
}
