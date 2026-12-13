use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RunningApp {
    pub name: String,
    pub exe_name: String,
    pub pid_count: u32,
    pub memory_mb: f64,
    pub cpu_percent: f32,
    pub eco_qos_active: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BatteryStatus {
    pub percent: Option<u8>,
    pub is_charging: bool,
    pub on_ac_power: bool,
    pub has_battery: bool,
    pub remaining_seconds: Option<u32>,
    pub power_saver_active: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionConfig {
    pub close_list: Vec<String>,
    pub eco_list: Vec<String>,
    pub active_profile: Option<String>,
    pub poll_interval_secs: u64,
    pub switch_power_plan: bool,
    pub auto_start_on_battery: bool,
    pub language: String,
}

impl Default for SessionConfig {
    fn default() -> Self {
        Self {
            close_list: vec![
                "discord.exe".into(),
                "steam.exe".into(),
                "epicgameslauncher.exe".into(),
                "spotify.exe".into(),
            ],
            eco_list: vec![
                "onedrive.exe".into(),
                "teams.exe".into(),
                "slack.exe".into(),
            ],
            active_profile: Some("battery".into()),
            poll_interval_secs: 4,
            switch_power_plan: true,
            auto_start_on_battery: false,
            language: "tr".into(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionEvent {
    pub timestamp_unix: u64,
    pub app_name: String,
    pub kind: String, // "closed" | "blocked" | "eco_on" | "eco_off" | "power_plan" | "auto_start"
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionStatus {
    pub active: bool,
    pub started_at_unix: Option<u64>,
    pub elapsed_secs: u64,
    pub initial_closed_count: u32,
    pub relaunch_blocked_count: u32,
    pub eco_throttled_pids: u32,
    pub eco_throttled_apps: Vec<String>,
    pub power_plan_switched: bool,
    pub events: Vec<SessionEvent>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionSummary {
    pub duration_secs: u64,
    pub initial_closed_count: u32,
    pub relaunch_blocked_count: u32,
    pub eco_restored_pids: u32,
    pub eco_apps_count: u32,
    pub power_plan_restored: bool,
}
