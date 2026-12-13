use crate::models::{ApoStatus, AudioSettings, EQ_BAND_FREQUENCIES};
use std::fs;
use std::path::{Path, PathBuf};
use std::time::Instant;

pub const DEFAULT_APO_CONFIG_DIR: &str = r"C:\Program Files\EqualizerAPO\config";
pub const STREAMAMP_INCLUDE_FILENAME: &str = "streamamp.txt";

/// Convert boost percentage (100% .. 500%) to gain in dB (0.0 dB .. +24.0 dB).
/// Each +100% increment equals +6.0 dB.
pub fn boost_percent_to_db(boost_percent: f32) -> f32 {
    let clamped = boost_percent.clamp(100.0, 500.0);
    ((clamped - 100.0) / 400.0) * 24.0
}

/// Compute effective Preamp dB and any Clipping Guard reduction dB.
pub fn compute_effective_preamp(settings: &AudioSettings) -> (f32, f32) {
    if settings.bypassed {
        return (0.0, 0.0);
    }

    let raw_boost = boost_percent_to_db(settings.boost_percent);

    if !settings.clipping_guard {
        return (raw_boost, 0.0);
    }

    let max_eq = settings
        .eq_bands
        .iter()
        .copied()
        .fold(0.0_f32, |acc, v| acc.max(v));
    let bass_peak = settings.bass_boost_db.max(0.0);
    let voice_peak = if settings.voice_clarity { 3.5_f32 } else { 0.0_f32 };

    // Estimate combined spectral peak headroom across overlapping filters
    let low_band_max = settings.eq_bands[0].max(settings.eq_bands[1]).max(0.0);
    let low_combined = bass_peak + low_band_max * 0.7;
    let mid_high_max = settings.eq_bands[6].max(settings.eq_bands[7]).max(0.0);
    let vocal_combined = voice_peak + mid_high_max * 0.6;
    let filter_peak = max_eq.max(low_combined).max(vocal_combined);

    let total_projected = raw_boost + filter_peak;
    let ceiling = settings.safe_ceiling_db.clamp(6.0, 22.0);

    if total_projected > ceiling {
        let reduction = (total_projected - ceiling).min(raw_boost + 6.0);
        let effective = (raw_boost - reduction).max(-6.0);
        (effective, reduction)
    } else {
        (raw_boost, 0.0)
    }
}

/// Generate Equalizer APO configuration rules for `streamamp.txt`.
pub fn generate_streamamp_config(
    settings: &AudioSettings,
    active_device_name: Option<&str>,
) -> (String, f32, f32) {
    let device_label = active_device_name.unwrap_or("Default Playback Device");

    if settings.bypassed {
        let content = format!(
            "# StreamAmp Audio Engine (Bypassed)\n\
             # Device: {device_label}\n\
             # Status: 100% Normal (0.0 dB) - all filters inactive\n"
        );
        return (content, 0.0, 0.0);
    }

    let raw_boost_db = boost_percent_to_db(settings.boost_percent);
    let (effective_preamp_db, guard_reduction_db) = compute_effective_preamp(settings);

    let mut lines: Vec<String> = Vec::with_capacity(16);
    lines.push("# StreamAmp Real-Time Audio Engine".to_string());
    lines.push(format!("# Device: {device_label}"));
    lines.push(format!(
        "# Preset: {} | Boost: {:.0}% ({:+.1} dB) | Guard: {}",
        settings.active_preset_id,
        settings.boost_percent,
        raw_boost_db,
        if settings.clipping_guard {
            format!("ON (ceiling {:+.1} dB, trim -{:.1} dB)", settings.safe_ceiling_db, guard_reduction_db)
        } else {
            "OFF".to_string()
        }
    ));

    if effective_preamp_db.abs() >= 0.05 {
        lines.push(format!("Preamp: {:+.1} dB", effective_preamp_db));
    }

    if settings.bass_boost_db >= 0.05 {
        lines.push(format!(
            "Filter: ON LSC Fc 80 Hz Gain {:.1} dB Q 0.707",
            settings.bass_boost_db
        ));
    }

    if settings.voice_clarity {
        lines.push("# Voice Clarity (2-4 kHz dialogue/Discord focus)".to_string());
        lines.push("Filter: ON PK Fc 2800 Hz Gain 3.5 dB Q 1.1".to_string());
        lines.push("Filter: ON PK Fc 4000 Hz Gain 2.0 dB Q 1.4".to_string());
    }

    let has_eq = settings.eq_bands.iter().any(|b| b.abs() >= 0.05);
    if has_eq {
        let pairs: Vec<String> = EQ_BAND_FREQUENCIES
            .iter()
            .zip(settings.eq_bands.iter())
            .map(|(freq, gain)| format!("{freq} {gain:.1}"))
            .collect();
        lines.push(format!("GraphicEQ: {}", pairs.join("; ")));
    }

    lines.push(String::new());
    (lines.join("\n"), effective_preamp_db, guard_reduction_db)
}

/// Safely ensure `Include: streamamp.txt` exists in Equalizer APO `config.txt`
/// without altering or removing any existing user directives.
/// Returns `(updated_content, was_modified)`.
pub fn ensure_include_in_config_text(existing: &str) -> (String, bool) {
    let already_included = existing.lines().any(|line| {
        let trimmed = line.trim();
        if trimmed.is_empty() || trimmed.starts_with('#') {
            return false;
        }
        let lower = trimmed.to_ascii_lowercase();
        if let Some(rest) = lower.strip_prefix("include:") {
            rest.trim() == STREAMAMP_INCLUDE_FILENAME
        } else {
            false
        }
    });

    if already_included {
        return (existing.to_string(), false);
    }

    let mut out = String::with_capacity(existing.len() + 72);
    out.push_str(existing);
    if !existing.is_empty() && !existing.ends_with('\n') {
        out.push('\n');
    }
    if !existing.trim().is_empty() {
        out.push('\n');
    }
    out.push_str("# StreamAmp safe include (managed automatically)\n");
    out.push_str(&format!("Include: {STREAMAMP_INCLUDE_FILENAME}\n"));
    (out, true)
}

/// Resolve Equalizer APO config directory, checking standard path first
/// and Windows registry `HKLM\SOFTWARE\EqualizerAPO\ConfigPath` as fallback.
pub fn resolve_apo_config_dir() -> PathBuf {
    let default_dir = PathBuf::from(DEFAULT_APO_CONFIG_DIR);
    if default_dir.join("config.txt").exists() {
        return default_dir;
    }

    #[cfg(windows)]
    if let Some(reg_dir) = read_apo_registry_config_dir() {
        if reg_dir.join("config.txt").exists() {
            return reg_dir;
        }
    }

    default_dir
}

#[cfg(windows)]
fn read_apo_registry_config_dir() -> Option<PathBuf> {
    use windows::core::PCWSTR;
    use windows::Win32::System::Registry::{
        RegCloseKey, RegOpenKeyExW, RegQueryValueExW, HKEY, HKEY_LOCAL_MACHINE, KEY_READ, REG_SZ,
        REG_VALUE_TYPE,
    };

    unsafe {
        let subkey: Vec<u16> = "SOFTWARE\\EqualizerAPO\0".encode_utf16().collect();
        let value_name: Vec<u16> = "ConfigPath\0".encode_utf16().collect();
        let mut hkey = HKEY::default();
        if RegOpenKeyExW(
            HKEY_LOCAL_MACHINE,
            PCWSTR(subkey.as_ptr()),
            0,
            KEY_READ,
            &mut hkey,
        )
        .is_err()
        {
            return None;
        }

        let mut value_type = REG_VALUE_TYPE(0);
        let mut size: u32 = 0;
        let query_len = RegQueryValueExW(
            hkey,
            PCWSTR(value_name.as_ptr()),
            None,
            Some(&mut value_type),
            None,
            Some(&mut size),
        );

        let result = if query_len.is_ok() && value_type == REG_SZ && size >= 2 {
            let mut buf = vec![0u16; (size as usize / 2) + 1];
            let mut actual_size = (buf.len() * 2) as u32;
            if RegQueryValueExW(
                hkey,
                PCWSTR(value_name.as_ptr()),
                None,
                Some(&mut value_type),
                Some(buf.as_mut_ptr() as *mut u8),
                Some(&mut actual_size),
            )
            .is_ok()
            {
                let end = buf.iter().position(|&c| c == 0).unwrap_or(buf.len());
                let path_str = String::from_utf16_lossy(&buf[..end]).trim().to_string();
                if path_str.is_empty() {
                    None
                } else {
                    Some(PathBuf::from(path_str))
                }
            } else {
                None
            }
        } else {
            None
        };

        let _ = RegCloseKey(hkey);
        result
    }
}

/// Synchronize Equalizer APO `config.txt` include and write `streamamp.txt` in <10ms.
pub fn sync_apo(settings: &AudioSettings, active_device_name: Option<&str>) -> ApoStatus {
    let dir = resolve_apo_config_dir();
    sync_apo_in_dir(&dir, settings, active_device_name)
}

pub fn sync_apo_in_dir(
    config_dir: &Path,
    settings: &AudioSettings,
    active_device_name: Option<&str>,
) -> ApoStatus {
    let start = Instant::now();
    let config_path = config_dir.join("config.txt");
    let streamamp_path = config_dir.join(STREAMAMP_INCLUDE_FILENAME);

    let (generated_rules, effective_preamp_db, guard_reduction_db) =
        generate_streamamp_config(settings, active_device_name);

    let mut status = ApoStatus {
        installed: config_path.exists(),
        config_path: config_path.to_string_lossy().to_string(),
        streamamp_path: streamamp_path.to_string_lossy().to_string(),
        include_active: false,
        writable: false,
        last_write_ms: 0.0,
        effective_preamp_db,
        guard_reduction_db,
        error: None,
    };

    if !status.installed {
        status.last_write_ms = start.elapsed().as_secs_f64() * 1000.0;
        return status;
    }

    match fs::read_to_string(&config_path) {
        Ok(existing) => {
            let (updated, modified) = ensure_include_in_config_text(&existing);
            if modified {
                if let Err(err) = fs::write(&config_path, updated) {
                    status.error = Some(format!("config.txt write failed: {err}"));
                    status.last_write_ms = start.elapsed().as_secs_f64() * 1000.0;
                    return status;
                }
            }
            status.include_active = true;
        }
        Err(err) => {
            status.error = Some(format!("config.txt read failed: {err}"));
            status.last_write_ms = start.elapsed().as_secs_f64() * 1000.0;
            return status;
        }
    }

    match fs::write(&streamamp_path, generated_rules) {
        Ok(()) => {
            status.writable = true;
        }
        Err(err) => {
            status.error = Some(format!("streamamp.txt write failed: {err}"));
        }
    }

    status.last_write_ms = (start.elapsed().as_secs_f64() * 1000.0 * 100.0).round() / 100.0;
    status
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{SystemTime, UNIX_EPOCH};

    #[test]
    fn test_boost_percent_to_db_bounds_and_steps() {
        assert!((boost_percent_to_db(100.0) - 0.0).abs() < 1e-4);
        assert!((boost_percent_to_db(200.0) - 6.0).abs() < 1e-4);
        assert!((boost_percent_to_db(300.0) - 12.0).abs() < 1e-4);
        assert!((boost_percent_to_db(400.0) - 18.0).abs() < 1e-4);
        assert!((boost_percent_to_db(500.0) - 24.0).abs() < 1e-4);
        // Out of range clamps safely
        assert!((boost_percent_to_db(50.0) - 0.0).abs() < 1e-4);
        assert!((boost_percent_to_db(900.0) - 24.0).abs() < 1e-4);
    }

    #[test]
    fn test_ensure_include_preserves_existing_and_is_idempotent() {
        let original = "Preamp: -2 dB\nInclude: example.txt";
        let (first, modified1) = ensure_include_in_config_text(original);
        assert!(modified1);
        assert!(first.contains("Preamp: -2 dB"));
        assert!(first.contains("Include: example.txt"));
        assert!(first.contains("Include: streamamp.txt"));

        let (second, modified2) = ensure_include_in_config_text(&first);
        assert!(!modified2);
        assert_eq!(first, second);
    }

    #[test]
    fn test_ensure_include_ignores_commented_include() {
        let commented = "# Include: streamamp.txt\nPreamp: 0 dB\n";
        let (updated, modified) = ensure_include_in_config_text(commented);
        assert!(modified);
        let active_includes = updated
            .lines()
            .filter(|l| l.trim().eq_ignore_ascii_case("include: streamamp.txt"))
            .count();
        assert_eq!(active_includes, 1);
    }

    #[test]
    fn test_generate_bypassed_config_has_no_filters() {
        let settings = AudioSettings {
            boost_percent: 400.0,
            bypassed: true,
            bass_boost_db: 10.0,
            voice_clarity: true,
            eq_bands: [5.0; 10],
            ..AudioSettings::default()
        };
        let (cfg, preamp, reduction) = generate_streamamp_config(&settings, Some("Headset"));
        assert_eq!(preamp, 0.0);
        assert_eq!(reduction, 0.0);
        assert!(!cfg.contains("Preamp:"));
        assert!(!cfg.contains("GraphicEQ:"));
        assert!(!cfg.contains("Filter:"));
    }

    #[test]
    fn test_generate_full_dsp_config_syntax() {
        let settings = AudioSettings {
            boost_percent: 300.0, // +12 dB
            bypassed: false,
            bass_boost_db: 6.0,
            voice_clarity: true,
            eq_bands: [2.0, 1.5, 0.0, -1.0, 0.0, 1.0, 2.5, 3.0, 1.5, 0.5],
            active_preset_id: "cinema".to_string(),
            clipping_guard: false,
            safe_ceiling_db: 15.0,
        };
        let (cfg, preamp, reduction) = generate_streamamp_config(&settings, Some("Speakers"));
        assert!((preamp - 12.0).abs() < 1e-4);
        assert_eq!(reduction, 0.0);
        assert!(cfg.contains("Preamp: +12.0 dB"));
        assert!(cfg.contains("Filter: ON LSC Fc 80 Hz Gain 6.0 dB Q 0.707"));
        assert!(cfg.contains("Filter: ON PK Fc 2800 Hz Gain 3.5 dB Q 1.1"));
        assert!(cfg.contains("GraphicEQ: 31 2.0; 62 1.5; 125 0.0; 250 -1.0; 500 0.0; 1000 1.0; 2000 2.5; 4000 3.0; 8000 1.5; 16000 0.5"));
    }

    #[test]
    fn test_clipping_guard_caps_excessive_combined_gain() {
        let settings = AudioSettings {
            boost_percent: 500.0, // +24 dB
            bypassed: false,
            bass_boost_db: 8.0,
            voice_clarity: false,
            eq_bands: [0.0; 10],
            active_preset_id: "deep_bass".to_string(),
            clipping_guard: true,
            safe_ceiling_db: 15.0,
        };
        let (effective, reduction) = compute_effective_preamp(&settings);
        assert!(reduction > 0.0);
        // effective + bass_peak (8.0) should not exceed ceiling (15.0)
        assert!((effective + 8.0 - 15.0).abs() < 0.01);
    }

    #[test]
    fn test_sync_apo_in_temp_dir_creates_include_and_writes_fast() {
        let uniq = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let temp_dir = std::env::temp_dir().join(format!("streamamp_apo_test_{uniq}"));
        fs::create_dir_all(&temp_dir).unwrap();
        let config_path = temp_dir.join("config.txt");
        fs::write(&config_path, "# User original config\nPreamp: -1 dB\n").unwrap();

        let settings = AudioSettings {
            boost_percent: 250.0,
            bass_boost_db: 4.0,
            voice_clarity: true,
            eq_bands: [0.0, 1.0, 2.0, 0.0, 0.0, 0.0, 1.0, 2.0, 1.0, 0.0],
            clipping_guard: true,
            safe_ceiling_db: 18.0,
            ..AudioSettings::default()
        };

        let status = sync_apo_in_dir(&temp_dir, &settings, Some("Studio Headphones"));
        assert!(status.installed);
        assert!(status.include_active);
        assert!(status.writable);
        assert!(status.error.is_none());

        let config_after = fs::read_to_string(&config_path).unwrap();
        assert!(config_after.contains("# User original config"));
        assert!(config_after.contains("Preamp: -1 dB"));
        assert!(config_after.contains("Include: streamamp.txt"));

        let streamamp_after = fs::read_to_string(temp_dir.join("streamamp.txt")).unwrap();
        assert!(streamamp_after.contains("Preamp:"));
        assert!(streamamp_after.contains("Filter: ON LSC Fc 80 Hz Gain 4.0 dB Q 0.707"));

        let _ = fs::remove_dir_all(&temp_dir);
    }
}
