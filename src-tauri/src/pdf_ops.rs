use flate2::write::ZlibEncoder;
use flate2::Compression;
use image::codecs::jpeg::JpegEncoder;
use image::ColorType;
use lopdf::content::{Content, Operation};
use lopdf::encryption::{EncryptionState, EncryptionVersion, Permissions};
use lopdf::{dictionary, Bookmark, Dictionary, Document, Object, ObjectId, Stream, StringFormat};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet};
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PdfFileInfo {
    pub path: String,
    pub name: String,
    pub size_bytes: u64,
    pub page_count: u32,
    pub is_encrypted: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PageDetail {
    pub page_number: u32,
    pub rotation: i64,
    pub width_pt: f64,
    pub height_pt: f64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImageFileInfo {
    pub path: String,
    pub name: String,
    pub size_bytes: u64,
    pub width: u32,
    pub height: u32,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OperationResult {
    pub output_path: String,
    pub output_files: Vec<String>,
    pub size_bytes: u64,
    pub page_count: u32,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CompressResult {
    pub output_path: String,
    pub original_size: u64,
    pub new_size: u64,
    pub saved_bytes: u64,
    pub saved_percent: f64,
    pub page_count: u32,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PageInstruction {
    pub page_number: u32,
    pub rotation: i64,
    pub deleted: bool,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WatermarkOptions {
    pub enable_watermark: bool,
    pub watermark_text: String,
    pub watermark_opacity: f32,
    pub watermark_angle: f32,
    pub watermark_font_size: f32,
    pub watermark_color: [f32; 3],
    pub enable_page_numbers: bool,
    pub page_number_position: String,
    pub page_number_format: String,
    pub page_number_font_size: f32,
    pub page_number_opacity: f32,
}

fn file_name_of(path: &str) -> String {
    Path::new(path)
        .file_name()
        .map(|s| s.to_string_lossy().to_string())
        .unwrap_or_else(|| path.to_string())
}

pub fn get_pdf_info(path: &str) -> Result<PdfFileInfo, String> {
    let meta = fs::metadata(path).map_err(|e| format!("Failed to read file metadata: {e}"))?;
    let doc = Document::load(path)
        .map_err(|e| format!("Invalid or unsupported PDF ({}): {e}", file_name_of(path)))?;
    let is_encrypted = doc.is_encrypted();
    let page_count = doc.get_pages().len() as u32;
    Ok(PdfFileInfo {
        path: path.to_string(),
        name: file_name_of(path),
        size_bytes: meta.len(),
        page_count,
        is_encrypted,
    })
}

fn get_inherited_attr<'a>(doc: &'a Document, page_id: ObjectId, key: &[u8]) -> Option<&'a Object> {
    let mut current_id = Some(page_id);
    let mut depth = 0;
    while let Some(id) = current_id {
        if depth > 32 {
            break;
        }
        depth += 1;
        if let Ok(Object::Dictionary(dict)) = doc.get_object(id) {
            if let Ok(val) = dict.get(key) {
                return Some(val);
            }
            current_id = dict.get(b"Parent").ok().and_then(|o| o.as_reference().ok());
        } else {
            break;
        }
    }
    None
}

fn extract_media_box(doc: &Document, page_id: ObjectId) -> (f64, f64) {
    if let Some(obj) = get_inherited_attr(doc, page_id, b"MediaBox") {
        let arr_opt = match obj {
            Object::Array(a) => Some(a),
            Object::Reference(r) => doc.get_object(*r).ok().and_then(|o| o.as_array().ok()),
            _ => None,
        };
        if let Some(arr) = arr_opt {
            if arr.len() >= 4 {
                let to_f64 = |o: &Object| -> f64 {
                    match o {
                        Object::Integer(i) => *i as f64,
                        Object::Real(f) => *f as f64,
                        _ => 0.0,
                    }
                };
                let w = (to_f64(&arr[2]) - to_f64(&arr[0])).abs();
                let h = (to_f64(&arr[3]) - to_f64(&arr[1])).abs();
                if w > 0.0 && h > 0.0 {
                    return (w, h);
                }
            }
        }
    }
    (595.28, 841.89)
}

fn extract_rotation(doc: &Document, page_id: ObjectId) -> i64 {
    if let Some(Object::Integer(rot)) = get_inherited_attr(doc, page_id, b"Rotate") {
        return rot.rem_euclid(360);
    }
    0
}

pub fn get_pdf_pages_detail(path: &str) -> Result<Vec<PageDetail>, String> {
    let doc = Document::load(path).map_err(|e| format!("Failed to load PDF: {e}"))?;
    let pages = doc.get_pages();
    let mut details = Vec::with_capacity(pages.len());
    for (page_num, page_id) in pages {
        let rotation = extract_rotation(&doc, page_id);
        let (width_pt, height_pt) = extract_media_box(&doc, page_id);
        details.push(PageDetail {
            page_number: page_num,
            rotation,
            width_pt,
            height_pt,
        });
    }
    Ok(details)
}

pub fn get_image_info(path: &str) -> Result<ImageFileInfo, String> {
    let meta = fs::metadata(path).map_err(|e| format!("Failed to read image metadata: {e}"))?;
    let (width, height) = image::image_dimensions(path)
        .map_err(|e| format!("Unsupported or corrupted image ({}): {e}", file_name_of(path)))?;
    Ok(ImageFileInfo {
        path: path.to_string(),
        name: file_name_of(path),
        size_bytes: meta.len(),
        width,
        height,
    })
}

/// Flatten inherited `/MediaBox`, `/Resources`, `/Rotate`, `/CropBox` onto each page
/// before modifying or stripping parent `/Pages` trees.
fn materialize_inherited_page_attrs(doc: &mut Document) {
    let page_ids: Vec<ObjectId> = doc.get_pages().values().copied().collect();
    let keys: [&[u8]; 4] = [b"MediaBox", b"Resources", b"Rotate", b"CropBox"];

    for page_id in page_ids {
        let mut inherited_values: Vec<(&[u8], Object)> = Vec::new();
        for key in &keys {
            let has_own = doc
                .get_object(page_id)
                .ok()
                .and_then(|o| o.as_dict().ok())
                .map(|d| d.has(*key))
                .unwrap_or(false);
            if !has_own {
                if let Some(val) = get_inherited_attr(doc, page_id, key) {
                    inherited_values.push((*key, val.clone()));
                }
            }
        }
        if !inherited_values.is_empty() {
            if let Ok(Object::Dictionary(dict)) = doc.get_object_mut(page_id) {
                for (key, val) in inherited_values {
                    dict.set(key, val);
                }
            }
        }
    }
}

pub fn merge_pdfs(input_paths: &[String], output_path: &str) -> Result<OperationResult, String> {
    if input_paths.len() < 2 {
        return Err("Please select at least 2 PDF files to merge.".to_string());
    }

    let mut max_id = 1u32;
    let mut documents_pages: BTreeMap<ObjectId, Object> = BTreeMap::new();
    let mut ordered_page_ids: Vec<ObjectId> = Vec::new();
    let mut documents_objects: BTreeMap<ObjectId, Object> = BTreeMap::new();
    let mut merged = Document::with_version("1.5");
    let mut bookmarks: Vec<(String, ObjectId)> = Vec::new();

    for path in input_paths {
        let mut doc = Document::load(path)
            .map_err(|e| format!("Failed to load '{}': {e}", file_name_of(path)))?;
        materialize_inherited_page_attrs(&mut doc);
        doc.renumber_objects_with(max_id);
        max_id = doc.max_id + 1;

        let pages = doc.get_pages();
        if let Some((_, &first_page_id)) = pages.iter().next() {
            let title = Path::new(path)
                .file_stem()
                .map(|s| s.to_string_lossy().to_string())
                .unwrap_or_else(|| "Document".to_string());
            bookmarks.push((title, first_page_id));
        }

        for (_, object_id) in pages {
            if let Ok(obj) = doc.get_object(object_id) {
                ordered_page_ids.push(object_id);
                documents_pages.insert(object_id, obj.clone());
            }
        }
        documents_objects.extend(doc.objects);
    }

    if ordered_page_ids.is_empty() {
        return Err("No pages found in the selected PDF files.".to_string());
    }

    let mut catalog_object: Option<(ObjectId, Object)> = None;
    let mut pages_object: Option<(ObjectId, Object)> = None;

    for (object_id, object) in documents_objects {
        match object.type_name().unwrap_or(b"") {
            b"Catalog" => {
                if catalog_object.is_none() {
                    catalog_object = Some((object_id, object));
                }
            }
            b"Pages" => {
                if let Ok(dictionary) = object.as_dict() {
                    let mut dictionary = dictionary.clone();
                    if let Some((_, ref existing)) = pages_object {
                        if let Ok(old_dict) = existing.as_dict() {
                            dictionary.extend(old_dict);
                        }
                    }
                    pages_object = Some((
                        pages_object.map(|(id, _)| id).unwrap_or(object_id),
                        Object::Dictionary(dictionary),
                    ));
                }
            }
            b"Page" => {}
            b"Outlines" | b"Outline" => {}
            _ => {
                merged.objects.insert(object_id, object);
            }
        }
    }

    let pages_id = pages_object
        .as_ref()
        .map(|(id, _)| *id)
        .unwrap_or_else(|| merged.new_object_id());

    for page_id in &ordered_page_ids {
        if let Some(obj) = documents_pages.get(page_id) {
            if let Ok(dict) = obj.as_dict() {
                let mut dict = dict.clone();
                dict.set("Parent", pages_id);
                merged.objects.insert(*page_id, Object::Dictionary(dict));
            }
        }
    }

    let kids: Vec<Object> = ordered_page_ids
        .iter()
        .map(|id| Object::Reference(*id))
        .collect();
    let total_pages = kids.len() as u32;

    let pages_dict = dictionary! {
        "Type" => "Pages",
        "Count" => total_pages as i64,
        "Kids" => kids,
    };
    merged.objects.insert(pages_id, Object::Dictionary(pages_dict));

    let catalog_id = catalog_object
        .as_ref()
        .map(|(id, _)| *id)
        .unwrap_or_else(|| merged.new_object_id());

    let catalog_dict = dictionary! {
        "Type" => "Catalog",
        "Pages" => pages_id,
    };
    merged.objects.insert(catalog_id, Object::Dictionary(catalog_dict));
    merged.trailer.set("Root", catalog_id);

    for (title, target_page) in bookmarks {
        merged.add_bookmark(Bookmark::new(title, [0.0, 0.0, 0.0], 0, target_page), None);
    }

    merged.max_id = merged.objects.len() as u32;
    merged.renumber_objects();
    merged.adjust_zero_pages();
    merged.prune_objects();
    merged.compress();

    merged
        .save(output_path)
        .map_err(|e| format!("Failed to save merged PDF: {e}"))?;

    let size_bytes = fs::metadata(output_path).map(|m| m.len()).unwrap_or(0);
    Ok(OperationResult {
        output_path: output_path.to_string(),
        output_files: vec![output_path.to_string()],
        size_bytes,
        page_count: total_pages,
    })
}

pub fn parse_page_ranges(ranges: &str, total_pages: u32) -> Result<Vec<u32>, String> {
    let trimmed = ranges.trim();
    if trimmed.is_empty() {
        return Err("Please enter a page range (e.g. 1-3, 5, 8-10).".to_string());
    }

    let mut selected = BTreeSet::new();
    for part in trimmed.split(',') {
        let token = part.trim();
        if token.is_empty() {
            continue;
        }
        if let Some((start_s, end_s)) = token.split_once('-') {
            let start: u32 = start_s
                .trim()
                .parse()
                .map_err(|_| format!("Invalid page number in range '{token}'."))?;
            let end: u32 = end_s
                .trim()
                .parse()
                .map_err(|_| format!("Invalid page number in range '{token}'."))?;
            if start == 0 || end == 0 || start > end || end > total_pages {
                return Err(format!(
                    "Range '{token}' is out of bounds (document has {total_pages} pages)."
                ));
            }
            for p in start..=end {
                selected.insert(p);
            }
        } else {
            let page: u32 = token
                .parse()
                .map_err(|_| format!("Invalid page number '{token}'."))?;
            if page == 0 || page > total_pages {
                return Err(format!(
                    "Page {page} is out of bounds (document has {total_pages} pages)."
                ));
            }
            selected.insert(page);
        }
    }

    if selected.is_empty() {
        return Err("No valid pages specified.".to_string());
    }

    Ok(selected.into_iter().collect())
}

pub fn split_pdf_ranges(
    input_path: &str,
    ranges: &str,
    output_path: &str,
) -> Result<OperationResult, String> {
    let mut doc = Document::load(input_path).map_err(|e| format!("Failed to load PDF: {e}"))?;
    let total_pages = doc.get_pages().len() as u32;
    let keep_pages = parse_page_ranges(ranges, total_pages)?;
    let keep_set: BTreeSet<u32> = keep_pages.iter().copied().collect();

    let to_delete: Vec<u32> = (1..=total_pages)
        .filter(|p| !keep_set.contains(p))
        .collect();

    if !to_delete.is_empty() {
        doc.delete_pages(&to_delete);
    }
    doc.prune_objects();
    doc.renumber_objects();
    doc.compress();
    doc.save(output_path)
        .map_err(|e| format!("Failed to save split PDF: {e}"))?;

    let size_bytes = fs::metadata(output_path).map(|m| m.len()).unwrap_or(0);
    Ok(OperationResult {
        output_path: output_path.to_string(),
        output_files: vec![output_path.to_string()],
        size_bytes,
        page_count: keep_pages.len() as u32,
    })
}

pub fn split_pdf_each_page(
    input_path: &str,
    output_dir: &str,
) -> Result<OperationResult, String> {
    let base_doc = Document::load(input_path).map_err(|e| format!("Failed to load PDF: {e}"))?;
    let total_pages = base_doc.get_pages().len() as u32;
    if total_pages == 0 {
        return Err("The selected PDF has no pages.".to_string());
    }

    fs::create_dir_all(output_dir)
        .map_err(|e| format!("Failed to create output directory: {e}"))?;

    let stem = Path::new(input_path)
        .file_stem()
        .map(|s| s.to_string_lossy().to_string())
        .unwrap_or_else(|| "page".to_string());

    let digits = total_pages.to_string().len().max(2);
    let mut output_files = Vec::with_capacity(total_pages as usize);
    let mut total_size = 0u64;

    for page_num in 1..=total_pages {
        let mut single = base_doc.clone();
        let to_delete: Vec<u32> = (1..=total_pages).filter(|&p| p != page_num).collect();
        if !to_delete.is_empty() {
            single.delete_pages(&to_delete);
        }
        single.prune_objects();
        single.renumber_objects();
        single.compress();

        let file_name = format!("{stem}_page_{page_num:0width$}.pdf", width = digits);
        let out_file: PathBuf = Path::new(output_dir).join(file_name);
        single
            .save(&out_file)
            .map_err(|e| format!("Failed to save page {page_num}: {e}"))?;

        total_size += fs::metadata(&out_file).map(|m| m.len()).unwrap_or(0);
        output_files.push(out_file.to_string_lossy().to_string());
    }

    Ok(OperationResult {
        output_path: output_dir.to_string(),
        output_files,
        size_bytes: total_size,
        page_count: total_pages,
    })
}

/// Reorder, rotate, and/or delete pages according to the exact order of `instructions`.
pub fn organize_pdf(
    input_path: &str,
    instructions: &[PageInstruction],
    output_path: &str,
) -> Result<OperationResult, String> {
    let mut doc = Document::load(input_path).map_err(|e| format!("Failed to load PDF: {e}"))?;
    materialize_inherited_page_attrs(&mut doc);

    let pages_map = doc.get_pages();
    let total_pages = pages_map.len() as u32;

    let mut ordered_kept_ids: Vec<ObjectId> = Vec::new();
    for inst in instructions {
        if inst.deleted || inst.page_number == 0 || inst.page_number > total_pages {
            continue;
        }
        if let Some(&page_id) = pages_map.get(&inst.page_number) {
            let delta = inst.rotation.rem_euclid(360);
            if delta != 0 {
                let current = extract_rotation(&doc, page_id);
                let next_rot = (current + delta).rem_euclid(360);
                if let Ok(Object::Dictionary(dict)) = doc.get_object_mut(page_id) {
                    dict.set("Rotate", Object::Integer(next_rot));
                }
            }
            ordered_kept_ids.push(page_id);
        }
    }

    if ordered_kept_ids.is_empty() {
        return Err("Cannot delete all pages. At least one page must remain.".to_string());
    }

    // Find the root Pages object ID from the Catalog
    let root_id = doc
        .trailer
        .get(b"Root")
        .and_then(|o| o.as_reference())
        .map_err(|_| "Invalid PDF: missing /Root catalog.".to_string())?;
    let pages_root_id = doc
        .get_object(root_id)
        .and_then(|o| o.as_dict())
        .and_then(|d| d.get(b"Pages"))
        .and_then(|o| o.as_reference())
        .map_err(|_| "Invalid PDF: missing /Pages root.".to_string())?;

    // Point every kept page directly to the root Pages node
    for &page_id in &ordered_kept_ids {
        if let Ok(Object::Dictionary(dict)) = doc.get_object_mut(page_id) {
            dict.set("Parent", Object::Reference(pages_root_id));
        }
    }

    let kept_count = ordered_kept_ids.len() as u32;
    let kids: Vec<Object> = ordered_kept_ids
        .into_iter()
        .map(Object::Reference)
        .collect();

    doc.objects.insert(
        pages_root_id,
        Object::Dictionary(dictionary! {
            "Type" => "Pages",
            "Count" => kept_count as i64,
            "Kids" => kids,
        }),
    );

    doc.prune_objects();
    doc.renumber_objects();
    doc.compress();
    doc.save(output_path)
        .map_err(|e| format!("Failed to save organized PDF: {e}"))?;

    let size_bytes = fs::metadata(output_path).map(|m| m.len()).unwrap_or(0);
    Ok(OperationResult {
        output_path: output_path.to_string(),
        output_files: vec![output_path.to_string()],
        size_bytes,
        page_count: kept_count,
    })
}

fn recompress_stream_best(stream: &mut Stream) {
    let filter_name = stream
        .dict
        .get(b"Filter")
        .ok()
        .and_then(|o| o.as_name().ok())
        .map(|s| String::from_utf8_lossy(s).to_string());

    let has_decode_parms = stream.dict.has(b"DecodeParms");

    match filter_name.as_deref() {
        None => {
            if stream.content.len() < 32 {
                return;
            }
            let mut encoder = ZlibEncoder::new(Vec::new(), Compression::best());
            if encoder.write_all(&stream.content).is_ok() {
                if let Ok(compressed) = encoder.finish() {
                    if compressed.len() < stream.content.len() {
                        stream.dict.set("Filter", Object::Name(b"FlateDecode".to_vec()));
                        stream.set_content(compressed);
                    }
                }
            }
        }
        Some("FlateDecode") if !has_decode_parms => {
            if let Ok(decompressed) = stream.decompressed_content() {
                let mut encoder = ZlibEncoder::new(Vec::new(), Compression::best());
                if encoder.write_all(&decompressed).is_ok() {
                    if let Ok(recompressed) = encoder.finish() {
                        if recompressed.len() < stream.content.len() {
                            stream.set_content(recompressed);
                        }
                    }
                }
            }
        }
        _ => {}
    }
}

pub fn compress_pdf(input_path: &str, output_path: &str) -> Result<CompressResult, String> {
    let original_size = fs::metadata(input_path)
        .map_err(|e| format!("Failed to read file size: {e}"))?
        .len();

    let mut doc = Document::load(input_path).map_err(|e| format!("Failed to load PDF: {e}"))?;
    let page_count = doc.get_pages().len() as u32;

    doc.prune_objects();
    doc.delete_zero_length_streams();

    let obj_ids: Vec<ObjectId> = doc.objects.keys().copied().collect();
    for id in obj_ids {
        if let Some(Object::Stream(stream)) = doc.objects.get_mut(&id) {
            recompress_stream_best(stream);
        }
    }

    doc.renumber_objects();
    doc.save(output_path)
        .map_err(|e| format!("Failed to save compressed PDF: {e}"))?;

    let mut new_size = fs::metadata(output_path)
        .map(|m| m.len())
        .unwrap_or(original_size);

    if new_size > original_size {
        fs::copy(input_path, output_path)
            .map_err(|e| format!("Failed to write output PDF: {e}"))?;
        new_size = original_size;
    }

    let saved_bytes = original_size.saturating_sub(new_size);
    let saved_percent = if original_size > 0 {
        (saved_bytes as f64 / original_size as f64) * 100.0
    } else {
        0.0
    };

    Ok(CompressResult {
        output_path: output_path.to_string(),
        original_size,
        new_size,
        saved_bytes,
        saved_percent,
        page_count,
    })
}

pub fn images_to_pdf(
    image_paths: &[String],
    page_size: &str,
    output_path: &str,
) -> Result<OperationResult, String> {
    if image_paths.is_empty() {
        return Err("Please add at least one image.".to_string());
    }

    let mut doc = Document::with_version("1.5");
    let pages_id = doc.new_object_id();
    let mut page_ids: Vec<ObjectId> = Vec::with_capacity(image_paths.len());

    const A4_W: f32 = 595.28;
    const A4_H: f32 = 841.89;
    const A4_MARGIN: f32 = 24.0;

    for path in image_paths {
        let dyn_img = image::open(path)
            .map_err(|e| format!("Failed to decode image '{}': {e}", file_name_of(path)))?;
        let rgba = dyn_img.to_rgba8();
        let (img_w, img_h) = rgba.dimensions();

        let mut rgb_bytes = Vec::with_capacity((img_w * img_h * 3) as usize);
        for px in rgba.pixels() {
            let a = px[3] as u32;
            let inv_a = 255 - a;
            let r = ((px[0] as u32 * a + 255 * inv_a) / 255) as u8;
            let g = ((px[1] as u32 * a + 255 * inv_a) / 255) as u8;
            let b = ((px[2] as u32 * a + 255 * inv_a) / 255) as u8;
            rgb_bytes.push(r);
            rgb_bytes.push(g);
            rgb_bytes.push(b);
        }

        let mut jpeg_buf = Vec::new();
        let mut encoder = JpegEncoder::new_with_quality(&mut jpeg_buf, 92);
        encoder
            .encode(&rgb_bytes, img_w, img_h, ColorType::Rgb8.into())
            .map_err(|e| format!("Failed to encode image '{}': {e}", file_name_of(path)))?;

        let img_stream = Stream::new(
            dictionary! {
                "Type" => "XObject",
                "Subtype" => "Image",
                "Width" => img_w as i64,
                "Height" => img_h as i64,
                "ColorSpace" => "DeviceRGB",
                "BitsPerComponent" => 8,
                "Filter" => "DCTDecode",
            },
            jpeg_buf,
        );
        let img_id = doc.add_object(img_stream);

        let (page_w, page_h, draw_x, draw_y, draw_w, draw_h) = if page_size == "a4" {
            let max_w = A4_W - 2.0 * A4_MARGIN;
            let max_h = A4_H - 2.0 * A4_MARGIN;
            let scale = (max_w / img_w as f32).min(max_h / img_h as f32);
            let dw = img_w as f32 * scale;
            let dh = img_h as f32 * scale;
            let dx = (A4_W - dw) * 0.5;
            let dy = (A4_H - dh) * 0.5;
            (A4_W, A4_H, dx, dy, dw, dh)
        } else {
            let pw = (img_w as f32 * 72.0 / 96.0).max(1.0);
            let ph = (img_h as f32 * 72.0 / 96.0).max(1.0);
            (pw, ph, 0.0, 0.0, pw, ph)
        };

        let content = Content {
            operations: vec![
                Operation::new("q", vec![]),
                Operation::new(
                    "cm",
                    vec![
                        draw_w.into(),
                        0.0f32.into(),
                        0.0f32.into(),
                        draw_h.into(),
                        draw_x.into(),
                        draw_y.into(),
                    ],
                ),
                Operation::new("Do", vec![Object::Name(b"Im0".to_vec())]),
                Operation::new("Q", vec![]),
            ],
        };
        let content_bytes = content
            .encode()
            .map_err(|e| format!("Failed to encode PDF page content: {e}"))?;
        let content_id = doc.add_object(Stream::new(dictionary! {}, content_bytes));

        let resources = dictionary! {
            "XObject" => dictionary! {
                "Im0" => img_id,
            },
        };

        let page_id = doc.add_object(dictionary! {
            "Type" => "Page",
            "Parent" => pages_id,
            "MediaBox" => vec![0.0f32.into(), 0.0f32.into(), page_w.into(), page_h.into()],
            "Resources" => resources,
            "Contents" => content_id,
        });
        page_ids.push(page_id);
    }

    let total_pages = page_ids.len() as u32;
    let kids: Vec<Object> = page_ids.into_iter().map(Object::Reference).collect();
    doc.objects.insert(
        pages_id,
        Object::Dictionary(dictionary! {
            "Type" => "Pages",
            "Count" => total_pages as i64,
            "Kids" => kids,
        }),
    );

    let catalog_id = doc.add_object(dictionary! {
        "Type" => "Catalog",
        "Pages" => pages_id,
    });
    doc.trailer.set("Root", catalog_id);
    doc.compress();
    doc.save(output_path)
        .map_err(|e| format!("Failed to save PDF: {e}"))?;

    let size_bytes = fs::metadata(output_path).map(|m| m.len()).unwrap_or(0);
    Ok(OperationResult {
        output_path: output_path.to_string(),
        output_files: vec![output_path.to_string()],
        size_bytes,
        page_count: total_pages,
    })
}

/// Add an open password (128-bit RC4 V2/R3, universally supported by all PDF viewers)
pub fn protect_pdf(
    input_path: &str,
    user_password: &str,
    owner_password: Option<&str>,
    output_path: &str,
) -> Result<OperationResult, String> {
    if user_password.is_empty() {
        return Err("Password cannot be empty.".to_string());
    }

    let mut doc = Document::load(input_path).map_err(|e| format!("Failed to load PDF: {e}"))?;
    if doc.is_encrypted() {
        return Err("This PDF is already password-protected. Unlock it first.".to_string());
    }

    let page_count = doc.get_pages().len() as u32;

    // Ensure trailer has a 16-byte /ID array required by Standard Security Handler V2
    if doc.trailer.get(b"ID").is_err() {
        let mut id_bytes = [0u8; 16];
        let seed = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0x53747265616d5044u128);
        let seed_bytes = seed.to_le_bytes();
        id_bytes.copy_from_slice(&seed_bytes);
        doc.trailer.set(
            "ID",
            Object::Array(vec![
                Object::String(id_bytes.to_vec(), StringFormat::Hexadecimal),
                Object::String(id_bytes.to_vec(), StringFormat::Hexadecimal),
            ]),
        );
    }

    let effective_owner = owner_password
        .filter(|s| !s.is_empty())
        .unwrap_or(user_password);

    let state = EncryptionState::try_from(EncryptionVersion::V2 {
        document: &doc,
        owner_password: effective_owner,
        user_password,
        key_length: 128,
        permissions: Permissions::all(),
    })
    .map_err(|e| format!("Failed to initialize PDF encryption: {e}"))?;

    doc.encrypt(&state)
        .map_err(|e| format!("Failed to encrypt PDF: {e}"))?;

    doc.save(output_path)
        .map_err(|e| format!("Failed to save protected PDF: {e}"))?;

    let size_bytes = fs::metadata(output_path).map(|m| m.len()).unwrap_or(0);
    Ok(OperationResult {
        output_path: output_path.to_string(),
        output_files: vec![output_path.to_string()],
        size_bytes,
        page_count,
    })
}

/// Permanently remove password protection from an encrypted PDF
pub fn unlock_pdf(
    input_path: &str,
    password: &str,
    output_path: &str,
) -> Result<OperationResult, String> {
    let probe = Document::load(input_path).map_err(|e| format!("Failed to load PDF: {e}"))?;
    if !probe.is_encrypted() {
        return Err("This PDF is not password-protected.".to_string());
    }

    let mut doc = Document::load_with_password(input_path, password)
        .map_err(|e| format!("Failed to unlock PDF (check password): {e}"))?;

    if doc.is_encrypted() {
        doc.decrypt(password)
            .map_err(|e| format!("Failed to unlock PDF (check password): {e}"))?;
    }

    // Ensure /Encrypt reference is stripped from trailer so the saved copy is permanently unlocked
    if let Ok(enc_ref) = doc.trailer.remove(b"Encrypt").ok_or(()).and_then(|o| o.as_reference().map_err(|_| ())) {
        doc.objects.remove(&enc_ref);
    }

    let page_count = doc.get_pages().len() as u32;
    doc.save(output_path)
        .map_err(|e| format!("Failed to save unlocked PDF: {e}"))?;

    let size_bytes = fs::metadata(output_path).map(|m| m.len()).unwrap_or(0);
    Ok(OperationResult {
        output_path: output_path.to_string(),
        output_files: vec![output_path.to_string()],
        size_bytes,
        page_count,
    })
}

/// Encode text into WinAnsiEncoding bytes for standard Type1 Helvetica.
/// Standard Latin-1 chars (including ö, ü, ç, Ö, Ü, Ç) map directly;
/// Turkish-specific letters absent from WinAnsi are cleanly normalized.
fn encode_winansi(text: &str) -> Vec<u8> {
    let mut out = Vec::with_capacity(text.len());
    for ch in text.chars() {
        let mapped = match ch {
            'ğ' => 'g',
            'Ğ' => 'G',
            'ş' => 's',
            'Ş' => 'S',
            'ı' => 'i',
            'İ' => 'I',
            c => c,
        };
        let code = mapped as u32;
        if (0x20..=0x7E).contains(&code) || (0xA0..=0xFF).contains(&code) {
            out.push(code as u8);
        } else {
            out.push(b'?');
        }
    }
    out
}

/// Add text watermark and/or automatic page numbers (`1 / N`) to all pages.
pub fn apply_watermark_and_page_numbers(
    input_path: &str,
    opts: &WatermarkOptions,
    output_path: &str,
) -> Result<OperationResult, String> {
    if !opts.enable_watermark && !opts.enable_page_numbers {
        return Err("Enable at least a watermark or page numbers.".to_string());
    }
    if opts.enable_watermark && opts.watermark_text.trim().is_empty() {
        return Err("Watermark text cannot be empty.".to_string());
    }

    let mut doc = Document::load(input_path).map_err(|e| format!("Failed to load PDF: {e}"))?;
    if doc.is_encrypted() {
        return Err("This PDF is password-protected. Unlock it first.".to_string());
    }

    materialize_inherited_page_attrs(&mut doc);

    let font_id = doc.add_object(dictionary! {
        "Type" => "Font",
        "Subtype" => "Type1",
        "BaseFont" => "Helvetica-Bold",
        "Encoding" => "WinAnsiEncoding",
    });

    let wm_opacity = opts.watermark_opacity.clamp(0.05, 1.0);
    let pn_opacity = opts.page_number_opacity.clamp(0.1, 1.0);

    let wm_gs_id = doc.add_object(dictionary! {
        "Type" => "ExtGState",
        "ca" => wm_opacity,
        "CA" => wm_opacity,
    });
    let pn_gs_id = doc.add_object(dictionary! {
        "Type" => "ExtGState",
        "ca" => pn_opacity,
        "CA" => pn_opacity,
    });

    let pages: Vec<(u32, ObjectId)> = doc.get_pages().into_iter().collect();
    let total_pages = pages.len() as u32;
    if total_pages == 0 {
        return Err("The selected PDF has no pages.".to_string());
    }

    for (page_num, page_id) in pages {
        let (pw, ph) = extract_media_box(&doc, page_id);
        let pw_f = pw as f32;
        let ph_f = ph as f32;

        let mut ops: Vec<Operation> = Vec::new();

        if opts.enable_watermark {
            let wm_bytes = encode_winansi(opts.watermark_text.trim());
            let font_size = opts.watermark_font_size.clamp(12.0, 140.0);
            let angle_rad = opts.watermark_angle.to_radians();
            let cos_a = angle_rad.cos();
            let sin_a = angle_rad.sin();

            // Approximate centered text offset (Helvetica-Bold avg glyph width ~0.58 * font_size)
            let est_w = wm_bytes.len() as f32 * font_size * 0.56;
            let est_h = font_size * 0.35;
            let cx = pw_f * 0.5;
            let cy = ph_f * 0.5;
            let tx = cx - (est_w * 0.5 * cos_a - est_h * sin_a);
            let ty = cy - (est_w * 0.5 * sin_a + est_h * cos_a);

            let [r, g, b] = opts.watermark_color;
            ops.push(Operation::new("q", vec![]));
            ops.push(Operation::new("gs", vec![Object::Name(b"GS_SPDF_WM".to_vec())]));
            ops.push(Operation::new(
                "rg",
                vec![r.clamp(0.0, 1.0).into(), g.clamp(0.0, 1.0).into(), b.clamp(0.0, 1.0).into()],
            ));
            ops.push(Operation::new("BT", vec![]));
            ops.push(Operation::new(
                "Tf",
                vec![Object::Name(b"F_SPDF".to_vec()), font_size.into()],
            ));
            ops.push(Operation::new(
                "Tm",
                vec![
                    cos_a.into(),
                    sin_a.into(),
                    (-sin_a).into(),
                    cos_a.into(),
                    tx.into(),
                    ty.into(),
                ],
            ));
            ops.push(Operation::new(
                "Tj",
                vec![Object::String(wm_bytes, StringFormat::Literal)],
            ));
            ops.push(Operation::new("ET", vec![]));
            ops.push(Operation::new("Q", vec![]));
        }

        if opts.enable_page_numbers {
            let label = if opts.page_number_format == "x" {
                format!("{page_num}")
            } else {
                format!("{page_num} / {total_pages}")
            };
            let pn_bytes = encode_winansi(&label);
            let font_size = opts.page_number_font_size.clamp(8.0, 32.0);
            let est_w = pn_bytes.len() as f32 * font_size * 0.55;
            let margin_x = 32.0f32;
            let margin_y = 24.0f32;

            let (px, py) = match opts.page_number_position.as_str() {
                "bottom-left" => (margin_x, margin_y),
                "bottom-right" => ((pw_f - margin_x - est_w).max(8.0), margin_y),
                "top-left" => (margin_x, (ph_f - margin_y - font_size).max(8.0)),
                "top-center" => (((pw_f - est_w) * 0.5).max(8.0), (ph_f - margin_y - font_size).max(8.0)),
                "top-right" => ((pw_f - margin_x - est_w).max(8.0), (ph_f - margin_y - font_size).max(8.0)),
                _ => (((pw_f - est_w) * 0.5).max(8.0), margin_y), // bottom-center
            };

            ops.push(Operation::new("q", vec![]));
            ops.push(Operation::new("gs", vec![Object::Name(b"GS_SPDF_PN".to_vec())]));
            ops.push(Operation::new("rg", vec![0.18f32.into(), 0.20f32.into(), 0.24f32.into()]));
            ops.push(Operation::new("BT", vec![]));
            ops.push(Operation::new(
                "Tf",
                vec![Object::Name(b"F_SPDF".to_vec()), font_size.into()],
            ));
            ops.push(Operation::new(
                "Tm",
                vec![
                    1.0f32.into(),
                    0.0f32.into(),
                    0.0f32.into(),
                    1.0f32.into(),
                    px.into(),
                    py.into(),
                ],
            ));
            ops.push(Operation::new(
                "Tj",
                vec![Object::String(pn_bytes, StringFormat::Literal)],
            ));
            ops.push(Operation::new("ET", vec![]));
            ops.push(Operation::new("Q", vec![]));
        }

        let overlay_bytes = Content { operations: ops }
            .encode()
            .map_err(|e| format!("Failed to encode overlay stream: {e}"))?;
        let overlay_id = doc.add_object(Stream::new(dictionary! {}, overlay_bytes));

        // Ensure page /Resources has our /Font and /ExtGState entries (resolving indirect Resources if needed)
        let res_ref_opt = doc
            .get_object(page_id)
            .ok()
            .and_then(|o| o.as_dict().ok())
            .and_then(|d| d.get(b"Resources").ok())
            .and_then(|o| o.as_reference().ok());

        let mut resources_dict = if let Some(res_id) = res_ref_opt {
            doc.get_object(res_id)
                .ok()
                .and_then(|o| o.as_dict().ok())
                .cloned()
                .unwrap_or_else(Dictionary::new)
        } else {
            doc.get_object(page_id)
                .ok()
                .and_then(|o| o.as_dict().ok())
                .and_then(|d| d.get(b"Resources").ok())
                .and_then(|o| o.as_dict().ok())
                .cloned()
                .unwrap_or_else(Dictionary::new)
        };

        // Merge /Font
        let mut font_dict = match resources_dict.get(b"Font").ok() {
            Some(Object::Dictionary(d)) => d.clone(),
            Some(Object::Reference(r)) => doc
                .get_object(*r)
                .ok()
                .and_then(|o| o.as_dict().ok())
                .cloned()
                .unwrap_or_else(Dictionary::new),
            _ => Dictionary::new(),
        };
        font_dict.set("F_SPDF", Object::Reference(font_id));
        resources_dict.set("Font", Object::Dictionary(font_dict));

        // Merge /ExtGState
        let mut gs_dict = match resources_dict.get(b"ExtGState").ok() {
            Some(Object::Dictionary(d)) => d.clone(),
            Some(Object::Reference(r)) => doc
                .get_object(*r)
                .ok()
                .and_then(|o| o.as_dict().ok())
                .cloned()
                .unwrap_or_else(Dictionary::new),
            _ => Dictionary::new(),
        };
        gs_dict.set("GS_SPDF_WM", Object::Reference(wm_gs_id));
        gs_dict.set("GS_SPDF_PN", Object::Reference(pn_gs_id));
        resources_dict.set("ExtGState", Object::Dictionary(gs_dict));

        // Wrap existing /Contents with q ... Q safety by prepending a save-state and restoring before overlay
        let existing_contents = doc
            .get_object(page_id)
            .ok()
            .and_then(|o| o.as_dict().ok())
            .and_then(|d| d.get(b"Contents").ok())
            .cloned();

        let new_contents = match existing_contents {
            Some(Object::Array(mut arr)) => {
                let q_id = doc.add_object(Stream::new(dictionary! {}, b"q\n".to_vec()));
                let cap_q_id = doc.add_object(Stream::new(dictionary! {}, b"\nQ\n".to_vec()));
                let mut wrapped = Vec::with_capacity(arr.len() + 3);
                wrapped.push(Object::Reference(q_id));
                wrapped.append(&mut arr);
                wrapped.push(Object::Reference(cap_q_id));
                wrapped.push(Object::Reference(overlay_id));
                Object::Array(wrapped)
            }
            Some(Object::Reference(orig_ref)) => {
                let q_id = doc.add_object(Stream::new(dictionary! {}, b"q\n".to_vec()));
                let cap_q_id = doc.add_object(Stream::new(dictionary! {}, b"\nQ\n".to_vec()));
                Object::Array(vec![
                    Object::Reference(q_id),
                    Object::Reference(orig_ref),
                    Object::Reference(cap_q_id),
                    Object::Reference(overlay_id),
                ])
            }
            _ => Object::Reference(overlay_id),
        };

        if let Ok(Object::Dictionary(page_dict)) = doc.get_object_mut(page_id) {
            page_dict.set("Resources", Object::Dictionary(resources_dict));
            page_dict.set("Contents", new_contents);
        }
    }

    doc.compress();
    doc.save(output_path)
        .map_err(|e| format!("Failed to save watermarked PDF: {e}"))?;

    let size_bytes = fs::metadata(output_path).map(|m| m.len()).unwrap_or(0);
    Ok(OperationResult {
        output_path: output_path.to_string(),
        output_files: vec![output_path.to_string()],
        size_bytes,
        page_count: total_pages,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::env;

    fn create_sample_pdf(path: &Path, num_pages: u32, add_uncompressed_bloat: bool) {
        let mut doc = Document::with_version("1.5");
        let pages_id = doc.new_object_id();
        let mut kids = Vec::new();
        for i in 0..num_pages {
            let mut text = format!("BT /F1 12 Tf 72 720 Td (Page {}) Tj ET\n", i + 1);
            if add_uncompressed_bloat {
                for _ in 0..400 {
                    text.push_str("% repeated comment line for compression test\n");
                }
            }
            let content_id = doc.add_object(Stream::new(dictionary! {}, text.into_bytes()));
            let page_id = doc.add_object(dictionary! {
                "Type" => "Page",
                "Parent" => pages_id,
                "MediaBox" => vec![0.into(), 0.into(), 595.into(), 842.into()],
                "Contents" => content_id,
            });
            kids.push(Object::Reference(page_id));
        }
        doc.objects.insert(
            pages_id,
            Object::Dictionary(dictionary! {
                "Type" => "Pages",
                "Count" => num_pages as i64,
                "Kids" => kids,
            }),
        );
        let catalog_id = doc.add_object(dictionary! {
            "Type" => "Catalog",
            "Pages" => pages_id,
        });
        doc.trailer.set("Root", catalog_id);
        doc.save(path).unwrap();
    }

    #[test]
    fn test_parse_page_ranges() {
        assert_eq!(
            parse_page_ranges("1-3, 5, 8-10", 10).unwrap(),
            vec![1, 2, 3, 5, 8, 9, 10]
        );
        assert!(parse_page_ranges("0-2", 5).is_err());
        assert!(parse_page_ranges("4-2", 5).is_err());
        assert!(parse_page_ranges("6", 5).is_err());
    }

    #[test]
    fn test_merge_split_organize_compress_and_images() {
        let tmp = env::temp_dir().join("streampdf_unit_tests_v2");
        let _ = fs::remove_dir_all(&tmp);
        fs::create_dir_all(&tmp).unwrap();

        let p1 = tmp.join("a.pdf");
        let p2 = tmp.join("b.pdf");
        create_sample_pdf(&p1, 2, false);
        create_sample_pdf(&p2, 3, true);

        // 1. Merge
        let merged = tmp.join("merged.pdf");
        let res = merge_pdfs(
            &[
                p1.to_string_lossy().to_string(),
                p2.to_string_lossy().to_string(),
            ],
            &merged.to_string_lossy(),
        )
        .unwrap();
        assert_eq!(res.page_count, 5);
        assert_eq!(get_pdf_info(&merged.to_string_lossy()).unwrap().page_count, 5);

        // 2. Split by ranges
        let split_range = tmp.join("split_range.pdf");
        let res = split_pdf_ranges(
            &merged.to_string_lossy(),
            "1-2, 5",
            &split_range.to_string_lossy(),
        )
        .unwrap();
        assert_eq!(res.page_count, 3);

        // 3. Split each page
        let split_dir = tmp.join("each_pages");
        let res =
            split_pdf_each_page(&merged.to_string_lossy(), &split_dir.to_string_lossy()).unwrap();
        assert_eq!(res.output_files.len(), 5);

        // 4. Organize (reorder [5, 1, 3, 4], delete page 2, rotate)
        let organized = tmp.join("organized.pdf");
        let instructions = vec![
            PageInstruction { page_number: 5, rotation: 270, deleted: false },
            PageInstruction { page_number: 1, rotation: 90, deleted: false },
            PageInstruction { page_number: 2, rotation: 0, deleted: true },
            PageInstruction { page_number: 3, rotation: 180, deleted: false },
            PageInstruction { page_number: 4, rotation: 0, deleted: false },
        ];
        let res = organize_pdf(
            &merged.to_string_lossy(),
            &instructions,
            &organized.to_string_lossy(),
        )
        .unwrap();
        assert_eq!(res.page_count, 4);
        let details = get_pdf_pages_detail(&organized.to_string_lossy()).unwrap();
        assert_eq!(details[0].rotation, 270);
        assert_eq!(details[1].rotation, 90);
        assert_eq!(details[2].rotation, 180);
        assert_eq!(details[3].rotation, 0);

        // 5. Compress
        let compressed = tmp.join("compressed.pdf");
        let comp = compress_pdf(&p2.to_string_lossy(), &compressed.to_string_lossy()).unwrap();
        assert!(comp.new_size < comp.original_size);
        assert!(comp.saved_percent > 50.0);

        // 6. Images to PDF
        let img_path = tmp.join("sample.png");
        let img = image::RgbaImage::from_pixel(120, 80, image::Rgba([244, 63, 94, 255]));
        img.save(&img_path).unwrap();

        let img_pdf_a4 = tmp.join("img_a4.pdf");
        let res = images_to_pdf(
            &[img_path.to_string_lossy().to_string()],
            "a4",
            &img_pdf_a4.to_string_lossy(),
        )
        .unwrap();
        assert_eq!(res.page_count, 1);

        // 7. Protect & Unlock
        let locked = tmp.join("locked.pdf");
        let res = protect_pdf(
            &p1.to_string_lossy(),
            "secret123",
            None,
            &locked.to_string_lossy(),
        )
        .unwrap();
        assert_eq!(res.page_count, 2);
        assert!(get_pdf_info(&locked.to_string_lossy()).unwrap().is_encrypted);

        let unlocked_fail = tmp.join("unlocked_fail.pdf");
        assert!(unlock_pdf(
            &locked.to_string_lossy(),
            "wrongpass",
            &unlocked_fail.to_string_lossy()
        )
        .is_err());

        let unlocked = tmp.join("unlocked.pdf");
        let res = unlock_pdf(
            &locked.to_string_lossy(),
            "secret123",
            &unlocked.to_string_lossy(),
        )
        .unwrap();
        assert_eq!(res.page_count, 2);
        assert!(!get_pdf_info(&unlocked.to_string_lossy()).unwrap().is_encrypted);

        // 8. Watermark & Page Numbers
        let watermarked = tmp.join("watermarked.pdf");
        let wm_opts = WatermarkOptions {
            enable_watermark: true,
            watermark_text: "GİZLİ / CONFIDENTIAL".to_string(),
            watermark_opacity: 0.25,
            watermark_angle: 45.0,
            watermark_font_size: 48.0,
            watermark_color: [0.9, 0.1, 0.2],
            enable_page_numbers: true,
            page_number_position: "bottom-center".to_string(),
            page_number_format: "x_of_n".to_string(),
            page_number_font_size: 11.0,
            page_number_opacity: 0.85,
        };
        let res = apply_watermark_and_page_numbers(
            &p1.to_string_lossy(),
            &wm_opts,
            &watermarked.to_string_lossy(),
        )
        .unwrap();
        assert_eq!(res.page_count, 2);
        assert_eq!(
            get_pdf_info(&watermarked.to_string_lossy()).unwrap().page_count,
            2
        );

        let _ = fs::remove_dir_all(&tmp);
    }
}
