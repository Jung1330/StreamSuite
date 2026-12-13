import type { Language } from "../../shared/types";

export interface TemplateOptions {
  speed: number;
  language: Language;
  previewMode?: boolean;
}

export interface LiveTemplate {
  setPaused(paused: boolean): void;
  setOptions(opts: Partial<TemplateOptions>): void;
  renderSingleFrame(): void;
  destroy(): void;
}
