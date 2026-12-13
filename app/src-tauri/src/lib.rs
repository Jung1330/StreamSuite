pub mod apo;
pub mod models;
pub mod storage;
pub mod wasapi;

use models::{ApoStatus, AppSnapshot, AudioDevice, AudioPreset, AudioSettings, PersistedState};
use std::sync::{Arc, Mutex};
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, State, WindowEvent};
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};

struct RuntimeState {
    persisted: PersistedState,
    devices: Vec<AudioDevice>,
    active_device_id: Option<String>,
    active_device_name: Option<String>,
    apo_status: ApoStatus,
}

impl RuntimeState {
    fn new() -> Self {
        let mut persisted = storage::load_state();
        let devices = wasapi::list_playback_devices();

        let (active_id, active_name) = Self::resolve_active_device(&devices, persisted.selected_device_id.as_deref());
        persisted.selected_device_id = active_id.clone();

        let current_settings = Self::settings_for_device(&persisted, active_id.as_deref());
        let apo_status = apo::sync_apo(&current_settings, active_name.as_deref());

        Self {
            persisted,
            devices,
            active_device_id: active_id,
            active_device_name: active_name,
            apo_status,
        }
    }

    fn resolve_active_device(
        devices: &[AudioDevice],
        preferred_id: Option<&str>,
    ) -> (Option<String>, Option<String>) {
        if let Some(pref) = preferred_id {
            if let Some(dev) = devices.iter().find(|d| d.id == pref) {
                return (Some(dev.id.clone()), Some(dev.name.clone()));
            }
        }
        if let Some(def) = devices.iter().find(|d| d.is_default).or_else(|| devices.first()) {
            (Some(def.id.clone()), Some(def.name.clone()))
        } else {
            (None, None)
        }
    }

    fn settings_for_device(persisted: &PersistedState, device_id: Option<&str>) -> AudioSettings {
        if persisted.per_device_profiles {
            if let Some(id) = device_id {
                if let Some(profile) = persisted.device_profiles.get(id) {
                    return profile.clone().sanitized();
                }
            }
        }
        persisted.global_settings.clone().sanitized()
    }

    fn current_settings(&self) -> AudioSettings {
        Self::settings_for_device(&self.persisted, self.active_device_id.as_deref())
    }

    fn set_current_settings(&mut self, settings: AudioSettings) {
        let clean = settings.sanitized();
        if self.persisted.per_device_profiles {
            if let Some(ref dev_id) = self.active_device_id {
                self.persisted
                    .device_profiles
                    .insert(dev_id.clone(), clean.clone());
            }
        }
        self.persisted.global_settings = clean.clone();
        self.apo_status = apo::sync_apo(&clean, self.active_device_name.as_deref());
        storage::save_state(&self.persisted);
    }

    fn apply_preset(&mut self, preset_id: &str) -> bool {
        let all_presets: Vec<AudioPreset> = storage::builtin_presets()
            .into_iter()
            .chain(self.persisted.custom_presets.clone().into_iter())
            .collect();

        let Some(preset) = all_presets.into_iter().find(|p| p.id == preset_id) else {
            return false;
        };

        let mut next = self.current_settings();
        next.boost_percent = preset.boost_percent;
        next.bass_boost_db = preset.bass_boost_db;
        next.voice_clarity = preset.voice_clarity;
        next.eq_bands = preset.eq_bands;
        next.active_preset_id = preset.id;
        next.bypassed = false;
        self.set_current_settings(next);
        true
    }

    fn toggle_bypass(&mut self) {
        let mut next = self.current_settings();
        next.bypassed = !next.bypassed;
        self.set_current_settings(next);
    }

    fn snapshot(&self) -> AppSnapshot {
        AppSnapshot {
            settings: self.current_settings(),
            language: self.persisted.language.clone(),
            per_device_profiles: self.persisted.per_device_profiles,
            active_device_id: self.active_device_id.clone(),
            active_device_name: self.active_device_name.clone(),
            devices: self.devices.clone(),
            builtin_presets: storage::builtin_presets(),
            custom_presets: self.persisted.custom_presets.clone(),
            device_profile_ids: self.persisted.device_profiles.keys().cloned().collect(),
            apo_status: self.apo_status.clone(),
        }
    }
}

struct ManagedState {
    inner: Arc<Mutex<RuntimeState>>,
    tray_bypass_item: Mutex<Option<MenuItem<tauri::Wry>>>,
}

impl ManagedState {
    fn update_tray_bypass_label(&self, bypassed: bool, language: &str) {
        if let Ok(guard) = self.tray_bypass_item.lock() {
            if let Some(ref item) = *guard {
                let label = if language == "en" {
                    if bypassed {
                        "Boost: OFF (Bypassed) — Ctrl+Alt+B"
                    } else {
                        "Boost: ON (Active) — Ctrl+Alt+B"
                    }
                } else if bypassed {
                    "Boost: KAPALI (Bypass) — Ctrl+Alt+B"
                } else {
                    "Boost: AÇIK (Aktif) — Ctrl+Alt+B"
                };
                let _ = item.set_text(label);
            }
        }
    }
}

fn broadcast_snapshot(app: &AppHandle, managed: &ManagedState, snapshot: &AppSnapshot) {
    managed.update_tray_bypass_label(snapshot.settings.bypassed, &snapshot.language);
    let _ = app.emit("state-updated", snapshot);
}

#[tauri::command]
fn get_snapshot(state: State<'_, ManagedState>) -> AppSnapshot {
    state.inner.lock().unwrap().snapshot()
}

#[tauri::command]
fn update_settings(
    app: AppHandle,
    state: State<'_, ManagedState>,
    settings: AudioSettings,
) -> AppSnapshot {
    let snapshot = {
        let mut guard = state.inner.lock().unwrap();
        guard.set_current_settings(settings);
        guard.snapshot()
    };
    broadcast_snapshot(&app, &state, &snapshot);
    snapshot
}

#[tauri::command]
fn toggle_bypass(app: AppHandle, state: State<'_, ManagedState>) -> AppSnapshot {
    let snapshot = {
        let mut guard = state.inner.lock().unwrap();
        guard.toggle_bypass();
        guard.snapshot()
    };
    broadcast_snapshot(&app, &state, &snapshot);
    snapshot
}

#[tauri::command]
fn apply_preset(
    app: AppHandle,
    state: State<'_, ManagedState>,
    preset_id: String,
) -> AppSnapshot {
    let snapshot = {
        let mut guard = state.inner.lock().unwrap();
        guard.apply_preset(&preset_id);
        guard.snapshot()
    };
    broadcast_snapshot(&app, &state, &snapshot);
    snapshot
}

#[tauri::command]
fn save_custom_preset(
    app: AppHandle,
    state: State<'_, ManagedState>,
    name: String,
) -> Result<AppSnapshot, String> {
    let clean_name = name.trim().to_string();
    if clean_name.is_empty() {
        return Err("Preset name cannot be empty".to_string());
    }
    let snapshot = {
        let mut guard = state.inner.lock().unwrap();
        let current = guard.current_settings();
        let ts = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_millis())
            .unwrap_or(0);
        let id = format!("custom_{ts}");
        let preset = AudioPreset {
            id: id.clone(),
            name: clean_name,
            builtin: false,
            boost_percent: current.boost_percent,
            bass_boost_db: current.bass_boost_db,
            voice_clarity: current.voice_clarity,
            eq_bands: current.eq_bands,
        };
        guard.persisted.custom_presets.push(preset);
        let mut updated = current;
        updated.active_preset_id = id;
        guard.set_current_settings(updated);
        guard.snapshot()
    };
    broadcast_snapshot(&app, &state, &snapshot);
    Ok(snapshot)
}

#[tauri::command]
fn delete_custom_preset(
    app: AppHandle,
    state: State<'_, ManagedState>,
    preset_id: String,
) -> AppSnapshot {
    let snapshot = {
        let mut guard = state.inner.lock().unwrap();
        guard
            .persisted
            .custom_presets
            .retain(|p| p.id != preset_id);
        if guard.current_settings().active_preset_id == preset_id {
            let mut next = guard.current_settings();
            next.active_preset_id = "custom".to_string();
            guard.set_current_settings(next);
        } else {
            storage::save_state(&guard.persisted);
        }
        guard.snapshot()
    };
    broadcast_snapshot(&app, &state, &snapshot);
    snapshot
}

#[tauri::command]
fn select_device(
    app: AppHandle,
    state: State<'_, ManagedState>,
    device_id: String,
) -> AppSnapshot {
    let snapshot = {
        let mut guard = state.inner.lock().unwrap();
        if let Some(dev) = guard.devices.iter().find(|d| d.id == device_id).cloned() {
            guard.active_device_id = Some(dev.id.clone());
            guard.active_device_name = Some(dev.name.clone());
            guard.persisted.selected_device_id = Some(dev.id);
            let active_settings = guard.current_settings();
            guard.apo_status = apo::sync_apo(&active_settings, guard.active_device_name.as_deref());
            storage::save_state(&guard.persisted);
        }
        guard.snapshot()
    };
    broadcast_snapshot(&app, &state, &snapshot);
    snapshot
}

#[tauri::command]
fn set_per_device_profiles(
    app: AppHandle,
    state: State<'_, ManagedState>,
    enabled: bool,
) -> AppSnapshot {
    let snapshot = {
        let mut guard = state.inner.lock().unwrap();
        guard.persisted.per_device_profiles = enabled;
        let current = guard.current_settings();
        guard.apo_status = apo::sync_apo(&current, guard.active_device_name.as_deref());
        storage::save_state(&guard.persisted);
        guard.snapshot()
    };
    broadcast_snapshot(&app, &state, &snapshot);
    snapshot
}

#[tauri::command]
fn set_language(
    app: AppHandle,
    state: State<'_, ManagedState>,
    language: String,
) -> AppSnapshot {
    let lang = if language == "en" { "en" } else { "tr" }.to_string();
    let snapshot = {
        let mut guard = state.inner.lock().unwrap();
        guard.persisted.language = lang;
        storage::save_state(&guard.persisted);
        guard.snapshot()
    };
    broadcast_snapshot(&app, &state, &snapshot);
    snapshot
}

#[tauri::command]
fn refresh_devices(app: AppHandle, state: State<'_, ManagedState>) -> AppSnapshot {
    let snapshot = {
        let mut guard = state.inner.lock().unwrap();
        guard.devices = wasapi::list_playback_devices();
        let (active_id, active_name) = RuntimeState::resolve_active_device(
            &guard.devices,
            guard.active_device_id.as_deref(),
        );
        guard.active_device_id = active_id;
        guard.active_device_name = active_name;
        let current = guard.current_settings();
        guard.apo_status = apo::sync_apo(&current, guard.active_device_name.as_deref());
        guard.snapshot()
    };
    broadcast_snapshot(&app, &state, &snapshot);
    snapshot
}

#[tauri::command]
fn recheck_apo(app: AppHandle, state: State<'_, ManagedState>) -> AppSnapshot {
    let snapshot = {
        let mut guard = state.inner.lock().unwrap();
        let current = guard.current_settings();
        guard.apo_status = apo::sync_apo(&current, guard.active_device_name.as_deref());
        guard.snapshot()
    };
    broadcast_snapshot(&app, &state, &snapshot);
    snapshot
}

#[tauri::command]
fn get_apo_preview(state: State<'_, ManagedState>) -> String {
    let guard = state.inner.lock().unwrap();
    let current = guard.current_settings();
    let (content, _, _) = apo::generate_streamamp_config(&current, guard.active_device_name.as_deref());
    content
}

fn show_main_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

fn setup_tray(app: &AppHandle, managed: &ManagedState) -> tauri::Result<()> {
    let (bypassed, language) = {
        let g = managed.inner.lock().unwrap();
        (g.current_settings().bypassed, g.persisted.language.clone())
    };

    let show_item = MenuItem::with_id(app, "show", "StreamAmp'i Göster / Show", true, None::<&str>)?;
    let bypass_label = if bypassed {
        "Boost: KAPALI (Bypass) — Ctrl+Alt+B"
    } else {
        "Boost: AÇIK (Aktif) — Ctrl+Alt+B"
    };
    let bypass_item = MenuItem::with_id(app, "toggle_bypass", bypass_label, true, None::<&str>)?;

    let sep1 = PredefinedMenuItem::separator(app)?;
    let p_flat = MenuItem::with_id(app, "preset:flat", "Profil: Düz (Flat)", true, None::<&str>)?;
    let p_fps = MenuItem::with_id(app, "preset:fps_gaming", "Profil: FPS Oyun (Ayak Sesi)", true, None::<&str>)?;
    let p_cinema = MenuItem::with_id(app, "preset:cinema", "Profil: Sinema / Dizi", true, None::<&str>)?;
    let p_bass = MenuItem::with_id(app, "preset:deep_bass", "Profil: Derin Bass", true, None::<&str>)?;
    let p_night = MenuItem::with_id(app, "preset:night_mode", "Profil: Gece Modu", true, None::<&str>)?;
    let p_music = MenuItem::with_id(app, "preset:music", "Profil: Müzik", true, None::<&str>)?;
    let sep2 = PredefinedMenuItem::separator(app)?;
    let quit_item = MenuItem::with_id(app, "quit", "Çıkış / Quit", true, None::<&str>)?;

    *managed.tray_bypass_item.lock().unwrap() = Some(bypass_item.clone());
    managed.update_tray_bypass_label(bypassed, &language);

    let menu = Menu::with_items(
        app,
        &[
            &show_item,
            &bypass_item,
            &sep1,
            &p_flat,
            &p_fps,
            &p_cinema,
            &p_bass,
            &p_night,
            &p_music,
            &sep2,
            &quit_item,
        ],
    )?;

    let mut builder = TrayIconBuilder::with_id("streamamp-tray")
        .tooltip("StreamAmp — System Sound Booster")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| {
            let id = event.id().as_ref();
            if id == "show" {
                show_main_window(app);
            } else if id == "toggle_bypass" {
                let managed = app.state::<ManagedState>();
                let snapshot = {
                    let mut g = managed.inner.lock().unwrap();
                    g.toggle_bypass();
                    g.snapshot()
                };
                broadcast_snapshot(app, &managed, &snapshot);
            } else if let Some(preset_id) = id.strip_prefix("preset:") {
                let managed = app.state::<ManagedState>();
                let snapshot = {
                    let mut g = managed.inner.lock().unwrap();
                    g.apply_preset(preset_id);
                    g.snapshot()
                };
                broadcast_snapshot(app, &managed, &snapshot);
            } else if id == "quit" {
                app.exit(0);
            }
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                show_main_window(tray.app_handle());
            }
        });

    if let Some(icon) = app.default_window_icon().cloned() {
        builder = builder.icon(icon);
    }

    builder.build(app)?;
    Ok(())
}

fn start_audio_monitor(app_handle: AppHandle, shared_state: Arc<Mutex<RuntimeState>>) {
    std::thread::spawn(move || {
        let mut last_default_id: Option<String> = None;

        loop {
            let is_visible = app_handle
                .get_webview_window("main")
                .and_then(|w| w.is_visible().ok())
                .unwrap_or(false);

            let selected_device_id = {
                shared_state
                    .lock()
                    .ok()
                    .and_then(|g| g.active_device_id.clone())
            };

            let (peak, default_info) = wasapi::read_device_peak(selected_device_id.as_deref());

            // Auto-detect default Windows playback device switching
            if let Some((def_id, def_name)) = default_info {
                if last_default_id.as_deref() != Some(def_id.as_str()) {
                    let was_initialized = last_default_id.is_some();
                    last_default_id = Some(def_id.clone());

                    if was_initialized {
                        let maybe_snapshot = {
                            if let Ok(mut guard) = shared_state.lock() {
                                guard.devices = wasapi::list_playback_devices();
                                guard.active_device_id = Some(def_id.clone());
                                guard.active_device_name = Some(def_name);
                                guard.persisted.selected_device_id = Some(def_id);
                                let current = guard.current_settings();
                                guard.apo_status =
                                    apo::sync_apo(&current, guard.active_device_name.as_deref());
                                storage::save_state(&guard.persisted);
                                Some(guard.snapshot())
                            } else {
                                None
                            }
                        };

                        if let Some(snap) = maybe_snapshot {
                            let managed = app_handle.state::<ManagedState>();
                            broadcast_snapshot(&app_handle, &managed, &snap);
                        }
                    }
                }
            }

            if is_visible {
                let _ = app_handle.emit("audio-peak", &peak);
                std::thread::sleep(Duration::from_millis(33));
            } else {
                std::thread::sleep(Duration::from_millis(500));
            }
        }
    });
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let runtime_state = Arc::new(Mutex::new(RuntimeState::new()));
    let monitor_state = Arc::clone(&runtime_state);

    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .manage(ManagedState {
            inner: runtime_state,
            tray_bypass_item: Mutex::new(None),
        })
        .setup(move |app| {
            let app_handle = app.handle().clone();
            let managed = app.state::<ManagedState>();

            setup_tray(&app_handle, &managed)?;

            // Register global shortcut Ctrl+Alt+B for instant Boost Bypass toggle
            let shortcut = Shortcut::new(Some(Modifiers::CONTROL | Modifiers::ALT), Code::KeyB);
            let shortcut_handle = app_handle.clone();
            let _ = app.global_shortcut().on_shortcut(shortcut, move |_app, _sc, event| {
                if event.state() == ShortcutState::Pressed {
                    let managed = shortcut_handle.state::<ManagedState>();
                    let snapshot = {
                        let mut g = managed.inner.lock().unwrap();
                        g.toggle_bypass();
                        g.snapshot()
                    };
                    broadcast_snapshot(&shortcut_handle, &managed, &snapshot);
                }
            });

            start_audio_monitor(app_handle, monitor_state);
            Ok(())
        })
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                let _ = window.hide();
            }
        })
        .invoke_handler(tauri::generate_handler![
            get_snapshot,
            update_settings,
            toggle_bypass,
            apply_preset,
            save_custom_preset,
            delete_custom_preset,
            select_device,
            set_per_device_profiles,
            set_language,
            refresh_devices,
            recheck_apo,
            get_apo_preview
        ])
        .run(tauri::generate_context!())
        .expect("error while running StreamAmp");
}
