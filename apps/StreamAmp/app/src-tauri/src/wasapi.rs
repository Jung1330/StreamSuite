pub fn classify_device_kind(name: &str) -> String {
    let lower = name.to_ascii_lowercase();
    if lower.contains("bluetooth")
        || lower.contains("airpods")
        || lower.contains("buds")
        || lower.contains("hands-free")
    {
        "bluetooth".to_string()
    } else if lower.contains("headphone")
        || lower.contains("headset")
        || lower.contains("kulak")
        || lower.contains("earphone")
        || lower.contains("hyperx")
        || lower.contains("arctis")
        || lower.contains("razer")
        || lower.contains("logitech g")
    {
        "headphones".to_string()
    } else if lower.contains("hdmi")
        || lower.contains("displayport")
        || lower.contains("nvidia")
        || lower.contains("amd high definition")
        || lower.contains("monitor")
        || lower.contains("tv")
    {
        "monitor".to_string()
    } else if lower.contains("speaker")
        || lower.contains("hoparl")
        || lower.contains("realtek")
        || lower.contains("soundbar")
    {
        "speaker".to_string()
    } else {
        "audio".to_string()
    }
}

#[cfg(windows)]
mod win_impl {
    use super::classify_device_kind;
    use crate::models::{AudioDevice, PeakData};
    use windows::Win32::Devices::FunctionDiscovery::PKEY_Device_FriendlyName;
    use windows::Win32::Foundation::RPC_E_CHANGED_MODE;
    use windows::Win32::Media::Audio::Endpoints::{IAudioEndpointVolume, IAudioMeterInformation};
    use windows::Win32::Media::Audio::{
        eConsole, eRender, IMMDevice, IMMDeviceEnumerator, MMDeviceEnumerator, DEVICE_STATE_ACTIVE,
    };
    use windows::Win32::System::Com::StructuredStorage::PropVariantToStringAlloc;
    use windows::Win32::System::Com::{
        CoCreateInstance, CoInitializeEx, CoTaskMemFree, CoUninitialize, CLSCTX_ALL,
        COINIT_MULTITHREADED, STGM_READ,
    };

    struct ComGuard {
        should_uninit: bool,
    }

    impl ComGuard {
        fn init() -> Result<Self, ()> {
            unsafe {
                let hr = CoInitializeEx(None, COINIT_MULTITHREADED);
                if hr.is_ok() {
                    Ok(Self { should_uninit: true })
                } else if hr == RPC_E_CHANGED_MODE {
                    Ok(Self { should_uninit: false })
                } else {
                    Err(())
                }
            }
        }
    }

    impl Drop for ComGuard {
        fn drop(&mut self) {
            if self.should_uninit {
                unsafe {
                    CoUninitialize();
                }
            }
        }
    }

    unsafe fn get_device_id(device: &IMMDevice) -> Option<String> {
        let pwstr = device.GetId().ok()?;
        let s = pwstr.to_string().ok();
        CoTaskMemFree(Some(pwstr.0 as *const _));
        s
    }

    unsafe fn get_device_friendly_name(device: &IMMDevice) -> String {
        let Ok(store) = device.OpenPropertyStore(STGM_READ) else {
            return "Audio Device".to_string();
        };
        let Ok(prop) = store.GetValue(&PKEY_Device_FriendlyName) else {
            return "Audio Device".to_string();
        };
        match PropVariantToStringAlloc(&prop) {
            Ok(pwstr) => {
                let name = pwstr
                    .to_string()
                    .unwrap_or_else(|_| "Audio Device".to_string());
                CoTaskMemFree(Some(pwstr.0 as *const _));
                if name.trim().is_empty() {
                    "Audio Device".to_string()
                } else {
                    name
                }
            }
            Err(_) => "Audio Device".to_string(),
        }
    }

    pub fn list_playback_devices() -> Vec<AudioDevice> {
        let Ok(_com) = ComGuard::init() else {
            return Vec::new();
        };

        unsafe {
            let Ok(enumerator): Result<IMMDeviceEnumerator, _> =
                CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)
            else {
                return Vec::new();
            };

            let default_id = enumerator
                .GetDefaultAudioEndpoint(eRender, eConsole)
                .ok()
                .and_then(|d| get_device_id(&d));

            let Ok(collection) = enumerator.EnumAudioEndpoints(eRender, DEVICE_STATE_ACTIVE) else {
                return Vec::new();
            };

            let Ok(count) = collection.GetCount() else {
                return Vec::new();
            };

            let mut devices = Vec::with_capacity(count as usize);
            for idx in 0..count {
                let Ok(device) = collection.Item(idx) else {
                    continue;
                };
                let Some(id) = get_device_id(&device) else {
                    continue;
                };
                let name = get_device_friendly_name(&device);
                let is_default = default_id.as_deref() == Some(id.as_str());
                let kind = classify_device_kind(&name);
                devices.push(AudioDevice {
                    id,
                    name,
                    is_default,
                    kind,
                });
            }

            // Put default device first for clean UX
            devices.sort_by(|a, b| b.is_default.cmp(&a.is_default).then(a.name.cmp(&b.name)));
            devices
        }
    }

    pub fn read_device_peak(
        target_device_id: Option<&str>,
    ) -> (PeakData, Option<(String, String)>) {
        let Ok(_com) = ComGuard::init() else {
            return (PeakData::default(), None);
        };

        unsafe {
            let Ok(enumerator): Result<IMMDeviceEnumerator, _> =
                CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)
            else {
                return (PeakData::default(), None);
            };

            let default_dev = enumerator.GetDefaultAudioEndpoint(eRender, eConsole).ok();
            let default_info = default_dev.as_ref().and_then(|d| {
                let id = get_device_id(d)?;
                let name = get_device_friendly_name(d);
                Some((id, name))
            });

            // Choose requested device if provided and still active, else default device
            let active_device = target_device_id
                .and_then(|id| {
                    let wide: Vec<u16> = id.encode_utf16().chain(std::iter::once(0)).collect();
                    enumerator
                        .GetDevice(windows::core::PCWSTR(wide.as_ptr()))
                        .ok()
                })
                .or(default_dev);

            let Some(device) = active_device else {
                return (PeakData::default(), default_info);
            };

            let mut peak = PeakData::default();

            if let Ok(meter) = device.Activate::<IAudioMeterInformation>(CLSCTX_ALL, None) {
                let master = meter.GetPeakValue().unwrap_or(0.0).clamp(0.0, 1.0);
                peak.master = master;

                let channels = meter.GetMeteringChannelCount().unwrap_or(0) as usize;
                if channels >= 2 {
                    let mut vals = vec![0.0f32; channels];
                    if meter.GetChannelsPeakValues(&mut vals).is_ok() {
                        peak.left = vals[0].clamp(0.0, 1.0);
                        peak.right = vals[1].clamp(0.0, 1.0);
                    } else {
                        peak.left = master;
                        peak.right = master;
                    }
                } else {
                    peak.left = master;
                    peak.right = master;
                }
                peak.clipping = peak.master >= 0.96 || peak.left >= 0.96 || peak.right >= 0.96;
            }

            if let Ok(ep_vol) = device.Activate::<IAudioEndpointVolume>(CLSCTX_ALL, None) {
                peak.endpoint_volume = ep_vol
                    .GetMasterVolumeLevelScalar()
                    .unwrap_or(1.0)
                    .clamp(0.0, 1.0);
                peak.muted = ep_vol.GetMute().map(|b| b.as_bool()).unwrap_or(false);
            }

            (peak, default_info)
        }
    }
}

#[cfg(not(windows))]
mod win_impl {
    use crate::models::{AudioDevice, PeakData};

    pub fn list_playback_devices() -> Vec<AudioDevice> {
        Vec::new()
    }

    pub fn read_device_peak(
        _target_device_id: Option<&str>,
    ) -> (PeakData, Option<(String, String)>) {
        (PeakData::default(), None)
    }
}

pub use win_impl::{list_playback_devices, read_device_peak};

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_classify_device_kind() {
        assert_eq!(classify_device_kind("HyperX Cloud II Headset"), "headphones");
        assert_eq!(classify_device_kind("Speakers (Realtek High Definition Audio)"), "speaker");
        assert_eq!(classify_device_kind("LG ULTRAGEAR (NVIDIA High Definition Audio)"), "monitor");
        assert_eq!(classify_device_kind("Sony WH-1000XM5 Bluetooth"), "bluetooth");
        assert_eq!(classify_device_kind("Virtual Line Out"), "audio");
    }

    #[test]
    fn test_wasapi_device_enumeration_does_not_panic() {
        // Headless safe test: enumerates system WASAPI endpoints (may be empty on headless CI, must never panic)
        let devices = list_playback_devices();
        let (peak, _default_info) = read_device_peak(None);
        assert!(peak.master >= 0.0 && peak.master <= 1.0);
        assert!(peak.left >= 0.0 && peak.left <= 1.0);
        assert!(peak.right >= 0.0 && peak.right <= 1.0);
        let _ = devices.len();
    }
}
