export type TranslationProvider = "free" | "deepl" | "openai";
export type UiLang = "tr" | "en";

export interface AppSettings {
  ui_lang: UiLang;
  shortcut: string;
  ocr_shortcut: string;
  writeback_shortcut: string;
  double_ctrl_c: boolean;
  auto_copy_on_shortcut: boolean;
  provider: TranslationProvider;
  default_target: string; // "smart" or ISO code
  deepl_api_key: string;
  deepl_use_pro: boolean;
  openai_api_key: string;
  openai_base_url: string;
  openai_model: string;
}

export interface TranslateRequest {
  text: string;
  source_lang: string;
  target_lang: string;
  save_history: boolean;
}

export interface DictEntry {
  pos: string;
  terms: string[];
}

export interface TranslateResponse {
  source_text: string;
  translated_text: string;
  detected_source_lang: string;
  target_lang: string;
  provider: string;
  cached: boolean;
  latency_ms: number;
  dict_entries: DictEntry[];
}

export interface HistoryItem {
  id: string;
  source_text: string;
  translated_text: string;
  source_lang: string;
  target_lang: string;
  provider: string;
  timestamp: number;
}

export interface VocabItem {
  id: string;
  source_text: string;
  translated_text: string;
  source_lang: string;
  target_lang: string;
  pos_summary: string;
  timestamp: number;
}

export interface ToggleVocabResponse {
  saved: boolean;
  items: VocabItem[];
}

export interface PopupTriggerPayload {
  text: string;
  request_id: number;
}

export interface OpenMainPayload {
  text: string;
  translated_text: string;
  source_lang: string;
  target_lang: string;
}

export interface OcrOverlayPayload {
  vx: number;
  vy: number;
  vw: number;
  vh: number;
}

export interface LanguageOption {
  code: string;
  labelTr: string;
  labelEn: string;
  short: string;
}

export const LANGUAGES: LanguageOption[] = [
  { code: "tr", labelTr: "Türkçe", labelEn: "Turkish", short: "TR" },
  { code: "en", labelTr: "İngilizce", labelEn: "English", short: "EN" },
  { code: "de", labelTr: "Almanca", labelEn: "German", short: "DE" },
  { code: "fr", labelTr: "Fransızca", labelEn: "French", short: "FR" },
  { code: "es", labelTr: "İspanyolca", labelEn: "Spanish", short: "ES" },
  { code: "it", labelTr: "İtalyanca", labelEn: "Italian", short: "IT" },
  { code: "pt", labelTr: "Portekizce", labelEn: "Portuguese", short: "PT" },
  { code: "ru", labelTr: "Rusça", labelEn: "Russian", short: "RU" },
  { code: "ja", labelTr: "Japonca", labelEn: "Japanese", short: "JA" },
  { code: "ko", labelTr: "Korece", labelEn: "Korean", short: "KO" },
  { code: "zh-CN", labelTr: "Çince", labelEn: "Chinese", short: "ZH" },
  { code: "ar", labelTr: "Arapça", labelEn: "Arabic", short: "AR" },
];

export function getLangShort(code: string): string {
  if (!code) return "?";
  const lower = code.toLowerCase();
  if (lower === "auto") return "AUTO";
  if (lower === "smart") return "SMART";
  const found = LANGUAGES.find((l) => l.code.toLowerCase() === lower);
  return found ? found.short : code.toUpperCase().slice(0, 4);
}

export function formatPosLabel(pos: string, uiLang: UiLang): string {
  const norm = pos.trim().toLowerCase();
  const mapTr: Record<string, string> = {
    noun: "isim",
    verb: "fiil",
    adjective: "sıfat",
    adverb: "zarf",
    pronoun: "zamir",
    preposition: "edat",
    conjunction: "bağlaç",
    interjection: "ünlem",
    abbreviation: "kısaltma",
    article: "tanımlık",
  };
  const mapEn: Record<string, string> = {
    noun: "noun",
    verb: "verb",
    adjective: "adj",
    adverb: "adv",
    pronoun: "pron",
    preposition: "prep",
    conjunction: "conj",
    interjection: "interj",
    abbreviation: "abbr",
    article: "art",
  };
  if (uiLang === "tr") {
    return mapTr[norm] ?? norm;
  }
  return mapEn[norm] ?? norm;
}

export function buildPosSummary(entries?: DictEntry[]): string {
  if (!entries || entries.length === 0) return "";
  return entries
    .slice(0, 3)
    .map((e) => `${e.pos}: ${e.terms.slice(0, 3).join(", ")}`)
    .join(" ; ");
}
