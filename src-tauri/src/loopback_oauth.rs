//! Temporary RFC 8252 loopback HTTP listener for OAuth sign-in on Windows and Linux.
//!
//! Binds strictly to `127.0.0.1:0` (IPv4 loopback, OS-assigned ephemeral port) so
//! no firewall prompt is triggered and no external host can connect. Listens for a
//! single `GET /callback?code=...&state=...`, responds with a static confirmation
//! page, closes the listener immediately, and returns the raw query string to the
//! frontend so it can verify `state` and exchange `code` with PKCE.

use std::io::{Read, Write};
use std::net::TcpListener;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{mpsc, Arc, Mutex};
use std::time::{Duration, Instant};

use tauri::{AppHandle, State};

const LISTEN_TIMEOUT: Duration = Duration::from_secs(5 * 60);
const READ_TIMEOUT: Duration = Duration::from_secs(5);
const MAX_REQUEST_BYTES: usize = 8 * 1024;

const SUCCESS_HTML: &str = "<!doctype html><html lang=\"en\"><head><meta charset=\"utf-8\">\
<meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">\
<title>Scenarly</title>\
<style>body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;\
font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;background:#141414;color:#f5f5f5;\
text-align:center;padding:24px}h1{font-size:1.4rem;margin:0 0 8px}p{color:#a3a3a3;margin:0;font-size:.95rem}</style>\
</head><body><div><h1>You&#39;re signed in</h1><p>You can close this tab and return to Scenarly.</p></div></body></html>";

struct ActiveLoopback {
    cancel: Arc<AtomicBool>,
    rx: Option<mpsc::Receiver<Result<String, String>>>,
}

#[derive(Default)]
pub struct LoopbackOAuthState(Mutex<Option<ActiveLoopback>>);

fn write_response(stream: &mut std::net::TcpStream, status: &str, content_type: &str, body: &str) {
    let response = format!(
        "HTTP/1.1 {status}\r\n\
         Content-Type: {content_type}\r\n\
         Content-Length: {}\r\n\
         Cache-Control: no-store\r\n\
         X-Content-Type-Options: nosniff\r\n\
         Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'\r\n\
         Connection: close\r\n\r\n{body}",
        body.len()
    );
    let _ = stream.write_all(response.as_bytes());
    let _ = stream.flush();
}

/// Extract the query string if the request line is `GET /callback?<query> HTTP/...`.
fn extract_callback_query(request_head: &str) -> Option<&str> {
    let first_line = request_head.lines().next()?;
    let mut parts = first_line.split_whitespace();
    if parts.next()? != "GET" {
        return None;
    }
    let target = parts.next()?;
    let (path, query) = target.split_once('?')?;
    if path == "/callback" {
        Some(query)
    } else {
        None
    }
}

/// Bind `127.0.0.1:0`, start waiting for one OAuth callback in the background,
/// and return the assigned port number.
#[tauri::command]
pub fn start_loopback_oauth(state: State<'_, LoopbackOAuthState>) -> Result<u16, String> {
    // Cancel any prior sign-in listener before starting a new one.
    if let Ok(mut guard) = state.0.lock() {
        if let Some(prev) = guard.take() {
            prev.cancel.store(true, Ordering::Release);
        }
    }

    let listener =
        TcpListener::bind("127.0.0.1:0").map_err(|e| format!("failed to bind loopback port: {e}"))?;
    let port = listener
        .local_addr()
        .map_err(|e| format!("failed to read loopback port: {e}"))?
        .port();
    listener
        .set_nonblocking(true)
        .map_err(|e| format!("failed to configure loopback listener: {e}"))?;

    let cancel = Arc::new(AtomicBool::new(false));
    let cancel_thread = Arc::clone(&cancel);
    let (tx, rx) = mpsc::sync_channel::<Result<String, String>>(1);

    std::thread::spawn(move || {
        let deadline = Instant::now() + LISTEN_TIMEOUT;

        loop {
            if cancel_thread.load(Ordering::Acquire) {
                let _ = tx.send(Err("canceled".into()));
                return;
            }
            if Instant::now() >= deadline {
                let _ = tx.send(Err("timeout".into()));
                return;
            }

            match listener.accept() {
                Ok((mut stream, _addr)) => {
                    let _ = stream.set_nonblocking(false);
                    let _ = stream.set_read_timeout(Some(READ_TIMEOUT));
                    let _ = stream.set_write_timeout(Some(READ_TIMEOUT));

                    let mut buf = [0u8; MAX_REQUEST_BYTES];
                    let n = match stream.read(&mut buf) {
                        Ok(n) if n > 0 => n,
                        _ => continue,
                    };
                    let head = String::from_utf8_lossy(&buf[..n]);

                    if let Some(query) = extract_callback_query(&head) {
                        write_response(
                            &mut stream,
                            "200 OK",
                            "text/html; charset=utf-8",
                            SUCCESS_HTML,
                        );
                        let _ = tx.send(Ok(query.to_string()));
                        return;
                    }

                    write_response(&mut stream, "404 Not Found", "text/plain; charset=utf-8", "Not found");
                }
                Err(ref e) if e.kind() == std::io::ErrorKind::WouldBlock => {
                    std::thread::sleep(Duration::from_millis(50));
                }
                Err(e) => {
                    let _ = tx.send(Err(format!("loopback accept failed: {e}")));
                    return;
                }
            }
        }
    });

    let mut guard = state.0.lock().map_err(|_| "loopback state poisoned".to_string())?;
    *guard = Some(ActiveLoopback {
        cancel,
        rx: Some(rx),
    });

    Ok(port)
}

/// Wait for the active loopback listener to receive the OAuth callback query string.
#[tauri::command]
pub async fn wait_loopback_oauth(
    app: AppHandle,
    state: State<'_, LoopbackOAuthState>,
) -> Result<String, String> {
    let rx = {
        let mut guard = state.0.lock().map_err(|_| "loopback state poisoned".to_string())?;
        guard
            .as_mut()
            .and_then(|active| active.rx.take())
            .ok_or_else(|| "no active loopback sign-in".to_string())?
    };

    let result = tauri::async_runtime::spawn_blocking(move || {
        rx.recv().map_err(|_| "canceled".to_string())?
    })
    .await
    .map_err(|e| format!("loopback task failed: {e}"))?;

    if result.is_ok() {
        crate::focus_main_window(&app);
    }

    result
}

/// Stop waiting on any active loopback OAuth listener.
#[tauri::command]
pub fn cancel_loopback_oauth(state: State<'_, LoopbackOAuthState>) {
    if let Ok(mut guard) = state.0.lock() {
        if let Some(prev) = guard.take() {
            prev.cancel.store(true, Ordering::Release);
        }
    }
}
