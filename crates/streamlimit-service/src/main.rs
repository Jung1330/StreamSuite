mod server;
mod state;

use state::EngineState;
use std::ffi::OsString;
use std::fs::OpenOptions;
use std::io::{BufRead, BufReader, Write};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use streamlimit_core::protocol::{
    IpcRequest, IpcResponse, PIPE_NAME, SERVICE_DESCRIPTION, SERVICE_DISPLAY_NAME, SERVICE_NAME,
};
use windows_service::service::{
    ServiceAccess, ServiceControl, ServiceControlAccept, ServiceErrorControl, ServiceExitCode,
    ServiceInfo, ServiceStartType, ServiceState, ServiceStatus, ServiceType,
};
use windows_service::service_control_handler::{self, ServiceControlHandlerResult};
use windows_service::service_manager::{ServiceManager, ServiceManagerAccess};
use windows_service::{define_windows_service, service_dispatcher};

define_windows_service!(ffi_service_main, windows_service_main);

fn main() {
    let args: Vec<String> = std::env::args().collect();
    let mode = args.get(1).map(|s| s.as_str()).unwrap_or("--service");

    match mode {
        "--standalone" => {
            init_logging(false);
            run_standalone();
        }
        "--install" => {
            init_logging(false);
            if let Err(err) = install_windows_service() {
                eprintln!("Servis kurulum hatası: {err}");
                std::process::exit(1);
            }
            println!("StreamLimitPCService başarıyla kuruldu ve başlatıldı.");
        }
        "--uninstall" => {
            init_logging(false);
            if let Err(err) = uninstall_windows_service() {
                eprintln!("Servis kaldırma hatası: {err}");
                std::process::exit(1);
            }
            println!("StreamLimitPCService başarıyla kaldırıldı.");
        }
        "--emergency-unlock" => {
            match send_pipe_command(&IpcRequest::DisableLockdown) {
                Ok(resp) => println!("{}", serde_json::to_string_pretty(&resp).unwrap_or_default()),
                Err(err) => {
                    eprintln!("Servis iletişim hatası (WFP dinamik oturumu kapalıysa internet zaten açıktır): {err}");
                    std::process::exit(1);
                }
            }
        }
        "--status" => match send_pipe_command(&IpcRequest::GetStatus) {
            Ok(resp) => println!("{}", serde_json::to_string_pretty(&resp).unwrap_or_default()),
            Err(err) => {
                eprintln!("Servis yanıt vermedi: {err}");
                std::process::exit(1);
            }
        },
        "--service" | _ => {
            // Try SCM dispatch first; if launched manually from terminal without args, fall back to standalone
            if let Err(err) = service_dispatcher::start(SERVICE_NAME, ffi_service_main) {
                init_logging(false);
                tracing::info!(
                    "SCM başlatıcısı algılanmadı ({}), bağımsız (standalone) modda başlatılıyor...",
                    err
                );
                run_standalone();
            }
        }
    }
}

fn init_logging(to_file: bool) {
    if to_file {
        if let Ok(pd) = std::env::var("PROGRAMDATA") {
            let dir = std::path::PathBuf::from(pd).join("StreamLimitPC");
            let _ = std::fs::create_dir_all(&dir);
            let log_path = dir.join("service.log");
            if let Ok(file) = OpenOptions::new().create(true).append(true).open(log_path) {
                let _ = tracing_subscriber::fmt()
                    .with_ansi(false)
                    .with_writer(Mutex::new(file))
                    .try_init();
                return;
            }
        }
    }
    let _ = tracing_subscriber::fmt()
        .with_env_filter(
            tracing_subscriber::EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| tracing_subscriber::EnvFilter::new("info")),
        )
        .try_init();
}

fn run_standalone() {
    // If an instance is already serving on the pipe, do not duplicate
    if send_pipe_command(&IpcRequest::Ping).is_ok() {
        tracing::info!("StreamLimitPC servisi zaten çalışıyor.");
        return;
    }

    let shutdown = Arc::new(AtomicBool::new(false));
    let state = Arc::new(Mutex::new(EngineState::new(
        "Standalone (Yönetici)".to_string(),
        Arc::clone(&shutdown),
    )));

    tracing::info!("StreamLimitPC arka plan motoru standalone modda çalışıyor.");
    let _ = server::run_pipe_server(Arc::clone(&state), Arc::clone(&shutdown));

    if let Ok(mut guard) = state.lock() {
        guard.shutdown_cleanup();
    };
}

fn windows_service_main(_arguments: Vec<OsString>) {
    init_logging(true);
    if let Err(err) = run_windows_service() {
        tracing::error!("Windows Service çalışma hatası: {}", err);
    }
}

fn run_windows_service() -> Result<(), windows_service::Error> {
    let shutdown = Arc::new(AtomicBool::new(false));
    let shutdown_handler = Arc::clone(&shutdown);

    let event_handler = move |control_event| -> ServiceControlHandlerResult {
        match control_event {
            ServiceControl::Stop | ServiceControl::Shutdown => {
                tracing::info!("Windows Service durdurma sinyali alındı.");
                shutdown_handler.store(true, Ordering::SeqCst);
                ServiceControlHandlerResult::NoError
            }
            ServiceControl::Interrogate => ServiceControlHandlerResult::NoError,
            _ => ServiceControlHandlerResult::NotImplemented,
        }
    };

    let status_handle = service_control_handler::register(SERVICE_NAME, event_handler)?;

    status_handle.set_service_status(ServiceStatus {
        service_type: ServiceType::OWN_PROCESS,
        current_state: ServiceState::StartPending,
        controls_accepted: ServiceControlAccept::empty(),
        exit_code: ServiceExitCode::Win32(0),
        checkpoint: 0,
        wait_hint: Duration::from_secs(5),
        process_id: None,
    })?;

    let state = Arc::new(Mutex::new(EngineState::new(
        "Windows Service (LocalSystem)".to_string(),
        Arc::clone(&shutdown),
    )));

    status_handle.set_service_status(ServiceStatus {
        service_type: ServiceType::OWN_PROCESS,
        current_state: ServiceState::Running,
        controls_accepted: ServiceControlAccept::STOP | ServiceControlAccept::SHUTDOWN,
        exit_code: ServiceExitCode::Win32(0),
        checkpoint: 0,
        wait_hint: Duration::default(),
        process_id: None,
    })?;

    let _ = server::run_pipe_server(Arc::clone(&state), Arc::clone(&shutdown));

    status_handle.set_service_status(ServiceStatus {
        service_type: ServiceType::OWN_PROCESS,
        current_state: ServiceState::StopPending,
        controls_accepted: ServiceControlAccept::empty(),
        exit_code: ServiceExitCode::Win32(0),
        checkpoint: 0,
        wait_hint: Duration::from_secs(5),
        process_id: None,
    })?;

    if let Ok(mut guard) = state.lock() {
        guard.shutdown_cleanup();
    };

    status_handle.set_service_status(ServiceStatus {
        service_type: ServiceType::OWN_PROCESS,
        current_state: ServiceState::Stopped,
        controls_accepted: ServiceControlAccept::empty(),
        exit_code: ServiceExitCode::Win32(0),
        checkpoint: 0,
        wait_hint: Duration::default(),
        process_id: None,
    })?;

    Ok(())
}

fn install_windows_service() -> Result<(), String> {
    // If a standalone instance is currently holding the pipe, ask it to shut down cleanly first
    let _ = send_pipe_command(&IpcRequest::ShutdownService);
    std::thread::sleep(Duration::from_millis(300));

    let exe_path = std::env::current_exe()
        .map_err(|e| format!("Yürütülebilir dosya yolu alınamadı: {e}"))?;

    let manager = ServiceManager::local_computer(
        None::<&str>,
        ServiceManagerAccess::CONNECT | ServiceManagerAccess::CREATE_SERVICE,
    )
    .map_err(|e| format!("Service Control Manager açılamadı (Yönetici yetkisi gerekli): {e}"))?;

    // If service already exists, update/start it
    if let Ok(existing) = manager.open_service(
        SERVICE_NAME,
        ServiceAccess::QUERY_STATUS | ServiceAccess::START | ServiceAccess::CHANGE_CONFIG,
    ) {
        let info = ServiceInfo {
            name: OsString::from(SERVICE_NAME),
            display_name: OsString::from(SERVICE_DISPLAY_NAME),
            service_type: ServiceType::OWN_PROCESS,
            start_type: ServiceStartType::AutoStart,
            error_control: ServiceErrorControl::Normal,
            executable_path: exe_path,
            launch_arguments: vec![OsString::from("--service")],
            dependencies: vec![],
            account_name: None,
            account_password: None,
        };
        let _ = existing.change_config(&info);
        let _ = existing.set_description(SERVICE_DESCRIPTION);
        if let Ok(st) = existing.query_status() {
            if st.current_state != ServiceState::Running {
                existing
                    .start(&[] as &[&str])
                    .map_err(|e| format!("Mevcut servis başlatılamadı: {e}"))?;
            }
        }
        return Ok(());
    }

    let service_info = ServiceInfo {
        name: OsString::from(SERVICE_NAME),
        display_name: OsString::from(SERVICE_DISPLAY_NAME),
        service_type: ServiceType::OWN_PROCESS,
        start_type: ServiceStartType::AutoStart,
        error_control: ServiceErrorControl::Normal,
        executable_path: exe_path,
        launch_arguments: vec![OsString::from("--service")],
        dependencies: vec![],
        account_name: None, // LocalSystem
        account_password: None,
    };

    let service = manager
        .create_service(
            &service_info,
            ServiceAccess::CHANGE_CONFIG | ServiceAccess::START | ServiceAccess::QUERY_STATUS,
        )
        .map_err(|e| format!("Windows Servisi oluşturulamadı: {e}"))?;

    let _ = service.set_description(SERVICE_DESCRIPTION);
    service
        .start(&[] as &[&str])
        .map_err(|e| format!("Windows Servisi başlatılamadı: {e}"))?;

    Ok(())
}

fn uninstall_windows_service() -> Result<(), String> {
    let manager = ServiceManager::local_computer(None::<&str>, ServiceManagerAccess::CONNECT)
        .map_err(|e| format!("Service Control Manager açılamadı (Yönetici yetkisi gerekli): {e}"))?;

    let service = manager
        .open_service(
            SERVICE_NAME,
            ServiceAccess::STOP | ServiceAccess::QUERY_STATUS | ServiceAccess::DELETE,
        )
        .map_err(|e| format!("Servis bulunamadı veya açılamadı: {e}"))?;

    if let Ok(st) = service.query_status() {
        if st.current_state != ServiceState::Stopped {
            let _ = service.stop();
            for _ in 0..20 {
                std::thread::sleep(Duration::from_millis(250));
                if let Ok(s) = service.query_status() {
                    if s.current_state == ServiceState::Stopped {
                        break;
                    }
                }
            }
        }
    }

    service
        .delete()
        .map_err(|e| format!("Servis silinemedi: {e}"))?;

    Ok(())
}

fn send_pipe_command(req: &IpcRequest) -> Result<IpcResponse, String> {
    let mut file = OpenOptions::new()
        .read(true)
        .write(true)
        .open(PIPE_NAME)
        .map_err(|e| format!("Pipe bağlantısı kurulamadı: {e}"))?;

    let mut payload = serde_json::to_string(req).map_err(|e| e.to_string())?;
    payload.push('\n');
    file.write_all(payload.as_bytes())
        .map_err(|e| format!("Pipe yazma hatası: {e}"))?;
    file.flush().ok();

    let mut reader = BufReader::new(file);
    let mut line = String::new();
    reader
        .read_line(&mut line)
        .map_err(|e| format!("Pipe okuma hatası: {e}"))?;

    serde_json::from_str(&line).map_err(|e| format!("Yanıt çözümlenemedi: {e}"))
}
