import { invoke } from "@tauri-apps/api/core";
import { open, save } from "@tauri-apps/plugin-dialog";
import {
  CompressResult,
  ImageFileInfo,
  OperationResult,
  PageDetail,
  PageInstruction,
  PdfFileInfo,
  WatermarkOptions,
} from "../types";

export async function getPdfInfo(path: string): Promise<PdfFileInfo> {
  return invoke<PdfFileInfo>("cmd_get_pdf_info", { path });
}

export async function getPdfPagesDetail(path: string): Promise<PageDetail[]> {
  return invoke<PageDetail[]>("cmd_get_pdf_pages_detail", { path });
}

export async function getImageInfo(path: string): Promise<ImageFileInfo> {
  return invoke<ImageFileInfo>("cmd_get_image_info", { path });
}

export async function mergePdfs(
  inputPaths: string[],
  outputPath: string
): Promise<OperationResult> {
  return invoke<OperationResult>("cmd_merge_pdfs", { inputPaths, outputPath });
}

export async function splitPdfRanges(
  inputPath: string,
  ranges: string,
  outputPath: string
): Promise<OperationResult> {
  return invoke<OperationResult>("cmd_split_pdf_ranges", {
    inputPath,
    ranges,
    outputPath,
  });
}

export async function splitPdfEach(
  inputPath: string,
  outputDir: string
): Promise<OperationResult> {
  return invoke<OperationResult>("cmd_split_pdf_each", {
    inputPath,
    outputDir,
  });
}

export async function organizePdf(
  inputPath: string,
  instructions: PageInstruction[],
  outputPath: string
): Promise<OperationResult> {
  return invoke<OperationResult>("cmd_organize_pdf", {
    inputPath,
    instructions,
    outputPath,
  });
}

export async function compressPdf(
  inputPath: string,
  outputPath: string
): Promise<CompressResult> {
  return invoke<CompressResult>("cmd_compress_pdf", { inputPath, outputPath });
}

export async function imagesToPdf(
  imagePaths: string[],
  pageSize: "a4" | "fit",
  outputPath: string
): Promise<OperationResult> {
  return invoke<OperationResult>("cmd_images_to_pdf", {
    imagePaths,
    pageSize,
    outputPath,
  });
}

export async function protectPdf(
  inputPath: string,
  password: string,
  ownerPassword: string | null,
  outputPath: string
): Promise<OperationResult> {
  return invoke<OperationResult>("cmd_protect_pdf", {
    inputPath,
    password,
    ownerPassword,
    outputPath,
  });
}

export async function unlockPdf(
  inputPath: string,
  password: string,
  outputPath: string
): Promise<OperationResult> {
  return invoke<OperationResult>("cmd_unlock_pdf", {
    inputPath,
    password,
    outputPath,
  });
}

export async function applyWatermark(
  inputPath: string,
  options: WatermarkOptions,
  outputPath: string
): Promise<OperationResult> {
  return invoke<OperationResult>("cmd_apply_watermark", {
    inputPath,
    options,
    outputPath,
  });
}

export async function parsePageRanges(
  ranges: string,
  totalPages: number
): Promise<number[]> {
  return invoke<number[]>("cmd_parse_page_ranges", { ranges, totalPages });
}

export async function readFileBytes(path: string): Promise<Uint8Array> {
  const buf = await invoke<ArrayBuffer>("cmd_read_file_bytes", { path });
  return new Uint8Array(buf);
}

export async function saveExportedImage(
  outputDir: string,
  fileName: string,
  data: Uint8Array
): Promise<string> {
  return invoke<string>("cmd_save_exported_image", {
    outputDir,
    fileName,
    data: Array.from(data),
  });
}

export async function openPath(path: string): Promise<void> {
  return invoke("cmd_open_path", { path });
}

export async function revealInFolder(path: string): Promise<void> {
  return invoke("cmd_reveal_in_folder", { path });
}

export async function pickPdfFiles(multiple: boolean): Promise<string[]> {
  const selected = await open({
    multiple,
    filters: [{ name: "PDF", extensions: ["pdf"] }],
  });
  if (!selected) return [];
  return Array.isArray(selected) ? selected : [selected];
}

export async function pickImageFiles(): Promise<string[]> {
  const selected = await open({
    multiple: true,
    filters: [{ name: "Images", extensions: ["png", "jpg", "jpeg", "webp"] }],
  });
  if (!selected) return [];
  return Array.isArray(selected) ? selected : [selected];
}

export async function pickSavePdfPath(defaultPath: string): Promise<string | null> {
  const selected = await save({
    defaultPath,
    filters: [{ name: "PDF", extensions: ["pdf"] }],
  });
  return selected ?? null;
}

export async function pickOutputFolder(): Promise<string | null> {
  const selected = await open({
    directory: true,
    multiple: false,
  });
  if (!selected || Array.isArray(selected)) return null;
  return selected;
}

export function isPdfPath(path: string): boolean {
  return path.toLowerCase().endsWith(".pdf");
}

export function isImagePath(path: string): boolean {
  const lower = path.toLowerCase();
  return (
    lower.endsWith(".png") ||
    lower.endsWith(".jpg") ||
    lower.endsWith(".jpeg") ||
    lower.endsWith(".webp")
  );
}

export function stripExtension(filename: string): string {
  const idx = filename.lastIndexOf(".");
  return idx > 0 ? filename.slice(0, idx) : filename;
}
