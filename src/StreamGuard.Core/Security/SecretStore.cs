using System.Security.Cryptography;
using System.Text;

namespace StreamGuard.Core.Security;

public static class SecretStore
{
    private static readonly byte[] Entropy = "StreamGuard.DPAPI.v1"u8.ToArray();

    private static string KeyFilePath => Path.Combine(PrivilegeHelper.AppDataRoot, "vt_api.dpapi");

    public static void SaveVirusTotalApiKey(string? apiKey)
    {
        if (string.IsNullOrWhiteSpace(apiKey))
        {
            if (File.Exists(KeyFilePath)) File.Delete(KeyFilePath);
            return;
        }

        var plain = Encoding.UTF8.GetBytes(apiKey.Trim());
        var encrypted = ProtectedData.Protect(plain, Entropy, DataProtectionScope.CurrentUser);
        File.WriteAllBytes(KeyFilePath, encrypted);
    }

    public static string LoadVirusTotalApiKey()
    {
        try
        {
            if (!File.Exists(KeyFilePath)) return string.Empty;
            var encrypted = File.ReadAllBytes(KeyFilePath);
            var plain = ProtectedData.Unprotect(encrypted, Entropy, DataProtectionScope.CurrentUser);
            return Encoding.UTF8.GetString(plain).Trim();
        }
        catch
        {
            return string.Empty;
        }
    }

    public static bool HasVirusTotalApiKey() => !string.IsNullOrWhiteSpace(LoadVirusTotalApiKey());
}
