#[cfg(windows)]
use std::ffi::c_void;
#[cfg(windows)]
use std::mem::size_of;
#[cfg(windows)]
use windows::core::HSTRING;
#[cfg(windows)]
use windows::Globalization::Language;
#[cfg(windows)]
use windows::Graphics::Imaging::{BitmapPixelFormat, SoftwareBitmap};
#[cfg(windows)]
use windows::Media::Ocr::OcrEngine;
#[cfg(windows)]
use windows::Security::Cryptography::CryptographicBuffer;
#[cfg(windows)]
use windows::Win32::Graphics::Gdi::{
    BitBlt, CreateCompatibleBitmap, CreateCompatibleDC, DeleteDC, DeleteObject, GetDC, GetDIBits,
    ReleaseDC, SelectObject, BITMAPINFO, BITMAPINFOHEADER, BI_RGB, DIB_RGB_COLORS, SRCCOPY,
};

#[cfg(windows)]
fn capture_region_bgra(x: i32, y: i32, width: i32, height: i32) -> Result<Vec<u8>, String> {
    if width < 4 || height < 4 {
        return Err("Seçilen alan çok küçük.".to_string());
    }

    unsafe {
        let screen_dc = GetDC(None);
        if screen_dc.is_invalid() {
            return Err("Ekran DC alınamadı.".to_string());
        }

        let mem_dc = CreateCompatibleDC(screen_dc);
        if mem_dc.is_invalid() {
            let _ = ReleaseDC(None, screen_dc);
            return Err("Bellek DC oluşturulamadı.".to_string());
        }

        let bitmap = CreateCompatibleBitmap(screen_dc, width, height);
        if bitmap.is_invalid() {
            let _ = DeleteDC(mem_dc);
            let _ = ReleaseDC(None, screen_dc);
            return Err("Bitmap oluşturulamadı.".to_string());
        }

        let old_obj = SelectObject(mem_dc, bitmap);
        let blt_res = BitBlt(mem_dc, 0, 0, width, height, screen_dc, x, y, SRCCOPY);

        let mut bmi = BITMAPINFO {
            bmiHeader: BITMAPINFOHEADER {
                biSize: size_of::<BITMAPINFOHEADER>() as u32,
                biWidth: width,
                biHeight: -height, // negative for top-down BGRA
                biPlanes: 1,
                biBitCount: 32,
                biCompression: BI_RGB.0,
                biSizeImage: 0,
                biXPelsPerMeter: 0,
                biYPelsPerMeter: 0,
                biClrUsed: 0,
                biClrImportant: 0,
            },
            bmiColors: [Default::default()],
        };

        let mut pixels = vec![0u8; (width as usize) * (height as usize) * 4];
        let lines = if blt_res.is_ok() {
            GetDIBits(
                mem_dc,
                bitmap,
                0,
                height as u32,
                Some(pixels.as_mut_ptr() as *mut c_void),
                &mut bmi,
                DIB_RGB_COLORS,
            )
        } else {
            0
        };

        let _ = SelectObject(mem_dc, old_obj);
        let _ = DeleteObject(bitmap);
        let _ = DeleteDC(mem_dc);
        let _ = ReleaseDC(None, screen_dc);

        if lines == 0 {
            return Err("Ekran bölgesi yakalanamadı.".to_string());
        }

        // Ensure opaque alpha channel (WinRT OCR expects valid alpha in BGRA8)
        for chunk in pixels.chunks_exact_mut(4) {
            chunk[3] = 255;
        }

        Ok(pixels)
    }
}

/// Captures a screen rectangle `(x, y, width, height)` in physical pixels and runs
/// Windows built-in offline WinRT OCR (`Windows.Media.Ocr.OcrEngine`).
#[cfg(windows)]
pub fn recognize_screen_region(x: i32, y: i32, width: i32, height: i32) -> Result<String, String> {
    let bgra = capture_region_bgra(x, y, width, height)?;

    let ibuffer = CryptographicBuffer::CreateFromByteArray(&bgra)
        .map_err(|e| format!("OCR buffer oluşturulamadı: {}", e))?;

    let software_bitmap = SoftwareBitmap::CreateCopyFromBuffer(
        &ibuffer,
        BitmapPixelFormat::Bgra8,
        width,
        height,
    )
    .map_err(|e| format!("OCR bitmap oluşturulamadı: {}", e))?;

    // Prefer user profile languages (includes TR/EN if installed), fall back to en-US
    let engine = OcrEngine::TryCreateFromUserProfileLanguages()
        .or_else(|_| {
            let lang = Language::CreateLanguage(&HSTRING::from("en-US"))?;
            OcrEngine::TryCreateFromLanguage(&lang)
        })
        .map_err(|e| format!("Windows OCR motoru başlatılamadı: {}", e))?;

    let ocr_result = engine
        .RecognizeAsync(&software_bitmap)
        .map_err(|e| format!("OCR başlatılamadı: {}", e))?
        .get()
        .map_err(|e| format!("OCR okuma hatası: {}", e))?;

    let lines = ocr_result
        .Lines()
        .map_err(|e| format!("OCR satırları okunamadı: {}", e))?;

    let mut out_lines = Vec::new();
    for line in lines {
        if let Ok(txt) = line.Text() {
            let s = txt.to_string();
            let trimmed = s.trim();
            if !trimmed.is_empty() {
                out_lines.push(trimmed.to_string());
            }
        }
    }

    if out_lines.is_empty() {
        let fallback = ocr_result
            .Text()
            .map(|h| h.to_string())
            .unwrap_or_default();
        let trimmed = fallback.trim().to_string();
        if trimmed.is_empty() {
            return Err("Seçilen bölgede okunabilir metin bulunamadı.".to_string());
        }
        return Ok(trimmed);
    }

    Ok(out_lines.join("\n"))
}

#[cfg(not(windows))]
pub fn recognize_screen_region(
    _x: i32,
    _y: i32,
    _width: i32,
    _height: i32,
) -> Result<String, String> {
    Err("WinRT OCR yalnızca Windows üzerinde desteklenir.".to_string())
}
