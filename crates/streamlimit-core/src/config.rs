use crate::protocol::{
    exe_name_from_path, normalize_exe_path, path_eq_ci, AppConfig, Profile,
    SystemProtectionConfig, WhitelistEntry,
};
use chrono::Utc;
use std::fs;
use std::path::{Path, PathBuf};
use uuid::Uuid;

pub fn default_config_path() -> PathBuf {
    if let Ok(program_data) = std::env::var("PROGRAMDATA") {
        let dir = PathBuf::from(program_data).join("StreamLimitPC");
        if dir.exists() || fs::create_dir_all(&dir).is_ok() {
            return dir.join("config.json");
        }
    }
    if let Ok(local_app_data) = std::env::var("LOCALAPPDATA") {
        let dir = PathBuf::from(local_app_data).join("StreamLimitPC");
        let _ = fs::create_dir_all(&dir);
        return dir.join("config.json");
    }
    PathBuf::from("streamlimit-config.json")
}

impl Default for AppConfig {
    fn default() -> Self {
        Self {
            active_profile_id: "stream-mode".to_string(),
            profiles: vec![
                Profile {
                    id: "stream-mode".to_string(),
                    name: "Yayın Modu".to_string(),
                    description: "OBS, yayın araçları ve oyun için izolasyon profili".to_string(),
                    accent: "#6366f1".to_string(),
                    entries: Vec::new(),
                },
                Profile {
                    id: "game-mode".to_string(),
                    name: "Oyun Modu".to_string(),
                    description: "Sadece aktif oyun ve sesli sohbet uygulaması".to_string(),
                    accent: "#10b981".to_string(),
                    entries: Vec::new(),
                },
                Profile {
                    id: "custom-mode".to_string(),
                    name: "Özel Profil".to_string(),
                    description: "Kendi özel izinli uygulama listen".to_string(),
                    accent: "#38bdf8".to_string(),
                    entries: Vec::new(),
                },
            ],
            system_protection: SystemProtectionConfig::default(),
        }
    }
}

impl AppConfig {
    pub fn load() -> Self {
        let path = default_config_path();
        Self::load_from(&path)
    }

    pub fn load_from(path: &Path) -> Self {
        if let Ok(raw) = fs::read_to_string(path) {
            if let Ok(mut cfg) = serde_json::from_str::<AppConfig>(&raw) {
                if cfg.profiles.is_empty() {
                    cfg = AppConfig::default();
                }
                if !cfg.profiles.iter().any(|p| p.id == cfg.active_profile_id) {
                    cfg.active_profile_id = cfg.profiles[0].id.clone();
                }
                return cfg;
            }
        }
        let cfg = AppConfig::default();
        let _ = cfg.save_to(path);
        cfg
    }

    pub fn save(&self) -> Result<(), String> {
        let path = default_config_path();
        self.save_to(&path)
    }

    pub fn save_to(&self, path: &Path) -> Result<(), String> {
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent)
                .map_err(|e| format!("Yapılandırma klasörü oluşturulamadı: {e}"))?;
        }
        let json = serde_json::to_string_pretty(self)
            .map_err(|e| format!("Yapılandırma serileştirilemedi: {e}"))?;
        let tmp = path.with_extension("json.tmp");
        fs::write(&tmp, &json).map_err(|e| format!("Yapılandırma yazılamadı: {e}"))?;
        fs::rename(&tmp, path)
            .or_else(|_| fs::write(path, &json))
            .map_err(|e| format!("Yapılandırma kaydedilemedi: {e}"))?;
        Ok(())
    }

    pub fn active_profile(&self) -> &Profile {
        self.profiles
            .iter()
            .find(|p| p.id == self.active_profile_id)
            .unwrap_or(&self.profiles[0])
    }

    pub fn active_profile_mut(&mut self) -> &mut Profile {
        let idx = self
            .profiles
            .iter()
            .position(|p| p.id == self.active_profile_id)
            .unwrap_or(0);
        &mut self.profiles[idx]
    }

    pub fn active_allowed_paths(&self) -> Vec<String> {
        self.active_profile()
            .entries
            .iter()
            .filter(|e| e.enabled)
            .map(|e| normalize_exe_path(&e.path))
            .collect()
    }

    pub fn set_active_profile(&mut self, profile_id: &str) -> Result<(), String> {
        if self.profiles.iter().any(|p| p.id == profile_id) {
            self.active_profile_id = profile_id.to_string();
            Ok(())
        } else {
            Err(format!("Profil bulunamadı: {profile_id}"))
        }
    }

    pub fn create_profile(
        &mut self,
        name: String,
        description: String,
        accent: String,
    ) -> Result<Profile, String> {
        let trimmed = name.trim();
        if trimmed.is_empty() {
            return Err("Profil adı boş olamaz.".to_string());
        }
        let profile = Profile {
            id: format!("profile-{}", &Uuid::new_v4().to_string()[..8]),
            name: trimmed.to_string(),
            description: description.trim().to_string(),
            accent: if accent.trim().is_empty() {
                "#6366f1".to_string()
            } else {
                accent
            },
            entries: Vec::new(),
        };
        self.active_profile_id = profile.id.clone();
        self.profiles.push(profile.clone());
        Ok(profile)
    }

    pub fn delete_profile(&mut self, profile_id: &str) -> Result<(), String> {
        if self.profiles.len() <= 1 {
            return Err("En az bir profil kalmalıdır.".to_string());
        }
        let before = self.profiles.len();
        self.profiles.retain(|p| p.id != profile_id);
        if self.profiles.len() == before {
            return Err("Silinecek profil bulunamadı.".to_string());
        }
        if self.active_profile_id == profile_id {
            self.active_profile_id = self.profiles[0].id.clone();
        }
        Ok(())
    }

    pub fn add_whitelist_app(
        &mut self,
        raw_path: &str,
        display_name: Option<String>,
    ) -> Result<bool, String> {
        let norm = normalize_exe_path(raw_path);
        if norm.is_empty() {
            return Err("Geçersiz dosya yolu.".to_string());
        }
        if !norm.to_ascii_lowercase().ends_with(".exe") {
            return Err("Yalnızca .exe uzantılı uygulamalar eklenebilir.".to_string());
        }
        let profile = self.active_profile_mut();
        if let Some(existing) = profile.entries.iter_mut().find(|e| path_eq_ci(&e.path, &norm)) {
            existing.enabled = true;
            if let Some(name) = display_name {
                if !name.trim().is_empty() {
                    existing.display_name = name;
                }
            }
            return Ok(false);
        }

        let name = display_name
            .filter(|s| !s.trim().is_empty())
            .unwrap_or_else(|| exe_name_from_path(&norm));

        profile.entries.push(WhitelistEntry {
            path: norm,
            display_name: name,
            enabled: true,
            added_at: Utc::now().to_rfc3339(),
        });
        Ok(true)
    }

    /// Add all `.exe` files found inside the same folder as `folder_or_exe_path` (depth 2).
    /// Useful for companion binaries like `obs64.exe` + `obs-browser-page.exe` or game helpers.
    pub fn add_whitelist_folder(&mut self, folder_or_exe_path: &str) -> Result<usize, String> {
        let norm = normalize_exe_path(folder_or_exe_path);
        let p = Path::new(&norm);
        let dir = if p.is_file() {
            p.parent().ok_or("Klasör yolu belirlenemedi.")?
        } else if p.is_dir() {
            p
        } else {
            return Err(format!("Yol bulunamadı: {norm}"));
        };

        let mut found = Vec::new();
        collect_exes(dir, 2, &mut found);
        if found.is_empty() {
            return Err("Belirtilen klasörde .exe dosyası bulunamadı.".to_string());
        }

        let mut added = 0usize;
        for exe in found {
            let exe_str = exe.to_string_lossy().into_owned();
            // Skip obvious uninstallers / crash reporters
            let lower = exe_name_from_path(&exe_str).to_ascii_lowercase();
            if lower.contains("unins") || lower.contains("crashpad") || lower.contains("crashreport")
            {
                continue;
            }
            if self.add_whitelist_app(&exe_str, None).unwrap_or(false) {
                added += 1;
            }
        }
        Ok(added)
    }

    pub fn remove_whitelist_app(&mut self, path: &str) -> bool {
        let profile = self.active_profile_mut();
        let before = profile.entries.len();
        profile.entries.retain(|e| !path_eq_ci(&e.path, path));
        profile.entries.len() != before
    }

    pub fn toggle_whitelist_app(&mut self, path: &str, enabled: bool) -> bool {
        let profile = self.active_profile_mut();
        if let Some(entry) = profile.entries.iter_mut().find(|e| path_eq_ci(&e.path, path)) {
            entry.enabled = enabled;
            return true;
        }
        false
    }
}

fn collect_exes(dir: &Path, depth: usize, out: &mut Vec<PathBuf>) {
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_file() {
            if let Some(ext) = path.extension() {
                if ext.eq_ignore_ascii_case("exe") {
                    out.push(path);
                }
            }
        } else if depth > 0 && path.is_dir() {
            collect_exes(&path, depth - 1, out);
        }
    }
}
