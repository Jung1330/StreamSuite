export type Lang = "tr" | "en";

export type TabId =
  | "merge"
  | "split"
  | "organize"
  | "compress"
  | "images"
  | "pdfToImages"
  | "watermark"
  | "protect";

export interface PdfFileInfo {
  path: string;
  name: string;
  sizeBytes: number;
  pageCount: number;
  isEncrypted: boolean;
}

export interface PageDetail {
  pageNumber: number;
  rotation: number;
  widthPt: number;
  heightPt: number;
}

export interface ImageFileInfo {
  path: string;
  name: string;
  sizeBytes: number;
  width: number;
  height: number;
}

export interface OperationResult {
  outputPath: string;
  outputFiles: string[];
  sizeBytes: number;
  pageCount: number;
}

export interface CompressResult {
  outputPath: string;
  originalSize: number;
  newSize: number;
  savedBytes: number;
  savedPercent: number;
  pageCount: number;
}

export interface PageInstruction {
  pageNumber: number;
  rotation: number;
  deleted: boolean;
}

export interface WatermarkOptions {
  enableWatermark: boolean;
  watermarkText: string;
  watermarkOpacity: number;
  watermarkAngle: number;
  watermarkFontSize: number;
  watermarkColor: [number, number, number];
  enablePageNumbers: boolean;
  pageNumberPosition:
    | "bottom-left"
    | "bottom-center"
    | "bottom-right"
    | "top-left"
    | "top-center"
    | "top-right";
  pageNumberFormat: "x_of_n" | "x";
  pageNumberFontSize: number;
  pageNumberOpacity: number;
}
