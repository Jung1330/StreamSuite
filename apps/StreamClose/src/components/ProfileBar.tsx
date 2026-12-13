import { BatteryMedium, BookOpen, Gamepad2 } from "lucide-react";
import { PRESET_PROFILES } from "../data/profiles";
import { PresetProfile } from "../types";
import { Translations } from "../i18n/translations";

interface ProfileBarProps {
  activeProfile: string | null;
  t: Translations;
  onSelectProfile: (profile: PresetProfile) => void;
}

export function ProfileBar({
  activeProfile,
  t,
  onSelectProfile,
}: ProfileBarProps) {
  const meta: Record<
    PresetProfile["id"],
    { label: string; desc: string; icon: typeof BatteryMedium }
  > = {
    battery: {
      label: t.profileBattery,
      desc: t.profileBatteryDesc,
      icon: BatteryMedium,
    },
    focus: {
      label: t.profileFocus,
      desc: t.profileFocusDesc,
      icon: BookOpen,
    },
    gaming: {
      label: t.profileGaming,
      desc: t.profileGamingDesc,
      icon: Gamepad2,
    },
  };

  return (
    <section className="space-y-2.5">
      <div className="flex items-center justify-between">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
          {t.profilesTitle}
        </h2>
        {!activeProfile && (
          <span className="text-[11px] text-zinc-500">{t.customProfile}</span>
        )}
      </div>

      <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
        {PRESET_PROFILES.map((profile) => {
          const info = meta[profile.id];
          const Icon = info.icon;
          const isSelected = activeProfile === profile.id;

          return (
            <button
              key={profile.id}
              type="button"
              onClick={() => onSelectProfile(profile)}
              className={`group flex items-start gap-3 rounded-xl border p-3.5 text-left transition-all cursor-pointer ${
                isSelected
                  ? "border-emerald-500/50 bg-emerald-500/10 shadow-[0_0_20px_-8px_rgba(16,185,129,0.4)]"
                  : "border-zinc-800/80 bg-zinc-900/50 hover:border-zinc-700 hover:bg-zinc-900"
              }`}
            >
              <div
                className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border transition-colors ${
                  isSelected
                    ? "border-emerald-500/40 bg-emerald-500/20 text-emerald-300"
                    : "border-zinc-800 bg-zinc-950 text-zinc-400 group-hover:text-zinc-200"
                }`}
              >
                <Icon className="h-4 w-4" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span
                    className={`text-sm font-semibold ${
                      isSelected ? "text-emerald-200" : "text-zinc-100"
                    }`}
                  >
                    {info.label}
                  </span>
                </div>
                <p className="mt-0.5 line-clamp-2 text-xs text-zinc-400">
                  {info.desc}
                </p>
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );
}
