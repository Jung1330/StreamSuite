use std::fs;
use streamlimit_core::bandwidth::BandwidthMonitor;
use streamlimit_core::process::list_running_apps;
use streamlimit_core::protocol::{
    exe_name_from_path, normalize_exe_path, path_eq_ci, AppConfig, IpcRequest, IpcResponse,
    SystemProtectionConfig,
};

#[test]
fn path_normalization_and_equality() {
    assert_eq!(
        normalize_exe_path(r#"  "\\?\C:/Program Files/obs-studio/bin/64bit/obs64.exe" "#),
        r"C:\Program Files\obs-studio\bin\64bit\obs64.exe"
    );
    assert!(path_eq_ci(
        r"C:\Program Files\OBS\obs64.exe",
        r"c:/program files/obs/OBS64.EXE"
    ));
    assert_eq!(
        exe_name_from_path(r"C:\Program Files\OBS\obs64.exe"),
        "obs64.exe"
    );
}

#[test]
fn config_profiles_whitelist_and_persistence() {
    let tmp_dir = std::env::temp_dir().join(format!("streamlimit_test_{}", std::process::id()));
    let _ = fs::remove_dir_all(&tmp_dir);
    fs::create_dir_all(&tmp_dir).unwrap();

    // Create dummy folder with companion exes + an uninstaller that should be skipped
    let app_dir = tmp_dir.join("FakeOBS");
    fs::create_dir_all(&app_dir).unwrap();
    let main_exe = app_dir.join("obs64.exe");
    let helper_exe = app_dir.join("obs-browser-page.exe");
    let unins_exe = app_dir.join("uninstall.exe");
    fs::write(&main_exe, b"MZ").unwrap();
    fs::write(&helper_exe, b"MZ").unwrap();
    fs::write(&unins_exe, b"MZ").unwrap();

    let cfg_path = tmp_dir.join("config.json");
    let mut cfg = AppConfig::default();

    // Reject non-exe
    assert!(cfg.add_whitelist_app(r"C:\foo\bar.txt", None).is_err());

    // Add + dedupe case-insensitively
    assert_eq!(
        cfg.add_whitelist_app(&main_exe.to_string_lossy(), Some("OBS Studio".into()))
            .unwrap(),
        true
    );
    assert_eq!(
        cfg.add_whitelist_app(&main_exe.to_string_lossy().to_uppercase(), None)
            .unwrap(),
        false
    );
    assert_eq!(cfg.active_allowed_paths().len(), 1);

    // Add companion exes from folder (should add helper_exe, skip uninstall.exe)
    let added = cfg
        .add_whitelist_folder(&main_exe.to_string_lossy())
        .unwrap();
    assert_eq!(added, 1);
    assert_eq!(cfg.active_allowed_paths().len(), 2);

    // Toggle off
    assert!(cfg.toggle_whitelist_app(&helper_exe.to_string_lossy(), false));
    assert_eq!(cfg.active_allowed_paths().len(), 1);

    // Profile create & switch & delete
    let created = cfg
        .create_profile("Test Profil".into(), "Açıklama".into(), "#10b981".into())
        .unwrap();
    assert_eq!(cfg.active_profile_id, created.id);
    assert_eq!(cfg.active_allowed_paths().len(), 0);

    cfg.save_to(&cfg_path).unwrap();
    let reloaded = AppConfig::load_from(&cfg_path);
    assert_eq!(reloaded.active_profile_id, created.id);
    assert_eq!(reloaded.profiles.len(), 4);

    assert!(cfg.delete_profile(&created.id).is_ok());
    assert_eq!(cfg.profiles.len(), 3);

    let _ = fs::remove_dir_all(&tmp_dir);
}

#[test]
fn ipc_protocol_roundtrip() {
    let req = IpcRequest::UpdateSystemProtection {
        config: SystemProtectionConfig {
            allow_lan: true,
            ..Default::default()
        },
    };
    let json = serde_json::to_string(&req).unwrap();
    let decoded: IpcRequest = serde_json::from_str(&json).unwrap();
    match decoded {
        IpcRequest::UpdateSystemProtection { config } => {
            assert!(config.allow_lan);
            assert!(config.allow_dns);
            assert!(config.protect_system_critical);
        }
        other => panic!("unexpected variant: {other:?}"),
    }

    let resp = IpcResponse::ok(&serde_json::json!({ "ok": true }));
    let resp_json = serde_json::to_string(&resp).unwrap();
    assert!(resp_json.contains(r#""status":"ok""#));
}

#[test]
fn windows_live_process_and_icon_scan() {
    let apps = list_running_apps(true);
    assert!(!apps.is_empty(), "En az bir çalışan Windows süreci bulunmalı");

    // Verify we extracted at least one real PNG icon data URL from running processes
    let with_icons = apps
        .iter()
        .filter(|a| {
            a.icon_data_url
                .as_deref()
                .map(|u| u.starts_with("data:image/png;base64,"))
                .unwrap_or(false)
        })
        .count();
    assert!(
        with_icons > 0,
        "Çalışan .exe dosyalarından en az bir PNG ikon çıkarılabilmeli"
    );
}

#[test]
fn windows_live_bandwidth_sample() {
    let mut mon = BandwidthMonitor::new();
    std::thread::sleep(std::time::Duration::from_millis(80));
    let snap = mon.sample();
    assert!(!snap.active_interface.is_empty());
}
