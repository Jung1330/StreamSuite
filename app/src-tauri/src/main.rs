#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::io::Write;
use std::net::{TcpListener, TcpStream};
use std::sync::OnceLock;
use std::time::Duration;

static INSTANCE_LOCK: OnceLock<TcpListener> = OnceLock::new();

fn main() {
    if std::env::args().any(|a| a == "--native-host") {
        stream_downloader_lib::handle_native_host();
        return;
    }

    // Strict OS-level single-instance lock (port 45991).
    // If another StreamDownloader instance is already running or starting, focus it and exit immediately!
    match TcpListener::bind("127.0.0.1:45991") {
        Ok(listener) => {
            let _ = INSTANCE_LOCK.set(listener);
        }
        Err(_) => {
            if let Ok(mut stream) =
                TcpStream::connect_timeout(&"127.0.0.1:45990".parse().unwrap(), Duration::from_millis(500))
            {
                let _ = stream.write_all(
                    b"POST /api/focus HTTP/1.1\r\nHost: 127.0.0.1:45990\r\nContent-Length: 0\r\nConnection: close\r\n\r\n",
                );
            }
            return;
        }
    }

    stream_downloader_lib::run()
}
