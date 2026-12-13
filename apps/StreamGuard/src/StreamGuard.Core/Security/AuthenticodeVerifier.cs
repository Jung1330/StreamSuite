using System.Collections.Concurrent;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Security.Cryptography.X509Certificates;
using StreamGuard.Core.Models;

namespace StreamGuard.Core.Security;

public sealed class AuthenticodeVerifier
{
    private readonly ConcurrentDictionary<string, SignatureInfo> _cache = new(StringComparer.OrdinalIgnoreCase);

    public SignatureInfo Verify(string? filePath, bool computeHash = true)
    {
        if (string.IsNullOrWhiteSpace(filePath))
            return new SignatureInfo { Status = SignatureStatus.NotApplicable };

        var resolved = PrivilegeHelper.ResolveExecutablePath(filePath);
        if (!File.Exists(resolved))
            return new SignatureInfo { Status = SignatureStatus.FileMissing };

        if (_cache.TryGetValue(resolved, out var cached))
        {
            if (!computeHash || !string.IsNullOrEmpty(cached.Sha256))
                return Clone(cached);
        }

        var info = VerifyInternal(resolved, computeHash);
        _cache[resolved] = info;
        return Clone(info);
    }

    public static string ComputeSha256(string filePath)
    {
        try
        {
            using var fs = new FileStream(filePath, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete);
            var hash = SHA256.HashData(fs);
            return Convert.ToHexString(hash).ToLowerInvariant();
        }
        catch
        {
            return string.Empty;
        }
    }

    private static SignatureInfo VerifyInternal(string filePath, bool computeHash)
    {
        var result = new SignatureInfo
        {
            Sha256 = computeHash ? ComputeSha256(filePath) : string.Empty
        };

        // 1. Check embedded Authenticode via WinVerifyTrust (offline, no network CRL stalls)
        var embeddedStatus = VerifyEmbeddedSignature(filePath);
        if (embeddedStatus == 0)
        {
            var signer = ExtractSignerName(filePath);
            result.SignerName = signer;
            result.Status = IsMicrosoftSigner(signer) ? SignatureStatus.SignedMicrosoft : SignatureStatus.SignedValid;
            return result;
        }

        // 2. Check Windows Catalog signature (.cat) for inbox system binaries like cmd.exe, explorer.exe, etc.
        if (VerifyCatalogSignature(filePath, out var catSigner))
        {
            result.SignerName = string.IsNullOrWhiteSpace(catSigner) ? "Microsoft Windows" : catSigner;
            result.Status = IsMicrosoftSigner(result.SignerName) ? SignatureStatus.SignedMicrosoft : SignatureStatus.SignedValid;
            return result;
        }

        // Distinguish unsigned vs tampered/invalid signature
        const uint TRUST_E_NOSIGNATURE = 0x800B0100;
        const uint TRUST_E_SUBJECT_FORM_UNKNOWN = 0x800B0003;
        const uint TRUST_E_PROVIDER_UNKNOWN = 0x800B0001;

        if (embeddedStatus is TRUST_E_NOSIGNATURE or TRUST_E_SUBJECT_FORM_UNKNOWN or TRUST_E_PROVIDER_UNKNOWN)
        {
            result.Status = SignatureStatus.Unsigned;
        }
        else
        {
            result.SignerName = ExtractSignerName(filePath);
            result.Status = SignatureStatus.InvalidSignature;
        }

        return result;
    }

    private static bool IsMicrosoftSigner(string signer)
    {
        if (string.IsNullOrWhiteSpace(signer)) return false;
        return signer.Contains("Microsoft", StringComparison.OrdinalIgnoreCase);
    }

    private static string ExtractSignerName(string filePath)
    {
        try
        {
#pragma warning disable SYSLIB0057
            using var cert = X509Certificate.CreateFromSignedFile(filePath);
#pragma warning restore SYSLIB0057
            using var cert2 = new X509Certificate2(cert);
            var cn = cert2.GetNameInfo(X509NameType.SimpleName, false);
            return !string.IsNullOrWhiteSpace(cn) ? cn : cert2.Subject;
        }
        catch
        {
            return string.Empty;
        }
    }

    private static uint VerifyEmbeddedSignature(string filePath)
    {
        var fileInfo = new WINTRUST_FILE_INFO
        {
            cbStruct = (uint)Marshal.SizeOf<WINTRUST_FILE_INFO>(),
            pcwszFilePath = filePath,
            hFile = IntPtr.Zero,
            pgKnownSubject = IntPtr.Zero
        };

        var fileInfoPtr = Marshal.AllocHGlobal(Marshal.SizeOf<WINTRUST_FILE_INFO>());
        try
        {
            Marshal.StructureToPtr(fileInfo, fileInfoPtr, false);
            var trustData = new WINTRUST_DATA
            {
                cbStruct = (uint)Marshal.SizeOf<WINTRUST_DATA>(),
                dwUIChoice = WTD_UI_NONE,
                fdwRevocationChecks = WTD_REVOKE_NONE,
                dwUnionChoice = WTD_CHOICE_FILE,
                pFile = fileInfoPtr,
                dwStateAction = WTD_STATEACTION_VERIFY,
                dwProvFlags = WTD_CACHE_ONLY_URL_RETRIEVAL | WTD_REVOCATION_CHECK_NONE
            };

            var action = WINTRUST_ACTION_GENERIC_VERIFY_V2;
            uint hr = WinVerifyTrust(IntPtr.Zero, ref action, ref trustData);

            // Clean up verification state handle
            trustData.dwStateAction = WTD_STATEACTION_CLOSE;
            WinVerifyTrust(IntPtr.Zero, ref action, ref trustData);

            return hr;
        }
        catch
        {
            return 0x800B0100;
        }
        finally
        {
            Marshal.FreeHGlobal(fileInfoPtr);
        }
    }

    private static bool VerifyCatalogSignature(string filePath, out string signerName)
    {
        signerName = string.Empty;
        IntPtr catAdmin = IntPtr.Zero;
        IntPtr catInfo = IntPtr.Zero;

        try
        {
            if (!CryptCATAdminAcquireContext2(out catAdmin, IntPtr.Zero, "SHA256", IntPtr.Zero, 0))
            {
                if (!CryptCATAdminAcquireContext(out catAdmin, IntPtr.Zero, 0))
                    return false;
            }

            using var fs = new FileStream(filePath, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete);
            uint hashSize = 0;
            CryptCATAdminCalcHashFromFileHandle2(catAdmin, fs.SafeFileHandle.DangerousGetHandle(), ref hashSize, null, 0);
            if (hashSize == 0)
            {
                CryptCATAdminCalcHashFromFileHandle(fs.SafeFileHandle.DangerousGetHandle(), ref hashSize, null, 0);
                if (hashSize == 0) return false;
            }

            var hashBytes = new byte[hashSize];
            if (!CryptCATAdminCalcHashFromFileHandle2(catAdmin, fs.SafeFileHandle.DangerousGetHandle(), ref hashSize, hashBytes, 0))
            {
                if (!CryptCATAdminCalcHashFromFileHandle(fs.SafeFileHandle.DangerousGetHandle(), ref hashSize, hashBytes, 0))
                    return false;
            }

            catInfo = CryptCATAdminEnumCatalogFromHash(catAdmin, hashBytes, hashSize, 0, IntPtr.Zero);
            if (catInfo == IntPtr.Zero) return false;

            var ci = new CATALOG_INFO { cbStruct = (uint)Marshal.SizeOf<CATALOG_INFO>() };
            if (!CryptCATCatalogInfoFromContext(catInfo, ref ci, 0) || string.IsNullOrWhiteSpace(ci.wszCatalogFile))
                return false;

            // Verify the catalog file itself
            var catVerify = VerifyEmbeddedSignature(ci.wszCatalogFile);
            if (catVerify == 0)
            {
                signerName = ExtractSignerName(ci.wszCatalogFile);
                return true;
            }

            return false;
        }
        catch
        {
            return false;
        }
        finally
        {
            if (catInfo != IntPtr.Zero && catAdmin != IntPtr.Zero)
                CryptCATAdminReleaseCatalogContext(catAdmin, catInfo, 0);
            if (catAdmin != IntPtr.Zero)
                CryptCATAdminReleaseContext(catAdmin, 0);
        }
    }

    private static SignatureInfo Clone(SignatureInfo s) => new()
    {
        Status = s.Status,
        SignerName = s.SignerName,
        Sha256 = s.Sha256
    };

    #region WinTrust & Catalog P/Invoke
    private static readonly Guid WINTRUST_ACTION_GENERIC_VERIFY_V2 = new("00AAC56B-CD44-11d0-8CC2-00C04FC295EE");
    private const uint WTD_UI_NONE = 2;
    private const uint WTD_REVOKE_NONE = 0;
    private const uint WTD_CHOICE_FILE = 1;
    private const uint WTD_STATEACTION_VERIFY = 1;
    private const uint WTD_STATEACTION_CLOSE = 2;
    private const uint WTD_REVOCATION_CHECK_NONE = 0x00000010;
    private const uint WTD_CACHE_ONLY_URL_RETRIEVAL = 0x00001000;

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    private struct WINTRUST_FILE_INFO
    {
        public uint cbStruct;
        public string pcwszFilePath;
        public IntPtr hFile;
        public IntPtr pgKnownSubject;
    }

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    private struct WINTRUST_DATA
    {
        public uint cbStruct;
        public IntPtr pPolicyCallbackData;
        public IntPtr pSIPClientData;
        public uint dwUIChoice;
        public uint fdwRevocationChecks;
        public uint dwUnionChoice;
        public IntPtr pFile;
        public uint dwStateAction;
        public IntPtr hWVTStateData;
        public string? pwszURLReference;
        public uint dwProvFlags;
        public uint dwUIContext;
        public IntPtr pSignatureSettings;
    }

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    private struct CATALOG_INFO
    {
        public uint cbStruct;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 260)]
        public string wszCatalogFile;
    }

    [DllImport("wintrust.dll", ExactSpelling = true, SetLastError = false, CharSet = CharSet.Unicode)]
    private static extern uint WinVerifyTrust(IntPtr hwnd, ref Guid pgActionID, ref WINTRUST_DATA pWVTData);

    [DllImport("wintrust.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern bool CryptCATAdminAcquireContext(out IntPtr phCatAdmin, IntPtr pgSubsystem, uint dwFlags);

    [DllImport("wintrust.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern bool CryptCATAdminAcquireContext2(out IntPtr phCatAdmin, IntPtr pgSubsystem, string pwszHashAlgorithm, IntPtr pStrongHashPolicy, uint dwFlags);

    [DllImport("wintrust.dll", SetLastError = true)]
    private static extern bool CryptCATAdminReleaseContext(IntPtr hCatAdmin, uint dwFlags);

    [DllImport("wintrust.dll", SetLastError = true)]
    private static extern bool CryptCATAdminCalcHashFromFileHandle(IntPtr hFile, ref uint pcbHash, byte[]? pbHash, uint dwFlags);

    [DllImport("wintrust.dll", SetLastError = true)]
    private static extern bool CryptCATAdminCalcHashFromFileHandle2(IntPtr hCatAdmin, IntPtr hFile, ref uint pcbHash, byte[]? pbHash, uint dwFlags);

    [DllImport("wintrust.dll", SetLastError = true)]
    private static extern IntPtr CryptCATAdminEnumCatalogFromHash(IntPtr hCatAdmin, byte[] pbHash, uint cbHash, uint dwFlags, IntPtr phPrevCatInfo);

    [DllImport("wintrust.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern bool CryptCATCatalogInfoFromContext(IntPtr hCatInfo, ref CATALOG_INFO psCatInfo, uint dwFlags);

    [DllImport("wintrust.dll", SetLastError = true)]
    private static extern bool CryptCATAdminReleaseCatalogContext(IntPtr hCatAdmin, IntPtr hCatInfo, uint dwFlags);
    #endregion
}
