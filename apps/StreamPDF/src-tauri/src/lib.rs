mod pdf_ops;

use pdf_ops::{
    CompressResult, ImageFileInfo, OperationResult, PageDetail, PageInstruction, PdfFileInfo,
    WatermarkOptions,
};
use std::fs;
use std::path::Path;
use std::process::Command;

#[tauri::command]
fn cmd_get_pdf_info(path: String) -> Result<PdfFileInfo, String> {
    pdf_ops::get_pdf_info(&path)
}

#[tauri::command]
fn cmd_get_pdf_pages_detail(path: String) -> Result<Vec<PageDetail>, String> {
    pdf_ops::get_pdf_pages_detail(&path)
}

#[tauri::command]
fn cmd_get_image_info(path: String) -> Result<ImageFileInfo, String> {
    pdf_ops::get_image_info(&path)
}

#[tauri::command]
fn cmd_merge_pdfs(input_paths: Vec<String>, output_path: String) -> Result<OperationResult, String> {
    pdf_ops::merge_pdfs(&input_paths, &output_path)
}

#[tauri::command]
fn cmd_split_pdf_ranges(
    input_path: String,
    ranges: String,
    output_path: String,
) -> Result<OperationResult, String> {
    pdf_ops::split_pdf_ranges(&input_path, &ranges, &output_path)
}

#[tauri::command]
fn cmd_split_pdf_each(
    input_path: String,
    output_dir: String,
) -> Result<OperationResult, String> {
    pdf_ops::split_pdf_each_page(&input_path, &output_dir)
}

#[tauri::command]
fn cmd_organize_pdf(
    input_path: String,
    instructions: Vec<PageInstruction>,
    output_path: String,
) -> Result<OperationResult, String> {
    pdf_ops::organize_pdf(&input_path, &instructions, &output_path)
}

#[tauri::command]
fn cmd_compress_pdf(input_path: String, output_path: String) -> Result<CompressResult, String> {
    pdf_ops::compress_pdf(&input_path, &output_path)
}

#[tauri::command]
fn cmd_images_to_pdf(
    image_paths: Vec<String>,
    page_size: String,
    output_path: String,
) -> Result<OperationResult, String> {
    pdf_ops::images_to_pdf(&image_paths, &page_size, &output_path)
}

#[tauri::command]
fn cmd_protect_pdf(
    input_path: String,
    password: String,
    owner_password: Option<String>,
    output_path: String,
) -> Result<OperationResult, String> {
    pdf_ops::protect_pdf(&input_path, &password, owner_password.as_deref(), &output_path)
}

#[tauri::command]
fn cmd_unlock_pdf(
    input_path: String,
    password: String,
    output_path: String,
) -> Result<OperationResult, String> {
    pdf_ops::unlock_pdf(&input_path, &password, &output_path)
}

#[tauri::command]
fn cmd_apply_watermark(
    input_path: String,
    options: WatermarkOptions,
    output_path: String,
) -> Result<OperationResult, String> {
    pdf_ops::apply_watermark_and_page_numbers(&input_path, &options, &output_path)
}

#[tauri::command]
fn cmd_parse_page_ranges(ranges: String, total_pages: u32) -> Result<Vec<u32>, String> {
    pdf_ops::parse_page_ranges(&ranges, total_pages)
}

#[tauri::command]
fn cmd_read_file_bytes(path: String) -> Result<tauri::ipc::Response, String> {
    let bytes = fs::read(&path).map_err(|e| format!("Failed to read file: {e}"))?;
    Ok(tauri::ipc::Response::new(bytes))
}

#[tauri::command]
fn cmd_save_exported_image(
    output_dir: String,
    file_name: String,
    data: Vec<u8>,
) -> Result<String, String> {
    fs::create_dir_all(&output_dir)
        .map_err(|e| format!("Failed to create output directory: {e}"))?;
    let out_path = Path::new(&output_dir).join(&file_name);
    fs::write(&out_path, &data).map_err(|e| format!("Failed to write image '{file_name}': {e}"))?;
    Ok(out_path.to_string_lossy().to_string())
}

#[tauri::command]
fn cmd_open_path(path: String) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x08000000;
        Command::new("cmd")
            .args(["/C", "start", "", &path])
            .creation_flags(CREATE_NO_WINDOW)
            .spawn()
            .map_err(|e| format!("Failed to open file: {e}"))?;
        Ok(())
    }
    #[cfg(not(target_os = "windows"))]
    {
        Command::new("xdg-open")
            .arg(&path)
            .spawn()
            .map_err(|e| format!("Failed to open file: {e}"))?;
        Ok(())
    }
}

#[tauri::command]
fn cmd_reveal_in_folder(path: String) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        let p = Path::new(&path);
        if p.is_dir() {
            Command::new("explorer")
                .arg(&path)
                .spawn()
                .map_err(|e| format!("Failed to open folder: {e}"))?;
        } else {
            Command::new("explorer")
                .args(["/select,", &path])
                .spawn()
                .map_err(|e| format!("Failed to reveal file: {e}"))?;
        }
        Ok(())
    }
    #[cfg(not(target_os = "windows"))]
    {
        let parent = Path::new(&path)
            .parent()
            .map(|p| p.to_string_lossy().to_string())
            .unwrap_or(path);
        Command::new("xdg-open")
            .arg(&parent)
            .spawn()
            .map_err(|e| format!("Failed to open folder: {e}"))?;
        Ok(())
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![
            cmd_get_pdf_info,
            cmd_get_pdf_pages_detail,
            cmd_get_image_info,
            cmd_merge_pdfs,
            cmd_split_pdf_ranges,
            cmd_split_pdf_each,
            cmd_organize_pdf,
            cmd_compress_pdf,
            cmd_images_to_pdf,
            cmd_protect_pdf,
            cmd_unlock_pdf,
            cmd_apply_watermark,
            cmd_parse_page_ranges,
            cmd_read_file_bytes,
            cmd_save_exported_image,
            cmd_open_path,
            cmd_reveal_in_folder,
        ])
        .run(tauri::generate_context!())
        .expect("error while running StreamPDF");
}
