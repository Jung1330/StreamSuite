import { PresetProfile } from "../types";

export const PRESET_PROFILES: PresetProfile[] = [
  {
    id: "battery",
    closeList: [
      "discord.exe",
      "steam.exe",
      "epicgameslauncher.exe",
      "spotify.exe",
      "obs64.exe",
    ],
    ecoList: ["onedrive.exe", "teams.exe", "slack.exe", "dropbox.exe"],
  },
  {
    id: "focus",
    closeList: [
      "discord.exe",
      "steam.exe",
      "epicgameslauncher.exe",
      "telegram.exe",
      "whatsapp.exe",
      "riotclientservices.exe",
    ],
    ecoList: ["spotify.exe", "onedrive.exe", "msedge.exe"],
  },
  {
    id: "gaming",
    closeList: [
      "onedrive.exe",
      "teams.exe",
      "slack.exe",
      "adobeupdateservice.exe",
      "creative cloud.exe",
      "dropbox.exe",
    ],
    ecoList: ["chrome.exe", "msedge.exe", "spotify.exe", "discord.exe"],
  },
];
