use base64::Engine;
use std::collections::HashMap;
use std::ffi::OsStr;
use std::os::windows::ffi::OsStrExt;
use std::sync::{Mutex, OnceLock};
use windows::core::PCWSTR;
use windows::Win32::Graphics::Gdi::{
    DeleteObject, GetDC, GetDIBits, GetObjectW, ReleaseDC, BITMAP, BITMAPINFO, BITMAPINFOHEADER,
    BI_RGB, DIB_RGB_COLORS, HBITMAP,
};
use windows::Win32::UI::Shell::ExtractIconExW;
use windows::Win32::UI::WindowsAndMessaging::{DestroyIcon, GetIconInfo, HICON, ICONINFO};

static ICON_CACHE: OnceLock<Mutex<HashMap<String, Option<String>>>> = OnceLock::new();

fn cache() -> &'static Mutex<HashMap<String, Option<String>>> {
    ICON_CACHE.get_or_init(|| Mutex::new(HashMap::new()))
}

pub fn get_exe_icon_data_url(exe_path: &str) -> Option<String> {
    let key = exe_path.to_ascii_lowercase();
    if let Ok(guard) = cache().lock() {
        if let Some(cached) = guard.get(&key) {
            return cached.clone();
        }
    }

    let extracted = extract_icon_png_data_url(exe_path);
    if let Ok(mut guard) = cache().lock() {
        if guard.len() > 512 {
            guard.clear();
        }
        guard.insert(key, extracted.clone());
    }
    extracted
}

fn extract_icon_png_data_url(exe_path: &str) -> Option<String> {
    let wide: Vec<u16> = OsStr::new(exe_path)
        .encode_wide()
        .chain(std::iter::once(0))
        .collect();

    unsafe {
        let mut large_icon = HICON::default();
        let count = ExtractIconExW(
            PCWSTR(wide.as_ptr()),
            0,
            Some(&mut large_icon),
            None,
            1,
        );
        if count == 0 || large_icon.is_invalid() {
            return None;
        }

        let result = hicon_to_png_bytes(large_icon);
        let _ = DestroyIcon(large_icon);

        result.map(|png_bytes| {
            let b64 = base64::engine::general_purpose::STANDARD.encode(png_bytes);
            format!("data:image/png;base64,{b64}")
        })
    }
}

unsafe fn hicon_to_png_bytes(icon: HICON) -> Option<Vec<u8>> {
    let mut icon_info = ICONINFO::default();
    if GetIconInfo(icon, &mut icon_info).is_err() {
        return None;
    }

    struct Cleanup {
        color: HBITMAP,
        mask: HBITMAP,
    }
    impl Drop for Cleanup {
        fn drop(&mut self) {
            unsafe {
                if !self.color.is_invalid() {
                    let _ = DeleteObject(self.color);
                }
                if !self.mask.is_invalid() {
                    let _ = DeleteObject(self.mask);
                }
            }
        }
    }
    let _cleanup = Cleanup {
        color: icon_info.hbmColor,
        mask: icon_info.hbmMask,
    };

    if icon_info.hbmColor.is_invalid() {
        return None;
    }

    let mut bmp = BITMAP::default();
    let got = GetObjectW(
        icon_info.hbmColor,
        std::mem::size_of::<BITMAP>() as i32,
        Some(&mut bmp as *mut _ as *mut _),
    );
    if got == 0 || bmp.bmWidth <= 0 || bmp.bmHeight <= 0 {
        return None;
    }

    let width = bmp.bmWidth as u32;
    let height = bmp.bmHeight as u32;
    if width > 256 || height > 256 {
        return None;
    }

    let hdc = GetDC(None);
    if hdc.is_invalid() {
        return None;
    }

    let mut bmi = BITMAPINFO {
        bmiHeader: BITMAPINFOHEADER {
            biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
            biWidth: width as i32,
            biHeight: -(height as i32), // top-down DIB
            biPlanes: 1,
            biBitCount: 32,
            biCompression: BI_RGB.0,
            ..Default::default()
        },
        ..Default::default()
    };

    let pixel_count = (width as usize) * (height as usize);
    let mut bgra = vec![0u8; pixel_count * 4];
    let lines = GetDIBits(
        hdc,
        icon_info.hbmColor,
        0,
        height,
        Some(bgra.as_mut_ptr() as *mut _),
        &mut bmi,
        DIB_RGB_COLORS,
    );

    // Check if alpha channel is completely zero (legacy icon relying on hbmMask)
    let has_alpha = bgra.chunks_exact(4).any(|px| px[3] != 0);
    let mut mask_buf = vec![0u8; pixel_count * 4];
    let mut used_mask = false;

    if !has_alpha && !icon_info.hbmMask.is_invalid() {
        let mut mask_bmi = bmi;
        let mask_lines = GetDIBits(
            hdc,
            icon_info.hbmMask,
            0,
            height,
            Some(mask_buf.as_mut_ptr() as *mut _),
            &mut mask_bmi,
            DIB_RGB_COLORS,
        );
        if mask_lines > 0 {
            used_mask = true;
        }
    }

    let _ = ReleaseDC(None, hdc);

    if lines == 0 {
        return None;
    }

    // Convert BGRA -> RGBA
    let mut rgba = Vec::with_capacity(pixel_count * 4);
    for i in 0..pixel_count {
        let base = i * 4;
        let b = bgra[base];
        let g = bgra[base + 1];
        let r = bgra[base + 2];
        let a = if has_alpha {
            bgra[base + 3]
        } else if used_mask {
            // In icon mask: white (255) = transparent, black (0) = opaque
            if mask_buf[base] > 127 { 0 } else { 255 }
        } else {
            255
        };
        rgba.push(r);
        rgba.push(g);
        rgba.push(b);
        rgba.push(a);
    }

    let mut out = Vec::new();
    {
        let mut encoder = png::Encoder::new(&mut out, width, height);
        encoder.set_color(png::ColorType::Rgba);
        encoder.set_depth(png::BitDepth::Eight);
        let mut writer = encoder.write_header().ok()?;
        writer.write_image_data(&rgba).ok()?;
    }
    Some(out)
}
