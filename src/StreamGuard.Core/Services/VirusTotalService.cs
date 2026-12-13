using System.Collections.Concurrent;
using System.Net;
using System.Text.Json;
using StreamGuard.Core.Models;
using StreamGuard.Core.Security;

namespace StreamGuard.Core.Services;

public sealed class VirusTotalService
{
    private static readonly HttpClient Http = new() { Timeout = TimeSpan.FromSeconds(15) };
    private readonly ConcurrentDictionary<string, VirusTotalResult> _cache = new(StringComparer.OrdinalIgnoreCase);

    public async Task<VirusTotalResult> QueryHashAsync(string sha256, CancellationToken ct = default)
    {
        if (string.IsNullOrWhiteSpace(sha256))
            return new VirusTotalResult { ErrorMessage = "Bu kayıt için hesaplanabilir bir dosya SHA-256 özeti yok." };

        var cleanHash = sha256.Trim().ToLowerInvariant();
        if (_cache.TryGetValue(cleanHash, out var cached))
            return cached;

        var apiKey = SecretStore.LoadVirusTotalApiKey();
        if (string.IsNullOrWhiteSpace(apiKey))
        {
            return new VirusTotalResult
            {
                Sha256 = cleanHash,
                ErrorMessage = "Ayarlar sekmesinden kendi ücretsiz VirusTotal API anahtarınızı girebilir veya 'Tarayıcıda Aç' ile doğrudan inceleyebilirsiniz."
            };
        }

        try
        {
            using var req = new HttpRequestMessage(HttpMethod.Get, $"https://www.virustotal.com/api/v3/files/{cleanHash}");
            req.Headers.Add("x-apikey", apiKey);

            using var resp = await Http.SendAsync(req, ct).ConfigureAwait(false);
            if (resp.StatusCode == HttpStatusCode.NotFound)
            {
                var notFound = new VirusTotalResult { Sha256 = cleanHash, Found = false };
                _cache[cleanHash] = notFound;
                return notFound;
            }

            if (resp.StatusCode == HttpStatusCode.Unauthorized)
            {
                return new VirusTotalResult { Sha256 = cleanHash, ErrorMessage = "VirusTotal API anahtarı geçersiz (401 Unauthorized)." };
            }

            if ((int)resp.StatusCode == 429)
            {
                return new VirusTotalResult { Sha256 = cleanHash, ErrorMessage = "VirusTotal ücretsiz API hız sınırına ulaşıldı (dakikada 4 istek). Biraz bekleyip tekrar deneyin." };
            }

            resp.EnsureSuccessStatusCode();
            var json = await resp.Content.ReadAsStringAsync(ct).ConfigureAwait(false);
            using var doc = JsonDocument.Parse(json);

            var attrs = doc.RootElement.GetProperty("data").GetProperty("attributes");
            var stats = attrs.GetProperty("last_analysis_stats");

            var result = new VirusTotalResult
            {
                Sha256 = cleanHash,
                Found = true,
                Malicious = stats.TryGetProperty("malicious", out var m) ? m.GetInt32() : 0,
                Suspicious = stats.TryGetProperty("suspicious", out var s) ? s.GetInt32() : 0,
                Harmless = stats.TryGetProperty("harmless", out var h) ? h.GetInt32() : 0,
                Undetected = stats.TryGetProperty("undetected", out var u) ? u.GetInt32() : 0,
                MeaningfulName = attrs.TryGetProperty("meaningful_name", out var mn) ? (mn.GetString() ?? string.Empty) : string.Empty,
                QueriedAtUtc = DateTime.UtcNow
            };

            _cache[cleanHash] = result;
            return result;
        }
        catch (Exception ex)
        {
            return new VirusTotalResult
            {
                Sha256 = cleanHash,
                ErrorMessage = $"VirusTotal sorgu hatası: {ex.Message}"
            };
        }
    }
}
