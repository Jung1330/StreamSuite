use crate::state::{AppState, AudioDeviceInfo, AudioLevelPayload, CaptureStatusPayload};
use std::sync::atomic::Ordering;
use std::sync::Arc;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter};
use tokio::sync::mpsc;

#[cfg(windows)]
use windows::{
    core::GUID,
    Win32::{
        Devices::FunctionDiscovery::PKEY_Device_FriendlyName,
        Media::{
            Audio::{
                eCapture, eConsole, eRender, IAudioCaptureClient, IAudioClient, IMMDevice,
                IMMDeviceEnumerator, MMDeviceEnumerator, AUDCLNT_BUFFERFLAGS_SILENT,
                AUDCLNT_SHAREMODE_SHARED, AUDCLNT_STREAMFLAGS_LOOPBACK, DEVICE_STATE_ACTIVE,
                WAVEFORMATEX, WAVEFORMATEXTENSIBLE, WAVE_FORMAT_PCM,
            },
            KernelStreaming::WAVE_FORMAT_EXTENSIBLE,
        },
        System::Com::{
            CoCreateInstance, CoInitializeEx, CoTaskMemFree, CoUninitialize, CLSCTX_ALL,
            COINIT_MULTITHREADED, STGM_READ,
        },
    },
};

#[cfg(windows)]
const KSDATAFORMAT_SUBTYPE_IEEE_FLOAT: GUID =
    GUID::from_u128(0x00000003_0000_0010_8000_00aa00389b71);

const TARGET_SAMPLE_RATE: u32 = 16_000;
const WAVE_FORMAT_IEEE_FLOAT_TAG: u16 = 3;

#[derive(Debug, Clone)]
pub struct AudioSegment {
    pub samples: Vec<f32>,
    pub start_ms: u64,
    pub end_ms: u64,
}

#[cfg(windows)]
struct ComGuard;

#[cfg(windows)]
impl ComGuard {
    fn new() -> Self {
        unsafe {
            let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
        }
        Self
    }
}

#[cfg(windows)]
impl Drop for ComGuard {
    fn drop(&mut self) {
        unsafe {
            CoUninitialize();
        }
    }
}

#[cfg(windows)]
unsafe fn device_id_string(dev: &IMMDevice) -> String {
    if let Ok(pwstr) = dev.GetId() {
        let s = pwstr.to_string().unwrap_or_default();
        CoTaskMemFree(Some(pwstr.0 as *const _));
        s
    } else {
        String::new()
    }
}

#[cfg(windows)]
unsafe fn device_friendly_name(dev: &IMMDevice) -> String {
    if let Ok(store) = dev.OpenPropertyStore(STGM_READ) {
        if let Ok(val) = store.GetValue(&PKEY_Device_FriendlyName) {
            let s = val.to_string();
            if !s.is_empty() {
                return s;
            }
        }
    }
    "Audio Device".to_string()
}

#[cfg(windows)]
pub fn list_audio_devices() -> Result<Vec<AudioDeviceInfo>, String> {
    let _com = ComGuard::new();
    let mut devices = Vec::new();

    unsafe {
        let enumerator: IMMDeviceEnumerator =
            CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)
                .map_err(|e| format!("Failed to create MMDeviceEnumerator: {e}"))?;

        for (flow, kind) in [(eRender, "loopback"), (eCapture, "microphone")] {
            let default_id = enumerator
                .GetDefaultAudioEndpoint(flow, eConsole)
                .ok()
                .map(|d| device_id_string(&d))
                .unwrap_or_default();

            if let Ok(collection) = enumerator.EnumAudioEndpoints(flow, DEVICE_STATE_ACTIVE) {
                let count = collection.GetCount().unwrap_or(0);
                for i in 0..count {
                    if let Ok(dev) = collection.Item(i) {
                        let id = device_id_string(&dev);
                        let name = device_friendly_name(&dev);
                        let is_default = !default_id.is_empty() && id == default_id;
                        devices.push(AudioDeviceInfo {
                            id,
                            name,
                            kind: kind.to_string(),
                            is_default,
                        });
                    }
                }
            }
        }
    }

    Ok(devices)
}

#[cfg(not(windows))]
pub fn list_audio_devices() -> Result<Vec<AudioDeviceInfo>, String> {
    Ok(vec![])
}

struct LinearResampler {
    src_rate: f64,
    dst_rate: f64,
    pos: f64,
    prev_sample: f32,
    has_prev: bool,
}

impl LinearResampler {
    fn new(src_rate: u32, dst_rate: u32) -> Self {
        Self {
            src_rate: src_rate as f64,
            dst_rate: dst_rate as f64,
            pos: 0.0,
            prev_sample: 0.0,
            has_prev: false,
        }
    }

    fn process(&mut self, input: &[f32]) -> Vec<f32> {
        if input.is_empty() {
            return Vec::new();
        }
        if (self.src_rate - self.dst_rate).abs() < 1.0 {
            return input.to_vec();
        }

        let step = self.src_rate / self.dst_rate;
        let mut out = Vec::with_capacity(((input.len() as f64) / step) as usize + 2);

        if !self.has_prev {
            self.prev_sample = input[0];
            self.has_prev = true;
        }

        let len = input.len() as f64;
        while self.pos < len {
            let idx = self.pos.floor() as isize;
            let frac = (self.pos - idx as f64) as f32;
            let s0 = if idx <= 0 {
                self.prev_sample
            } else {
                input[(idx - 1) as usize]
            };
            let s1 = input[(idx as usize).min(input.len() - 1)];
            out.push(s0 + (s1 - s0) * frac);
            self.pos += step;
        }

        self.pos -= len;
        self.prev_sample = *input.last().unwrap_or(&0.0);
        out
    }
}

#[cfg(windows)]
fn is_float_format(wf: *const WAVEFORMATEX) -> bool {
    unsafe {
        let tag = (*wf).wFormatTag;
        if tag == WAVE_FORMAT_IEEE_FLOAT_TAG {
            return true;
        }
        if tag as u32 == WAVE_FORMAT_EXTENSIBLE {
            let ext = wf as *const WAVEFORMATEXTENSIBLE;
            let sub: GUID = std::ptr::addr_of!((*ext).SubFormat).read_unaligned();
            return sub == KSDATAFORMAT_SUBTYPE_IEEE_FLOAT;
        }
        false
    }
}

#[cfg(windows)]
fn is_pcm16_format(wf: *const WAVEFORMATEX) -> bool {
    unsafe {
        let tag = (*wf).wFormatTag;
        let bits = (*wf).wBitsPerSample;
        if tag as u32 == WAVE_FORMAT_PCM && bits == 16 {
            return true;
        }
        if tag as u32 == WAVE_FORMAT_EXTENSIBLE && bits == 16 {
            return !is_float_format(wf);
        }
        false
    }
}

#[cfg(windows)]
pub fn run_wasapi_capture(
    app: AppHandle,
    state: Arc<AppState>,
    source_kind: String,
    device_id: Option<String>,
    tx: mpsc::Sender<AudioSegment>,
) {
    let result = wasapi_capture_loop(&app, &state, &source_kind, device_id.as_deref(), &tx);

    state.is_capturing.store(false, Ordering::SeqCst);
    let _ = app.emit(
        "audio-level",
        AudioLevelPayload {
            rms: 0.0,
            speaking: false,
        },
    );

    match result {
        Ok(()) => {
            let _ = app.emit(
                "capture-status",
                CaptureStatusPayload {
                    running: false,
                    message: "Stopped".to_string(),
                },
            );
        }
        Err(err) => {
            let _ = app.emit(
                "capture-status",
                CaptureStatusPayload {
                    running: false,
                    message: format!("Audio error: {err}"),
                },
            );
        }
    }
}

#[cfg(windows)]
fn wasapi_capture_loop(
    app: &AppHandle,
    state: &Arc<AppState>,
    source_kind: &str,
    device_id: Option<&str>,
    tx: &mpsc::Sender<AudioSegment>,
) -> Result<(), String> {
    let _com = ComGuard::new();
    let is_loopback = source_kind != "microphone";
    let flow = if is_loopback { eRender } else { eCapture };

    unsafe {
        let enumerator: IMMDeviceEnumerator =
            CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)
                .map_err(|e| format!("MMDeviceEnumerator error: {e}"))?;

        let device: IMMDevice = if let Some(wanted_id) = device_id.filter(|s| !s.is_empty()) {
            let mut found = None;
            if let Ok(col) = enumerator.EnumAudioEndpoints(flow, DEVICE_STATE_ACTIVE) {
                let count = col.GetCount().unwrap_or(0);
                for i in 0..count {
                    if let Ok(d) = col.Item(i) {
                        if device_id_string(&d) == wanted_id {
                            found = Some(d);
                            break;
                        }
                    }
                }
            }
            match found {
                Some(d) => d,
                None => enumerator
                    .GetDefaultAudioEndpoint(flow, eConsole)
                    .map_err(|e| format!("Default audio endpoint error: {e}"))?,
            }
        } else {
            enumerator
                .GetDefaultAudioEndpoint(flow, eConsole)
                .map_err(|e| format!("Default audio endpoint error: {e}"))?
        };

        let audio_client: IAudioClient = device
            .Activate(CLSCTX_ALL, None)
            .map_err(|e| format!("IAudioClient activate error: {e}"))?;

        let mix_format_ptr = audio_client
            .GetMixFormat()
            .map_err(|e| format!("GetMixFormat error: {e}"))?;

        let channels = (*mix_format_ptr).nChannels.max(1) as usize;
        let sample_rate = (*mix_format_ptr).nSamplesPerSec;
        let is_float = is_float_format(mix_format_ptr);
        let is_pcm16 = is_pcm16_format(mix_format_ptr);

        if !is_float && !is_pcm16 {
            CoTaskMemFree(Some(mix_format_ptr as *const _));
            return Err("Unsupported WASAPI mix format (expected float32 or pcm16)".to_string());
        }

        let stream_flags = if is_loopback {
            AUDCLNT_STREAMFLAGS_LOOPBACK
        } else {
            0
        };

        // 100ms buffer in 100-nanosecond units
        let hns_buffer_duration: i64 = 1_000_000;
        let init_res = audio_client.Initialize(
            AUDCLNT_SHAREMODE_SHARED,
            stream_flags,
            hns_buffer_duration,
            0,
            mix_format_ptr,
            None,
        );
        CoTaskMemFree(Some(mix_format_ptr as *const _));
        init_res.map_err(|e| format!("IAudioClient Initialize error: {e}"))?;

        let capture_client: IAudioCaptureClient = audio_client
            .GetService()
            .map_err(|e| format!("IAudioCaptureClient GetService error: {e}"))?;

        audio_client
            .Start()
            .map_err(|e| format!("IAudioClient Start error: {e}"))?;

        let _ = app.emit(
            "capture-status",
            CaptureStatusPayload {
                running: true,
                message: "Listening".to_string(),
            },
        );

        let mut resampler = LinearResampler::new(sample_rate, TARGET_SAMPLE_RATE);
        let mut speech_buf: Vec<f32> = Vec::with_capacity(TARGET_SAMPLE_RATE as usize * 5);
        let mut in_speech = false;
        let mut silence_samples: usize = 0;
        let mut segment_start_ms: u64 = 0;
        let session_start = Instant::now();
        let mut last_level_emit = Instant::now();

        let silence_limit_samples: usize = (TARGET_SAMPLE_RATE as f32 * 0.6) as usize; // 600ms pause
        let min_speech_samples: usize = (TARGET_SAMPLE_RATE as f32 * 0.5) as usize; // 500ms min
        let overlap_samples: usize = (TARGET_SAMPLE_RATE as f32 * 0.25) as usize; // 250ms tail

        while !state.stop_signal.load(Ordering::Relaxed) {
            std::thread::sleep(Duration::from_millis(15));

            let mut packet_len = capture_client.GetNextPacketSize().unwrap_or(0);
            let mut mono_chunk: Vec<f32> = Vec::new();

            while packet_len > 0 {
                let mut data_ptr: *mut u8 = std::ptr::null_mut();
                let mut num_frames: u32 = 0;
                let mut flags: u32 = 0;

                if capture_client
                    .GetBuffer(&mut data_ptr, &mut num_frames, &mut flags, None, None)
                    .is_err()
                {
                    break;
                }

                let frames = num_frames as usize;
                let is_silent = (flags & (AUDCLNT_BUFFERFLAGS_SILENT.0 as u32)) != 0 || data_ptr.is_null();

                if is_silent {
                    mono_chunk.resize(mono_chunk.len() + frames, 0.0);
                } else if is_float {
                    let slice = std::slice::from_raw_parts(data_ptr as *const f32, frames * channels);
                    mono_chunk.reserve(frames);
                    for f in 0..frames {
                        let mut sum = 0.0f32;
                        for c in 0..channels {
                            sum += slice[f * channels + c];
                        }
                        mono_chunk.push(sum / channels as f32);
                    }
                } else if is_pcm16 {
                    let slice = std::slice::from_raw_parts(data_ptr as *const i16, frames * channels);
                    mono_chunk.reserve(frames);
                    for f in 0..frames {
                        let mut sum = 0.0f32;
                        for c in 0..channels {
                            sum += (slice[f * channels + c] as f32) / 32768.0;
                        }
                        mono_chunk.push(sum / channels as f32);
                    }
                }

                let _ = capture_client.ReleaseBuffer(num_frames);
                packet_len = capture_client.GetNextPacketSize().unwrap_or(0);
            }

            if mono_chunk.is_empty() {
                // During pure loopback silence Windows may send 0 packets; still check trailing speech flush
                if in_speech {
                    silence_samples += (TARGET_SAMPLE_RATE as usize * 15) / 1000;
                    if silence_samples >= silence_limit_samples {
                        if speech_buf.len() >= min_speech_samples {
                            let end_ms = session_start.elapsed().as_millis() as u64;
                            let _ = tx.try_send(AudioSegment {
                                samples: std::mem::take(&mut speech_buf),
                                start_ms: segment_start_ms,
                                end_ms,
                            });
                        } else {
                            speech_buf.clear();
                        }
                        in_speech = false;
                        silence_samples = 0;
                    }
                }
                if last_level_emit.elapsed().as_millis() >= 70 {
                    let _ = app.emit(
                        "audio-level",
                        AudioLevelPayload {
                            rms: 0.0,
                            speaking: false,
                        },
                    );
                    last_level_emit = Instant::now();
                }
                continue;
            }

            let resampled = resampler.process(&mono_chunk);
            if resampled.is_empty() {
                continue;
            }

            let sum_sq: f32 = resampled.iter().map(|s| s * s).sum();
            let rms = (sum_sq / resampled.len() as f32).sqrt();

            let (vad_threshold, window_seconds) = {
                if let Ok(cfg) = state.capture_config.try_read() {
                    (cfg.vad_threshold, cfg.window_seconds.clamp(2.0, 4.0))
                } else {
                    (0.015, 3.0)
                }
            };

            let is_voice = rms >= vad_threshold;

            if last_level_emit.elapsed().as_millis() >= 70 {
                let _ = app.emit(
                    "audio-level",
                    AudioLevelPayload {
                        rms,
                        speaking: is_voice || in_speech,
                    },
                );
                last_level_emit = Instant::now();
            }

            if is_voice {
                if !in_speech {
                    in_speech = true;
                    segment_start_ms = session_start.elapsed().as_millis() as u64;
                }
                silence_samples = 0;
                speech_buf.extend_from_slice(&resampled);
            } else if in_speech {
                speech_buf.extend_from_slice(&resampled);
                silence_samples += resampled.len();

                if silence_samples >= silence_limit_samples {
                    if speech_buf.len() >= min_speech_samples {
                        let end_ms = session_start.elapsed().as_millis() as u64;
                        let _ = tx.try_send(AudioSegment {
                            samples: std::mem::take(&mut speech_buf),
                            start_ms: segment_start_ms,
                            end_ms,
                        });
                    } else {
                        speech_buf.clear();
                    }
                    in_speech = false;
                    silence_samples = 0;
                }
            }

            let max_window_samples = (TARGET_SAMPLE_RATE as f32 * window_seconds) as usize;
            if in_speech && speech_buf.len() >= max_window_samples {
                let end_ms = session_start.elapsed().as_millis() as u64;
                let tail = if speech_buf.len() > overlap_samples {
                    speech_buf[speech_buf.len() - overlap_samples..].to_vec()
                } else {
                    Vec::new()
                };
                let to_send = std::mem::take(&mut speech_buf);
                let _ = tx.try_send(AudioSegment {
                    samples: to_send,
                    start_ms: segment_start_ms,
                    end_ms,
                });
                speech_buf = tail;
                segment_start_ms = end_ms.saturating_sub(250);
            }
        }

        let _ = audio_client.Stop();
    }

    Ok(())
}

#[cfg(not(windows))]
pub fn run_wasapi_capture(
    _app: AppHandle,
    state: Arc<AppState>,
    _source_kind: String,
    _device_id: Option<String>,
    _tx: mpsc::Sender<AudioSegment>,
) {
    state.is_capturing.store(false, Ordering::SeqCst);
}
