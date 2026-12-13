using System.Diagnostics;
using System.Security.Principal;

namespace StreamGuard.Core.Security;

public static class PrivilegeHelper
{
    public static string AppDataRoot
    {
        get
        {
            var dir = Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                "StreamGuard");
            Directory.CreateDirectory(dir);
            return dir;
        }
    }

    public static bool IsElevated()
    {
        try
        {
            using var identity = WindowsIdentity.GetCurrent();
            var principal = new WindowsPrincipal(identity);
            return principal.IsInRole(WindowsBuiltInRole.Administrator);
        }
        catch
        {
            return false;
        }
    }

    public static bool TryRestartElevated(string? extraArgs = null)
    {
        try
        {
            var exePath = Environment.ProcessPath;
            if (string.IsNullOrWhiteSpace(exePath)) return false;

            var psi = new ProcessStartInfo
            {
                FileName = exePath,
                Arguments = extraArgs ?? string.Empty,
                UseShellExecute = true,
                Verb = "runas"
            };
            Process.Start(psi);
            return true;
        }
        catch
        {
            return false;
        }
    }

    public static (string TargetPath, string Arguments) ParseCommandLine(string? rawCommand)
    {
        if (string.IsNullOrWhiteSpace(rawCommand))
            return (string.Empty, string.Empty);

        var trimmed = rawCommand.Trim();
        string rawTarget;
        string args;

        if (trimmed.StartsWith('"'))
        {
            var closing = trimmed.IndexOf('"', 1);
            if (closing > 1)
            {
                rawTarget = trimmed[1..closing];
                args = closing + 1 < trimmed.Length ? trimmed[(closing + 1)..].Trim() : string.Empty;
            }
            else
            {
                rawTarget = trimmed.Trim('"');
                args = string.Empty;
            }
        }
        else
        {
            // Try progressively longer prefixes for unquoted paths with spaces (e.g. C:\Program Files\...)
            rawTarget = string.Empty;
            args = string.Empty;
            var expanded = Environment.ExpandEnvironmentVariables(trimmed);

            var found = false;
            var idx = 0;
            while (idx < expanded.Length)
            {
                var nextSpace = expanded.IndexOf(' ', idx);
                var candidate = nextSpace == -1 ? expanded : expanded[..nextSpace];
                if (LooksLikeExecutable(candidate) && File.Exists(candidate))
                {
                    rawTarget = candidate;
                    args = nextSpace == -1 ? string.Empty : expanded[(nextSpace + 1)..].Trim();
                    found = true;
                    break;
                }
                if (nextSpace == -1) break;
                idx = nextSpace + 1;
            }

            if (!found)
            {
                var firstSpace = trimmed.IndexOf(' ');
                if (firstSpace == -1)
                {
                    rawTarget = trimmed;
                    args = string.Empty;
                }
                else
                {
                    rawTarget = trimmed[..firstSpace];
                    args = trimmed[(firstSpace + 1)..].Trim();
                }
            }
        }

        var resolved = ResolveExecutablePath(rawTarget);
        return (resolved, args);
    }

    public static string ResolveExecutablePath(string? rawPath)
    {
        if (string.IsNullOrWhiteSpace(rawPath)) return string.Empty;
        var clean = Environment.ExpandEnvironmentVariables(rawPath.Trim().Trim('"'));

        // Handle \??\ or \SystemRoot\ NT paths
        if (clean.StartsWith(@"\??\", StringComparison.OrdinalIgnoreCase))
            clean = clean[4..];
        else if (clean.StartsWith(@"\SystemRoot\", StringComparison.OrdinalIgnoreCase))
            clean = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Windows), clean[12..]);

        if (File.Exists(clean)) return clean;

        // Try system directories for bare executable names like cmd.exe, rundll32.exe, powershell.exe
        if (!clean.Contains('\\') && !clean.Contains('/'))
        {
            var candidates = new List<string> { clean };
            if (!clean.Contains('.')) candidates.Add(clean + ".exe");

            var searchDirs = new[]
            {
                Environment.SystemDirectory,
                Environment.GetFolderPath(Environment.SpecialFolder.Windows),
                Path.Combine(Environment.SystemDirectory, "WindowsPowerShell", "v1.0")
            };

            foreach (var dir in searchDirs)
            {
                foreach (var c in candidates)
                {
                    var full = Path.Combine(dir, c);
                    if (File.Exists(full)) return full;
                }
            }
        }

        return clean;
    }

    private static bool LooksLikeExecutable(string path)
    {
        var ext = Path.GetExtension(path);
        return ext.Equals(".exe", StringComparison.OrdinalIgnoreCase)
            || ext.Equals(".bat", StringComparison.OrdinalIgnoreCase)
            || ext.Equals(".cmd", StringComparison.OrdinalIgnoreCase)
            || ext.Equals(".vbs", StringComparison.OrdinalIgnoreCase)
            || ext.Equals(".ps1", StringComparison.OrdinalIgnoreCase)
            || ext.Equals(".dll", StringComparison.OrdinalIgnoreCase)
            || ext.Equals(".com", StringComparison.OrdinalIgnoreCase)
            || ext.Equals(".scr", StringComparison.OrdinalIgnoreCase)
            || ext.Equals(".msc", StringComparison.OrdinalIgnoreCase);
    }
}
