use crate::state::TranscriptEntry;
use std::fs;

fn format_srt_time(ms: u64) -> String {
    let total_secs = ms / 1000;
    let millis = ms % 1000;
    let hours = total_secs / 3600;
    let minutes = (total_secs % 3600) / 60;
    let seconds = total_secs % 60;
    format!("{hours:02}:{minutes:02}:{seconds:02},{millis:03}")
}

pub fn build_txt(entries: &[TranscriptEntry], include_translation: bool) -> String {
    let mut out = String::new();
    for entry in entries {
        out.push_str(&format!("[{}] {}\n", entry.time_label, entry.original));
        if include_translation {
            if let Some(ref tr) = entry.translated {
                if !tr.trim().is_empty() && tr.trim() != entry.original.trim() {
                    out.push_str(&format!("          -> {}\n", tr.trim()));
                }
            }
        }
    }
    out
}

pub fn build_srt(entries: &[TranscriptEntry], mode: &str) -> String {
    let mut out = String::new();
    for (idx, entry) in entries.iter().enumerate() {
        let start = format_srt_time(entry.start_ms);
        let end = format_srt_time(entry.end_ms.max(entry.start_ms + 1500));
        out.push_str(&format!("{}\n{} --> {}\n", idx + 1, start, end));

        match mode {
            "translated" => {
                if let Some(ref tr) = entry.translated {
                    out.push_str(tr.trim());
                } else {
                    out.push_str(entry.original.trim());
                }
            }
            "original" => {
                out.push_str(entry.original.trim());
            }
            _ => {
                out.push_str(entry.original.trim());
                if let Some(ref tr) = entry.translated {
                    if !tr.trim().is_empty() && tr.trim() != entry.original.trim() {
                        out.push('\n');
                        out.push_str(tr.trim());
                    }
                }
            }
        }
        out.push_str("\n\n");
    }
    out
}

pub fn save_transcript_dialog(
    entries: &[TranscriptEntry],
    format: &str,
    display_mode: &str,
) -> Result<Option<String>, String> {
    let (ext, filter_name, content) = match format {
        "srt" => ("srt", "SubRip Subtitle (*.srt)", build_srt(entries, display_mode)),
        _ => ("txt", "Text File (*.txt)", build_txt(entries, true)),
    };

    let default_name = format!(
        "StreamSub_{}.{}",
        chrono::Local::now().format("%Y%m%d_%H%M%S"),
        ext
    );

    let file = rfd::FileDialog::new()
        .add_filter(filter_name, &[ext])
        .set_file_name(&default_name)
        .save_file();

    if let Some(path) = file {
        fs::write(&path, content).map_err(|e| format!("Failed to write file: {e}"))?;
        Ok(Some(path.to_string_lossy().to_string()))
    } else {
        Ok(None)
    }
}
