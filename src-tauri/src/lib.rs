#[cfg(desktop)]
use serde::Deserialize;
use serde::Serialize;

#[cfg(desktop)]
use std::io::{Read, Write};
#[cfg(desktop)]
use std::net::{Ipv4Addr, SocketAddr, TcpStream, ToSocketAddrs};
#[cfg(desktop)]
use std::path::{Path, PathBuf};
#[cfg(desktop)]
use std::process::{Child, Command, Stdio};
#[cfg(desktop)]
use std::sync::mpsc::{channel, Sender};
#[cfg(desktop)]
use std::sync::Mutex;
#[cfg(desktop)]
use std::time::{Duration, Instant};
#[cfg(desktop)]
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
#[cfg(desktop)]
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
#[cfg(desktop)]
use tauri::{AppHandle, Emitter, Manager, RunEvent, WindowEvent};
#[cfg(desktop)]
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};

#[cfg(all(desktop, target_os = "windows"))]
use std::os::windows::process::CommandExt;

#[cfg(all(desktop, target_os = "windows"))]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

const DEFAULT_T3_PORT: u16 = 3773;
const DEFAULT_HIVE_PORT: u16 = 3774;

fn resolve_t3_port() -> u16 {
    std::env::var("T3CODE_PORT")
        .ok()
        .and_then(|v| v.trim().parse::<u16>().ok())
        .filter(|&p| p > 0)
        .unwrap_or(DEFAULT_T3_PORT)
}

fn resolve_hive_port() -> u16 {
    std::env::var("STAGEFLOOR_HIVE_PORT")
        .ok()
        .and_then(|v| v.trim().parse::<u16>().ok())
        .filter(|&p| p > 0)
        .unwrap_or(DEFAULT_HIVE_PORT)
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopBackendStatus {
    pub is_desktop: bool,
    pub t3_running: bool,
    pub t3_source: String,
    pub t3_port: u16,
    pub hive_running: bool,
    pub hive_source: String,
    pub hive_port: u16,
}

#[cfg(desktop)]
#[derive(Default)]
pub struct BackendState {
    t3_child: Option<Child>,
    hive_child: Option<Child>,
    t3_source: String,
    hive_source: String,
    hive_answered: bool,
    hive_silent_since: Option<Instant>,
}

/// How long a Hive that has answered before may be too busy to answer again.
#[cfg(desktop)]
const HIVE_PATIENCE: Duration = Duration::from_secs(30);

#[cfg(desktop)]
pub struct ManagedBackends(pub Mutex<BackendState>);

#[cfg(desktop)]
fn is_port_open(port: u16) -> bool {
    let addr: SocketAddr = ([127, 0, 0, 1], port).into();
    TcpStream::connect_timeout(&addr, Duration::from_millis(220)).is_ok()
}

#[cfg(desktop)]
fn hive_host() -> String {
    std::env::var("STAGEFLOOR_HIVE_HOST").unwrap_or_else(|_| "127.0.0.1".to_string())
}

#[cfg(desktop)]
#[derive(PartialEq)]
enum HivePort {
    Closed,
    Hive,
    Other,
    /// Open, but silent until the time was up.
    Late,
}

/// Asks who answers at the address. An open port alone may belong to any program.
#[cfg(desktop)]
fn ask_hive(addr: SocketAddr, deadline: Instant) -> HivePort {
    let Ok(mut stream) = TcpStream::connect_timeout(&addr, Duration::from_millis(220)) else {
        return HivePort::Closed;
    };
    let _ = send_request(&mut stream, addr);
    read_answer(deadline, |limit, part| {
        stream.set_read_timeout(Some(limit))?;
        stream.read(part)
    })
}

/// In one piece: a server that answers after the first part and closes would take its answer back.
#[cfg(desktop)]
fn send_request(stream: &mut impl Write, addr: SocketAddr) -> std::io::Result<()> {
    let request =
        format!("GET /api/hive/health HTTP/1.1\r\nHost: {addr}\r\nConnection: close\r\n\r\n");
    stream.write_all(request.as_bytes())
}

/// `read` waits for more of the answer, but no longer than the time it is given.
#[cfg(desktop)]
fn read_answer(
    deadline: Instant,
    mut read: impl FnMut(Duration, &mut [u8]) -> std::io::Result<usize>,
) -> HivePort {
    use std::io::ErrorKind::{TimedOut, WouldBlock};
    let mut reply = Vec::new();
    let mut part = [0; 1024];
    while reply.len() < 4096 {
        let left = deadline.saturating_duration_since(Instant::now());
        // A zero limit would be an error, not a wait without end.
        if left.is_zero() {
            break;
        }
        match read(left, &mut part) {
            Ok(0) => return who_answers(&reply),
            Ok(size) => reply.extend_from_slice(&part[..size]),
            // The system may end the wait a moment before the deadline.
            Err(e) if reply.is_empty() && matches!(e.kind(), TimedOut | WouldBlock) => {
                return HivePort::Late;
            }
            Err(_) => break,
        }
    }
    if reply.is_empty() && Instant::now() >= deadline {
        return HivePort::Late;
    }
    who_answers(&reply)
}

#[cfg(desktop)]
fn who_answers(reply: &[u8]) -> HivePort {
    let reply = String::from_utf8_lossy(reply);
    // Without its token Hive only says this. The token must not go to a program that may not be Hive.
    if reply.contains(r#""service":"stagefloor-hive""#)
        || reply.contains(r#"{"error":"Unauthorized"}"#)
    {
        HivePort::Hive
    } else {
        HivePort::Other
    }
}

/// Hive may listen on one network address only, which leaves loopback closed.
#[cfg(desktop)]
fn probe_hive(port: u16) -> HivePort {
    // One limit for the whole check, because the services stay locked meanwhile.
    let deadline = Instant::now() + Duration::from_secs(2);
    let mut found = ask_hive(([127, 0, 0, 1], port).into(), deadline);
    if found == HivePort::Hive {
        return found;
    }
    let host = hive_host();
    let own = (host.trim_matches(['[', ']']), port).to_socket_addrs();
    for addr in own.into_iter().flatten() {
        if addr.ip().is_unspecified() || addr.ip() == Ipv4Addr::LOCALHOST {
            continue;
        }
        match ask_hive(addr, deadline) {
            HivePort::Closed => {}
            HivePort::Hive => return HivePort::Hive,
            other => found = other,
        }
    }
    found
}

#[cfg(desktop)]
enum T3LaunchSpec {
    ElectronNode { exe: PathBuf, bin_mjs: PathBuf },
    CliBin(PathBuf),
}

#[cfg(all(desktop, not(target_os = "windows")))]
fn user_home_dir() -> Option<PathBuf> {
    std::env::var("HOME")
        .or_else(|_| std::env::var("USERPROFILE"))
        .ok()
        .map(PathBuf::from)
}

#[cfg(desktop)]
fn find_in_path(names: &[&str]) -> Option<PathBuf> {
    let mut dirs: Vec<PathBuf> = Vec::new();
    if let Some(path_os) = std::env::var_os("PATH") {
        dirs.extend(std::env::split_paths(&path_os));
    }
    #[cfg(not(target_os = "windows"))]
    {
        dirs.push(PathBuf::from("/opt/homebrew/bin"));
        dirs.push(PathBuf::from("/usr/local/bin"));
        if let Some(home) = user_home_dir() {
            dirs.push(home.join(".local").join("bin"));
            dirs.push(home.join(".volta").join("bin"));
            dirs.push(home.join(".npm-global").join("bin"));
        }
    }
    for dir in dirs {
        for name in names {
            let cand = dir.join(name);
            if cand.is_file() {
                return Some(cand);
            }
        }
    }
    None
}

#[cfg(desktop)]
fn find_node_binary() -> PathBuf {
    if let Ok(custom) = std::env::var("STAGEFLOOR_NODE_BIN") {
        let p = PathBuf::from(custom);
        if p.is_file() {
            return p;
        }
    }
    #[cfg(target_os = "windows")]
    let names = ["node.exe", "node"];
    #[cfg(not(target_os = "windows"))]
    let names = ["node"];

    if let Some(found) = find_in_path(&names) {
        return found;
    }
    #[cfg(not(target_os = "windows"))]
    if let Some(home) = user_home_dir() {
        let nvm_versions = home.join(".nvm").join("versions").join("node");
        if let Ok(entries) = std::fs::read_dir(nvm_versions) {
            let mut versions: Vec<PathBuf> = entries.flatten().map(|e| e.path()).collect();
            versions.sort();
            if let Some(node_bin) = versions
                .into_iter()
                .rev()
                .map(|v| v.join("bin").join("node"))
                .find(|p| p.is_file())
            {
                return node_bin;
            }
        }
    }
    #[cfg(target_os = "windows")]
    if let Ok(pf) = std::env::var("PROGRAMFILES") {
        let cand = PathBuf::from(pf).join("nodejs").join("node.exe");
        if cand.is_file() {
            return cand;
        }
    }
    PathBuf::from("node")
}

#[cfg(desktop)]
fn find_installed_t3_headless() -> Option<T3LaunchSpec> {
    let mut roots: Vec<PathBuf> = Vec::new();
    if let Ok(custom) = std::env::var("T3CODE_INSTALL_DIR") {
        if !custom.trim().is_empty() {
            roots.push(PathBuf::from(custom));
        }
    }
    #[cfg(target_os = "windows")]
    {
        if let Ok(local_app) = std::env::var("LOCALAPPDATA") {
            roots.push(PathBuf::from(local_app).join("Programs").join("t3code"));
        }
        if let Ok(pf) = std::env::var("PROGRAMFILES") {
            roots.push(PathBuf::from(&pf).join("t3code"));
            roots.push(PathBuf::from(&pf).join("T3 Code"));
        }
    }
    #[cfg(target_os = "macos")]
    {
        roots.push(PathBuf::from("/Applications/T3 Code (Nightly).app"));
        roots.push(PathBuf::from("/Applications/T3 Code.app"));
        if let Some(home) = user_home_dir() {
            roots.push(home.join("Applications").join("T3 Code (Nightly).app"));
            roots.push(home.join("Applications").join("T3 Code.app"));
        }
    }
    #[cfg(target_os = "linux")]
    {
        roots.push(PathBuf::from("/opt/T3 Code"));
        roots.push(PathBuf::from("/opt/t3code"));
        roots.push(PathBuf::from("/usr/lib/t3code"));
        if let Some(home) = user_home_dir() {
            roots.push(home.join(".local").join("share").join("t3code"));
        }
    }

    for root in roots {
        let bin_candidates = [
            root.join("resources")
                .join("server.asar")
                .join("apps")
                .join("server")
                .join("dist")
                .join("bin.mjs"),
            root.join("Contents")
                .join("Resources")
                .join("server.asar")
                .join("apps")
                .join("server")
                .join("dist")
                .join("bin.mjs"),
        ];
        let Some(bin_mjs) = bin_candidates.into_iter().find(|p| p.exists()) else {
            continue;
        };
        let exe_candidates = [
            root.join("T3 Code (Nightly).exe"),
            root.join("T3 Code.exe"),
            root.join("Contents")
                .join("MacOS")
                .join("T3 Code (Nightly)"),
            root.join("Contents").join("MacOS").join("T3 Code"),
            root.join("t3code"),
            root.join("t3-code"),
            root.join("T3 Code (Nightly)"),
            root.join("T3 Code"),
        ];
        if let Some(exe) = exe_candidates.into_iter().find(|p| p.is_file()) {
            return Some(T3LaunchSpec::ElectronNode { exe, bin_mjs });
        }
    }

    #[cfg(target_os = "windows")]
    let cli_names = ["t3code.exe", "t3code.cmd", "t3.exe", "t3.cmd"];
    #[cfg(not(target_os = "windows"))]
    let cli_names = ["t3code", "t3"];

    find_in_path(&cli_names).map(T3LaunchSpec::CliBin)
}

#[cfg(desktop)]
fn find_hive_entry(app: &AppHandle) -> Option<PathBuf> {
    if let Ok(env_path) = std::env::var("STAGEFLOOR_HIVE_ENTRY") {
        let p = PathBuf::from(env_path);
        if p.exists() {
            return Some(p);
        }
    }
    let mut candidates: Vec<PathBuf> = Vec::new();
    if let Ok(res_dir) = app.path().resource_dir() {
        candidates.push(res_dir.join("server").join("hive-mcp").join("index.mjs"));
    }
    if let Ok(cwd) = std::env::current_dir() {
        candidates.push(cwd.join("server").join("hive-mcp").join("index.mjs"));
        if let Some(parent) = cwd.parent() {
            candidates.push(parent.join("server").join("hive-mcp").join("index.mjs"));
        }
    }
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            candidates.push(dir.join("server").join("hive-mcp").join("index.mjs"));
        }
    }
    candidates.into_iter().find(|p| p.exists())
}

#[cfg(desktop)]
fn configure_hidden(cmd: &mut Command) {
    cmd.stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    #[cfg(target_os = "windows")]
    {
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
}

#[cfg(desktop)]
fn spawn_headless_t3(spec: &T3LaunchSpec, port: u16, lan_mode: bool) -> Result<Child, String> {
    let mut cmd = match spec {
        T3LaunchSpec::ElectronNode { exe, bin_mjs } => {
            let mut c = Command::new(exe);
            c.env("ELECTRON_RUN_AS_NODE", "1").arg(bin_mjs);
            c
        }
        T3LaunchSpec::CliBin(bin) => {
            #[cfg(target_os = "windows")]
            {
                let lower = bin.to_string_lossy().to_ascii_lowercase();
                if lower.ends_with(".cmd") || lower.ends_with(".bat") {
                    let mut c = Command::new("cmd.exe");
                    c.arg("/C").arg(bin);
                    c
                } else {
                    Command::new(bin)
                }
            }
            #[cfg(not(target_os = "windows"))]
            {
                Command::new(bin)
            }
        }
    };
    cmd.arg("--port").arg(port.to_string()).arg("--no-browser");
    if lan_mode {
        cmd.arg("--lan");
    } else {
        cmd.arg("--host").arg("127.0.0.1");
    }
    configure_hidden(&mut cmd);
    cmd.spawn()
        .map_err(|e| format!("failed to spawn headless t3code: {e}"))
}

#[cfg(desktop)]
fn spawn_hive_http(entry: &Path, port: u16) -> Result<Child, String> {
    let mut cmd = Command::new(find_node_binary());
    cmd.arg(entry)
        .arg("--http")
        .env("STAGEFLOOR_HIVE_PORT", port.to_string())
        .env("STAGEFLOOR_HIVE_HOST", hive_host());
    configure_hidden(&mut cmd);
    cmd.spawn()
        .map_err(|e| format!("failed to spawn stagefloor-hive: {e}"))
}

#[cfg(desktop)]
fn reap_exited(slot: &mut Option<Child>) {
    if let Some(child) = slot.as_mut() {
        if let Ok(Some(_)) = child.try_wait() {
            *slot = None;
        }
    }
}

/// Starts Hive unless something already answers on its port.
#[cfg(desktop)]
fn ensure_hive(state: &mut BackendState, entry: Option<&Path>, port: u16) {
    let (running, source) = hive_status(state, port);
    let taken = source == "port-in-use" || source == "not-answering";
    if running || state.hive_child.is_some() || taken {
        return;
    }
    let Some(entry) = entry else {
        state.hive_source = "not-found".to_string();
        return;
    };
    match spawn_hive_http(entry, port) {
        Ok(child) => state.hive_child = Some(child),
        Err(_) => state.hive_source = "spawn-failed".to_string(),
    }
}

/// Whether Hive answers, and who runs it or why it does not.
#[cfg(desktop)]
fn hive_status(state: &mut BackendState, port: u16) -> (bool, String) {
    hive_status_at(state, port, Instant::now())
}

#[cfg(desktop)]
fn hive_status_at(state: &mut BackendState, port: u16, now: Instant) -> (bool, String) {
    if let Some(Ok(Some(exit))) = state.hive_child.as_mut().map(Child::try_wait) {
        state.hive_child = None;
        state.hive_answered = false;
        // Hive ends with 2 when it may not listen on the address without a token.
        state.hive_source = if exit.code() == Some(2) {
            "needs-token"
        } else {
            "exited"
        }
        .to_string();
    }
    let managed = state.hive_child.is_some();
    let mut answer = probe_hive(port);
    let over = |since: Instant| now.saturating_duration_since(since) >= HIVE_PATIENCE;
    if state.hive_answered && state.hive_silent_since.is_some_and(over) {
        // Perhaps nobody asked since the last late answer, and it only happens to be busy again.
        for _ in 0..2 {
            if answer == HivePort::Late {
                answer = probe_hive(port);
            }
        }
    }
    let late = answer == HivePort::Late;
    let since = state.hive_silent_since.filter(|_| late);
    state.hive_silent_since = late.then(|| since.unwrap_or(now));
    let silent = since.is_some_and(over);
    // A busy Hive can be late. For a while that says nothing new.
    state.hive_answered = answer == HivePort::Hive || (late && !silent && state.hive_answered);
    let source = match (state.hive_answered, managed, answer) {
        (true, true, _) => "managed",
        (true, false, _) => "external",
        (false, true, _) if !silent => "managed-starting",
        (false, _, HivePort::Late) => "not-answering",
        (false, _, HivePort::Other) => "port-in-use",
        (false, _, _) if state.hive_source.is_empty() => "stopped",
        (false, _, _) => &state.hive_source,
    };
    (state.hive_answered, source.to_string())
}

/// Waits until a Hive that is starting answers or ends. Another program that keeps silent is asked once.
#[cfg(desktop)]
fn wait_for_hive(state: &Mutex<BackendState>, port: u16, limit: Duration) -> (bool, String) {
    let start = Instant::now();
    loop {
        let status = hive_status(&mut state.lock().unwrap_or_else(|e| e.into_inner()), port);
        if status.1 != "managed-starting" || start.elapsed() >= limit {
            return status;
        }
        std::thread::sleep(Duration::from_millis(100));
    }
}

#[cfg(desktop)]
fn ensure_backends_inner(
    app: &AppHandle,
    state: &Mutex<BackendState>,
    lan_mode: bool,
) -> DesktopBackendStatus {
    let t3_port = resolve_t3_port();
    let hive_port = resolve_hive_port();
    let mut guard = state.lock().unwrap_or_else(|e| e.into_inner());
    reap_exited(&mut guard.t3_child);

    if is_port_open(t3_port) {
        if guard.t3_child.is_none() {
            guard.t3_source = "external".to_string();
        }
    } else if guard.t3_child.is_none() {
        if let Some(spec) = find_installed_t3_headless() {
            match spawn_headless_t3(&spec, t3_port, lan_mode) {
                Ok(child) => {
                    guard.t3_child = Some(child);
                    guard.t3_source = "managed-headless".to_string();
                }
                Err(_) => {
                    guard.t3_source = "spawn-failed".to_string();
                }
            }
        } else {
            guard.t3_source = "not-found".to_string();
        }
    }

    ensure_hive(&mut guard, find_hive_entry(app).as_deref(), hive_port);
    let (t3_running, t3_source) = (
        is_port_open(t3_port) || guard.t3_child.is_some(),
        guard.t3_source.clone(),
    );
    drop(guard);
    let (hive_running, hive_source) = wait_for_hive(state, hive_port, Duration::from_secs(5));

    DesktopBackendStatus {
        is_desktop: true,
        t3_running,
        t3_source,
        t3_port,
        hive_running,
        hive_source,
        hive_port,
    }
}

#[cfg(desktop)]
fn kill_child_tree(child: &mut Child) {
    #[cfg(target_os = "windows")]
    {
        let pid = child.id();
        let mut tk = Command::new("taskkill");
        tk.args(["/PID", &pid.to_string(), "/T", "/F"]);
        configure_hidden(&mut tk);
        let _ = tk.status();
    }
    let _ = child.kill();
    let _ = child.wait();
}

#[cfg(desktop)]
fn shutdown_managed_inner(state: &Mutex<BackendState>) {
    let mut guard = state.lock().unwrap_or_else(|e| e.into_inner());
    if let Some(mut child) = guard.t3_child.take() {
        kill_child_tree(&mut child);
        guard.t3_source = "stopped".to_string();
    }
    if let Some(mut child) = guard.hive_child.take() {
        kill_child_tree(&mut child);
        guard.hive_source = "stopped".to_string();
    }
}

#[cfg(desktop)]
fn show_main_window(app: &AppHandle) {
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.unminimize();
        let _ = win.show();
        let _ = win.set_focus();
    }
}

#[cfg(desktop)]
#[tauri::command]
async fn get_desktop_backend_status(app: AppHandle) -> Result<DesktopBackendStatus, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let backends = app.state::<ManagedBackends>();
        let t3_port = resolve_t3_port();
        let hive_port = resolve_hive_port();
        let mut guard = backends.0.lock().unwrap_or_else(|e| e.into_inner());
        reap_exited(&mut guard.t3_child);
        let (hive_running, hive_source) = hive_status(&mut guard, hive_port);
        DesktopBackendStatus {
            is_desktop: true,
            t3_running: is_port_open(t3_port) || guard.t3_child.is_some(),
            t3_source: if guard.t3_source.is_empty() {
                if is_port_open(t3_port) {
                    "external".into()
                } else {
                    "stopped".into()
                }
            } else {
                guard.t3_source.clone()
            },
            t3_port,
            hive_running,
            hive_source,
            hive_port,
        }
    })
    .await
    .map_err(|e| e.to_string())
}

#[cfg(desktop)]
#[tauri::command]
async fn ensure_headless_backends(
    app: AppHandle,
    lan_mode: Option<bool>,
) -> Result<DesktopBackendStatus, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let backends = app.state::<ManagedBackends>();
        ensure_backends_inner(&app, &backends.0, lan_mode.unwrap_or(false))
    })
    .await
    .map_err(|e| e.to_string())
}

#[cfg(desktop)]
#[tauri::command]
async fn stop_managed_backends(app: AppHandle) -> Result<DesktopBackendStatus, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let backends = app.state::<ManagedBackends>();
        shutdown_managed_inner(&backends.0);
        let t3_port = resolve_t3_port();
        let hive_port = resolve_hive_port();
        let mut guard = backends.0.lock().unwrap_or_else(|e| e.into_inner());
        let (hive_running, hive_source) = hive_status(&mut guard, hive_port);
        DesktopBackendStatus {
            is_desktop: true,
            t3_running: is_port_open(t3_port),
            t3_source: if is_port_open(t3_port) {
                "external".into()
            } else {
                guard.t3_source.clone()
            },
            t3_port,
            hive_running,
            hive_source,
            hive_port,
        }
    })
    .await
    .map_err(|e| e.to_string())
}

#[cfg(mobile)]
#[tauri::command]
fn get_desktop_backend_status() -> DesktopBackendStatus {
    DesktopBackendStatus {
        is_desktop: false,
        t3_running: false,
        t3_source: "mobile-remote".into(),
        t3_port: resolve_t3_port(),
        hive_running: false,
        hive_source: "mobile-remote".into(),
        hive_port: resolve_hive_port(),
    }
}

#[cfg(mobile)]
#[tauri::command]
fn ensure_headless_backends(_lan_mode: Option<bool>) -> DesktopBackendStatus {
    get_desktop_backend_status()
}

#[cfg(mobile)]
#[tauri::command]
fn stop_managed_backends() -> DesktopBackendStatus {
    get_desktop_backend_status()
}

#[cfg(desktop)]
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
struct SavedWindowGeometry {
    x: i32,
    y: i32,
    width: u32,
    height: u32,
    maximized: bool,
}

#[cfg(desktop)]
impl SavedWindowGeometry {
    /// What to save for a window that is `self` now and was saved as `last`. A maximized window
    /// keeps the size it returns to, on the screen it is on and no larger than that.
    fn after(self, last: Option<Self>) -> Self {
        let Some(last) = last.filter(|_| self.maximized) else {
            return self;
        };
        let (x, y) = (
            last.x + last.width as i32 / 2,
            last.y + last.height as i32 / 2,
        );
        let same_screen = (self.x..self.x + self.width as i32).contains(&x)
            && (self.y..self.y + self.height as i32).contains(&y);
        let (x, y) = if same_screen {
            (last.x, last.y)
        } else {
            (self.x + 48, self.y + 48)
        };
        let (x, width) = fit(x, last.width, self.x, self.width);
        let (y, height) = fit(y, last.height, self.y, self.height);
        Self {
            x,
            y,
            width,
            height,
            maximized: true,
        }
    }

    /// Opens the window where it was, also when it hangs over an edge or covers several screens.
    /// Leaves it alone when its title bar is on no screen.
    fn place(&self, window: &impl Placed, screens: &[Screen]) {
        let Some((x, y, width, height)) = self.on(screens, window.frame()) else {
            return;
        };
        window.move_to(x, y);
        window.resize(width, height);
        // On a screen with another scale it now has another size and another frame. The size comes
        // first this time, because a smaller window at this place can belong to the other screen.
        if let Some((x, y, width, height)) = self.on(screens, window.frame()) {
            window.resize(width, height);
            window.move_to(x, y);
        }
    }

    /// Where to open a window with this frame, and how large. Only one that is larger than its
    /// screen gets smaller. A frame is what the outer size has more than the inner size.
    fn on(&self, screens: &[Screen], frame: (u32, u32)) -> Option<(i32, i32, u32, u32)> {
        let width = self.width.clamp(720, 7680);
        let height = self.height.clamp(520, 4320);
        let inside = |at: i32, (start, room): Side| (start..start + room as i32).contains(&at);
        let own = screens.iter().find(|screen| {
            inside(self.x + width as i32 / 2, screen.whole.0) && inside(self.y + 40, screen.whole.1)
        })?;
        // Windows draws no border, but counts one on the left, on the right and below.
        let border = frame.0 / 2;
        let title = frame.1.saturating_sub(border);
        let seen = ((self.x + border as i32, width), (self.y, height + title));
        let area = |(across, down): Area| u64::from(across.1) * u64::from(down.1);
        let shown = |screen: &Screen| {
            area((
                shared(seen.0, screen.whole.0),
                shared(seen.1, screen.whole.1),
            ))
        };
        // A sliver may be hidden, because the edges of screens side by side do not always line up.
        let enough = area(seen) / 50 * 49;
        let across_screens =
            shown(own) < enough && screens.iter().map(shown).sum::<u64>() >= enough;
        let open = |(at, size): Side, (start, room): Side| {
            if size <= room || across_screens {
                (at, size)
            } else {
                fit(at, size, start, room)
            }
        };
        let (x, width) = open(seen.0, own.work.0);
        let (y, tall) = open(seen.1, own.work.1);
        Some((x - border as i32, y, width, tall.saturating_sub(title)))
    }
}

/// Where one side of a screen or a window starts, and how long it is.
#[cfg(desktop)]
type Side = (i32, u32);

/// A side from left to right, and one from top to bottom.
#[cfg(desktop)]
type Area = (Side, Side);

/// A screen, and the part of it that the taskbar leaves.
#[cfg(desktop)]
struct Screen {
    whole: Area,
    work: Area,
}

/// The part that two sides have in common.
#[cfg(desktop)]
fn shared(a: Side, b: Side) -> Side {
    let start = a.0.max(b.0);
    let end = (a.0 + a.1 as i32).min(b.0 + b.1 as i32);
    (start, (end - start).max(0) as u32)
}

/// What opening a window at its old place needs from it.
#[cfg(desktop)]
trait Placed {
    fn frame(&self) -> (u32, u32);
    fn move_to(&self, x: i32, y: i32);
    fn resize(&self, width: u32, height: u32);
}

#[cfg(desktop)]
impl Placed for tauri::WebviewWindow {
    fn frame(&self) -> (u32, u32) {
        let (Ok(outer), Ok(inner)) = (self.outer_size(), self.inner_size()) else {
            return (0, 0);
        };
        (
            outer.width.saturating_sub(inner.width),
            outer.height.saturating_sub(inner.height),
        )
    }

    fn move_to(&self, x: i32, y: i32) {
        let _ = self.set_position(tauri::PhysicalPosition::new(x, y));
    }

    fn resize(&self, width: u32, height: u32) {
        let _ = self.set_size(tauri::PhysicalSize::new(width, height));
    }
}

/// Moves and shrinks one side of a window until it lies within the screen, but not to less than
/// 320 pixels. One that fits stays as it is.
#[cfg(desktop)]
fn fit(at: i32, size: u32, start: i32, room: u32) -> (i32, u32) {
    let end = start + room as i32;
    if at >= start && at + size as i32 <= end {
        return (at, size);
    }
    let size = size.min(room.saturating_sub(96).max(320));
    (at.min(end - size as i32).max(start), size)
}

#[cfg(desktop)]
fn window_state_path(app: &AppHandle) -> Option<PathBuf> {
    // Respect the current Windows profile, including an isolated roaming directory.
    #[cfg(windows)]
    let dir = std::env::var_os("APPDATA")
        .map(PathBuf::from)
        .filter(|path| path.is_absolute())
        .map(|root| root.join(app.config().identifier.as_str()))
        .or_else(|| app.path().app_data_dir().ok())?;
    #[cfg(not(windows))]
    let dir = app.path().app_data_dir().ok()?;
    let _ = std::fs::create_dir_all(&dir);
    Some(dir.join("window-state.json"))
}

#[cfg(desktop)]
fn read_window_geometry(path: &Path) -> Option<SavedWindowGeometry> {
    serde_json::from_str(&std::fs::read_to_string(path).ok()?).ok()
}

#[cfg(desktop)]
fn save_window_geometry(window: &tauri::WebviewWindow) {
    let app = window.app_handle();
    let Some(path) = window_state_path(app) else {
        return;
    };
    let maximized = window.is_maximized().unwrap_or(false);
    if window.is_minimized().unwrap_or(false) {
        return;
    }
    let Ok(pos) = window.outer_position() else {
        return;
    };
    // Restoring sets the inner size. The outer size would add the frame at every start.
    let Ok(size) = window.inner_size() else {
        return;
    };
    if size.width < 480 || size.height < 360 || pos.x <= -16000 || pos.y <= -16000 {
        return;
    }
    let geom = SavedWindowGeometry {
        x: pos.x,
        y: pos.y,
        width: size.width,
        height: size.height,
        maximized,
    };
    // Closing the window saves at once and may meet a delayed save.
    static WRITING: Mutex<()> = Mutex::new(());
    let _guard = WRITING.lock().unwrap_or_else(|e| e.into_inner());
    if let Ok(json) = serde_json::to_string_pretty(&geom.after(read_window_geometry(&path))) {
        let _ = std::fs::write(path, json);
    }
}

/// Calls `action` with the latest value once no new one has arrived for `quiet`.
#[cfg(desktop)]
fn debounce<T: Send + 'static>(quiet: Duration, action: impl Fn(T) + Send + 'static) -> Sender<T> {
    let (sender, receiver) = channel();
    std::thread::spawn(move || {
        while let Ok(mut latest) = receiver.recv() {
            while let Ok(newer) = receiver.recv_timeout(quiet) {
                latest = newer;
            }
            action(latest);
        }
    });
    sender
}

#[cfg(desktop)]
fn restore_window_geometry(app: &AppHandle) {
    let Some(geom) = window_state_path(app).and_then(|path| read_window_geometry(&path)) else {
        return;
    };
    let Some(win) = app.get_webview_window("main") else {
        return;
    };
    let screens: Vec<_> = win
        .available_monitors()
        .unwrap_or_default()
        .iter()
        .map(|screen| {
            let area = |at: tauri::PhysicalPosition<i32>, size: tauri::PhysicalSize<u32>| {
                ((at.x, size.width), (at.y, size.height))
            };
            let work = screen.work_area();
            Screen {
                whole: area(*screen.position(), *screen.size()),
                work: area(work.position, work.size),
            }
        })
        .collect();
    geom.place(&win, &screens);
    if geom.maximized {
        let _ = win.maximize();
    }
}

#[tauri::command]
fn open_external_url(url: String) -> Result<(), String> {
    let trimmed = url.trim();
    if trimmed.is_empty() || trimmed.len() > 2048 {
        return Err("Invalid URL length".into());
    }
    if !(trimmed.starts_with("https://") || trimmed.starts_with("http://")) {
        return Err("Only http:// and https:// URLs are permitted".into());
    }
    if trimmed.chars().any(|c| c.is_control() || c == '"') {
        return Err("URL contains invalid characters".into());
    }
    #[cfg(all(desktop, target_os = "windows"))]
    {
        Command::new("rundll32.exe")
            .args(["url.dll,FileProtocolHandler", trimmed])
            .creation_flags(CREATE_NO_WINDOW)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn()
            .map_err(|e| format!("Failed to launch browser: {e}"))?;
        Ok(())
    }
    #[cfg(all(desktop, target_os = "macos"))]
    {
        Command::new("open")
            .arg(trimmed)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn()
            .map_err(|e| format!("Failed to launch browser: {e}"))?;
        Ok(())
    }
    #[cfg(all(desktop, target_os = "linux"))]
    {
        Command::new("xdg-open")
            .arg(trimmed)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn()
            .map_err(|e| format!("Failed to launch browser: {e}"))?;
        Ok(())
    }
    #[cfg(mobile)]
    {
        Err("Use browser navigation on mobile".into())
    }
}

#[cfg(desktop)]
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // Dragging a window sends an event for every step. Write the file once it rests.
    let save_soon = debounce(
        Duration::from_millis(400),
        |window: tauri::WebviewWindow| save_window_geometry(&window),
    );

    let app = tauri::Builder::default()
        .manage(ManagedBackends(Mutex::new(BackendState::default())))
        .plugin(tauri_plugin_notification::init())
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app, shortcut, event| {
                    if event.state == ShortcutState::Pressed
                        && shortcut.matches(Modifiers::CONTROL | Modifiers::SHIFT, Code::Space)
                    {
                        show_main_window(app);
                    }
                })
                .build(),
        )
        .invoke_handler(tauri::generate_handler![
            get_desktop_backend_status,
            ensure_headless_backends,
            stop_managed_backends,
            open_external_url
        ])
        .setup(|app| {
            let handle = app.handle().clone();
            restore_window_geometry(&handle);

            let summon_hotkey =
                Shortcut::new(Some(Modifiers::CONTROL | Modifiers::SHIFT), Code::Space);
            let show_label = if app.global_shortcut().register(summon_hotkey).is_ok() {
                "Show Stage Floor (Ctrl+Shift+Space)"
            } else {
                "Show Stage Floor"
            };

            let item_show = MenuItem::with_id(app, "show", show_label, true, None::<&str>)?;
            let item_backends =
                MenuItem::with_id(app, "backends", "Start local services", true, None::<&str>)?;
            let sep = PredefinedMenuItem::separator(app)?;
            let item_quit = MenuItem::with_id(app, "quit", "Quit Stage Floor", true, None::<&str>)?;
            let tray_menu = Menu::with_items(app, &[&item_show, &item_backends, &sep, &item_quit])?;

            let mut tray_builder = TrayIconBuilder::with_id("stagefloor-tray")
                .menu(&tray_menu)
                .tooltip("Stage Floor")
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "show" => show_main_window(app),
                    "backends" => {
                        // This waits for Hive, so keep it off the thread that draws the menu.
                        let app = app.clone();
                        std::thread::spawn(move || {
                            let managed = app.state::<ManagedBackends>();
                            let status = ensure_backends_inner(&app, &managed.0, false);
                            let _ = app.emit("stagefloor://backends-updated", status);
                        });
                    }
                    "quit" => {
                        let managed = app.state::<ManagedBackends>();
                        shutdown_managed_inner(&managed.0);
                        app.exit(0);
                    }
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        show_main_window(tray.app_handle());
                    }
                });

            if let Some(icon) = app.default_window_icon() {
                tray_builder = tray_builder.icon(icon.clone());
            }
            tray_builder.build(app)?;

            // The webview reads the saved launch preference before starting services.
            // Starting them here would wake both processes even in offline mode.
            Ok(())
        })
        .on_window_event(move |window, event| match event {
            WindowEvent::Resized(_) | WindowEvent::Moved(_) => {
                if let Some(wv) = window.app_handle().get_webview_window(window.label()) {
                    let _ = save_soon.send(wv);
                }
            }
            WindowEvent::CloseRequested { api, .. } => {
                if let Some(wv) = window.app_handle().get_webview_window(window.label()) {
                    save_window_geometry(&wv);
                }
                api.prevent_close();
                let _ = window.hide();
            }
            _ => {}
        })
        .build(tauri::generate_context!())
        .expect("[x] Could not initialize Stage Floor for Windows.");

    app.run(|app_handle, event| match event {
        // The window still exists here, so a move just before quitting is kept.
        RunEvent::ExitRequested { .. } => {
            if let Some(window) = app_handle.get_webview_window("main") {
                save_window_geometry(&window);
            }
        }
        RunEvent::Exit => {
            let managed = app_handle.state::<ManagedBackends>();
            shutdown_managed_inner(&managed.0);
        }
        _ => {}
    });
}

#[cfg(mobile)]
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_notification::init())
        .invoke_handler(tauri::generate_handler![
            get_desktop_backend_status,
            ensure_headless_backends,
            stop_managed_backends,
            open_external_url
        ])
        .run(tauri::generate_context!())
        .expect("[x] Could not run Stage Floor on Android.");
}

#[cfg(all(test, desktop))]
mod tests {
    use super::*;

    #[test]
    fn debounce_runs_once_per_burst_with_the_latest_value() {
        let (done, results) = channel();
        let save = debounce(Duration::from_millis(150), move |step: u32| {
            done.send(step).unwrap()
        });
        let wait = Duration::from_secs(5);
        for burst in [1..=200, 201..=300] {
            let last = *burst.end();
            for step in burst {
                save.send(step).unwrap();
            }
            assert_eq!(results.recv_timeout(wait), Ok(last));
        }
        assert!(results.recv_timeout(Duration::from_millis(400)).is_err());
    }

    #[test]
    fn a_maximized_window_keeps_the_size_it_returns_to() {
        let at = |x, y, width, height, maximized| SavedWindowGeometry {
            x,
            y,
            width,
            height,
            maximized,
        };
        let normal = at(200, 120, 1280, 800, false);
        let full = at(-8, -8, 1920, 1009, true);
        let kept = at(200, 120, 1280, 800, true);
        assert_eq!(full.clone().after(Some(normal.clone())), kept);
        assert_eq!(full.clone().after(Some(kept.clone())), kept);
        assert_eq!(normal.clone().after(Some(kept)), normal);
        assert_eq!(full.clone().after(None), full);
        // Moved to a second screen while maximized: it opens there again.
        let second = at(1912, -8, 2560, 1369, true);
        assert_eq!(second.after(Some(normal)), at(1960, 40, 1280, 800, true));
        // A smaller screen: the middle of the window has to be on it, or it opens elsewhere.
        let large = at(300, 100, 3000, 1800, false);
        let small = at(3832, -8, 1296, 1009, true);
        assert_eq!(small.after(Some(large)), at(3880, 40, 1200, 913, true));
        // The same screen at a lower resolution: the middle is still on it, but the window is too large.
        let lower = at(-8, -8, 1296, 729, true);
        let too_large = at(40, 40, 1800, 1000, false);
        assert_eq!(
            lower.clone().after(Some(too_large)),
            at(40, 40, 1200, 633, true)
        );
        let undocked = at(-8, -8, 1920, 1009, true);
        assert_eq!(
            undocked.after(Some(at(100, 100, 2200, 1200, false))),
            at(88, 88, 1824, 913, true)
        );
        // One that hangs over the edge moves back. A side that fits stays as it is.
        let over_the_edge = at(500, 100, 1000, 600, false);
        assert_eq!(
            lower.clone().after(Some(over_the_edge)),
            at(288, 100, 1000, 600, true)
        );
        let snapped = at(-8, 0, 1296, 721, false);
        assert_eq!(lower.after(Some(snapped)), at(-8, 0, 1296, 721, true));
    }

    /// A window as it was saved.
    fn at(x: i32, y: i32, width: u32, height: u32) -> SavedWindowGeometry {
        SavedWindowGeometry {
            x,
            y,
            width,
            height,
            maximized: false,
        }
    }

    /// A screen with a taskbar of 40 pixels at the bottom.
    fn screen(x: i32, y: i32, width: u32, height: u32) -> Screen {
        Screen {
            whole: ((x, width), (y, height)),
            work: ((x, width), (y, height - 40)),
        }
    }

    /// The frame that Windows adds at 100 percent: borders of 8 pixels and a title bar of 31.
    const FRAME: (u32, u32) = (16, 39);

    #[test]
    fn a_window_larger_than_its_screen_opens_smaller() {
        let small = || screen(0, 0, 1280, 720);
        let large = || screen(0, 0, 1920, 1080);
        // Saved on a larger screen, or before the resolution was lowered.
        let shrunk = Some((40, 40, 1184, 553));
        assert_eq!(at(40, 40, 1800, 1000).on(&[small()], FRAME), shrunk);
        assert_eq!(at(40, 40, 1184, 553).on(&[small()], FRAME), shrunk);
        assert_eq!(
            at(-300, 30, 1800, 600).on(&[small()], FRAME),
            Some((-8, 30, 1184, 600))
        );
        // The title bar needs room too, and more of it at a larger scale.
        assert_eq!(
            at(0, 0, 1280, 660).on(&[small()], FRAME),
            Some((0, 0, 1280, 553))
        );
        assert_eq!(
            at(-16, 0, 1920, 990).on(&[large()], (32, 78)),
            Some((-16, 0, 1920, 882))
        );
        // A screen elsewhere shows nothing of what hangs out here.
        assert_eq!(
            at(40, 40, 1800, 900).on(
                &[screen(0, 0, 1280, 1080), screen(0, 1080, 1920, 1080)],
                FRAME
            ),
            Some((40, 40, 1184, 900))
        );
        assert_eq!(
            at(100, 100, 1500, 1300).on(&[large(), screen(1920, 0, 2560, 1440)], FRAME),
            Some((100, 96, 1500, 913))
        );
        // Hardly any room, but still a window.
        assert_eq!(
            at(40, 40, 1280, 800).on(&[screen(0, 0, 1920, 140)], FRAME),
            Some((40, 0, 1280, 289))
        );
    }

    #[test]
    fn a_window_that_fits_opens_where_it_was() {
        let large = || screen(0, 0, 1920, 1080);
        let second = || screen(1920, 0, 2560, 1440);
        for (window, screens) in [
            // Over the edge, at half the screen, as wide as the screen, and across two of them.
            (at(1200, 300, 1000, 700), vec![large()]),
            (at(-8, 0, 960, 1001), vec![large()]),
            (at(-8, 0, 1920, 1009), vec![large()]),
            (at(300, 20, 3600, 900), vec![large(), second()]),
            // The second screen stands a little lower, which hides a sliver of the window.
            (
                at(300, 0, 3000, 900),
                vec![large(), screen(1920, 10, 1920, 1080)],
            ),
            (
                at(300, 20, 1200, 1700),
                vec![large(), screen(0, 1080, 1920, 1080)],
            ),
            (at(2000, 100, 1280, 800), vec![large(), second()]),
            // The title bar is in the strip of the taskbar.
            (at(300, 1005, 1280, 800), vec![large()]),
        ] {
            let same = Some((window.x, window.y, window.width, window.height));
            assert_eq!(window.on(&screens, FRAME), same);
        }
        let taskbar_left = Screen {
            whole: ((0, 1920), (0, 1080)),
            work: ((60, 1860), (0, 1080)),
        };
        assert_eq!(
            at(-450, 100, 1000, 700).on(&[taskbar_left], FRAME),
            Some((-450, 100, 1000, 700))
        );
        // The screen is gone.
        assert_eq!(at(2000, 100, 1280, 800).on(&[large()], FRAME), None);
        assert_eq!(at(100, 100, 1280, 800).on(&[], FRAME), None);
    }

    /// Like a window on Windows: a new scale changes its size, and it has a larger frame there.
    /// The second part says how large things are to the left and to the right of x = 1920.
    struct SampleWindow(std::cell::RefCell<(i32, i32, u32, u32, u32)>, [u32; 2]);

    impl SampleWindow {
        fn follow_scale(&self) {
            let mut now = self.0.borrow_mut();
            let scale = self.1[usize::from(now.0 + now.2 as i32 / 2 >= 1920)];
            if scale != now.4 {
                (now.2, now.3) = (now.2 * scale / now.4, now.3 * scale / now.4);
                now.4 = scale;
            }
        }
    }

    impl Placed for SampleWindow {
        fn frame(&self) -> (u32, u32) {
            let scale = self.0.borrow().4;
            (FRAME.0 * scale, FRAME.1 * scale)
        }
        fn move_to(&self, x: i32, y: i32) {
            {
                let mut now = self.0.borrow_mut();
                (now.0, now.1) = (x, y);
            }
            self.follow_scale();
        }
        fn resize(&self, width: u32, height: u32) {
            {
                let mut now = self.0.borrow_mut();
                (now.2, now.3) = (width, height);
            }
            self.follow_scale();
        }
    }

    #[test]
    fn a_window_gets_its_place_and_size_on_a_screen_with_another_scale() {
        let screens = [screen(0, 0, 1920, 1080), screen(1920, 0, 3840, 2160)];
        let opened = |saved: SavedWindowGeometry| {
            let window = SampleWindow((60, 60, 1280, 800, 1).into(), [1, 2]);
            saved.place(&window, &screens);
            window.0.into_inner()
        };
        assert_eq!(opened(at(100, 90, 1000, 700)), (100, 90, 1000, 700, 1));
        // One that is too wide moves as well.
        assert_eq!(opened(at(-300, 60, 2100, 700)), (-8, 60, 1824, 700, 1));
        assert_eq!(
            opened(at(2400, 200, 2000, 1200)),
            (2400, 200, 2000, 1200, 2)
        );
        // Only its full width brings the middle to the second screen.
        assert_eq!(opened(at(1000, 200, 2400, 800)), (1000, 200, 2400, 800, 2));
        // It is made smaller for the frame that it has there.
        assert_eq!(opened(at(2400, 0, 2000, 2300)), (2400, 0, 2000, 1962, 2));
        // No screen shows it, so it stays where it opened.
        assert_eq!(opened(at(9000, 0, 2000, 1200)), (60, 60, 1280, 800, 1));

        // The same middle, with the larger scale on the left.
        let window = SampleWindow((60, 60, 1280, 800, 2).into(), [2, 1]);
        at(1000, 100, 2400, 900).place(&window, &screens);
        assert_eq!(window.0.into_inner(), (1000, 100, 2400, 900, 1));
    }

    #[test]
    fn hive_status_follows_the_process_and_names_a_missing_token() {
        struct StopAtEnd<'a>(&'a Mutex<BackendState>, PathBuf);
        impl Drop for StopAtEnd<'_> {
            fn drop(&mut self) {
                shutdown_managed_inner(self.0);
                let _ = std::fs::remove_dir_all(&self.1);
            }
        }
        let dir = std::env::temp_dir().join(format!("stage-floor-hive-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let db = dir.join("hive.db");
        std::env::set_var("STAGEFLOOR_HIVE_DB", &db);
        std::env::remove_var("STAGEFLOOR_HIVE_TOKEN");
        let entry = Path::new(env!("CARGO_MANIFEST_DIR")).join("../server/hive-mcp/index.mjs");
        let port = std::net::TcpListener::bind("127.0.0.1:0")
            .and_then(|free| free.local_addr())
            .unwrap()
            .port();
        let state = Mutex::new(BackendState::default());
        let _stop = StopAtEnd(&state, dir);
        let start = || {
            ensure_hive(&mut state.lock().unwrap(), Some(&entry), port);
            wait_for_hive(&state, port, Duration::from_secs(60))
        };
        let status = || hive_status(&mut state.lock().unwrap(), port);
        assert_eq!(status(), (false, "stopped".to_string()));

        // Hive refuses a network address without a token, and ends.
        std::env::set_var("STAGEFLOOR_HIVE_HOST", "0.0.0.0");
        assert_eq!(start(), (false, "needs-token".to_string()));
        assert_eq!(status(), (false, "needs-token".to_string()));
        assert!(!db.exists());

        std::env::set_var("STAGEFLOOR_HIVE_HOST", "127.0.0.1");
        assert_eq!(start(), (true, "managed".to_string()));
        let mut child = state.lock().unwrap().hive_child.take().unwrap();
        child.kill().unwrap();
        child.wait().unwrap();
        state.lock().unwrap().hive_child = Some(child);
        assert_eq!(status(), (false, "exited".to_string()));

        // Hive with a token names itself only to those who have it, but still counts.
        std::env::set_var("STAGEFLOOR_HIVE_TOKEN", "fixture-only");
        assert_eq!(start(), (true, "managed".to_string()));
        shutdown_managed_inner(&state);
        assert_eq!(status(), (false, "stopped".to_string()));

        // Another program on the port is not Hive, and Hive cannot start there.
        let other = std::net::TcpListener::bind(("127.0.0.1", port)).unwrap();
        std::thread::spawn(move || {
            for mut stream in other.incoming().flatten() {
                let _ = stream.read(&mut [0; 1024]);
                let _ = stream.write_all(b"HTTP/1.1 200 OK\r\nConnection: close\r\n\r\nhello");
            }
        });
        assert_eq!(start(), (false, "port-in-use".to_string()));
        assert!(state.lock().unwrap().hive_child.is_none());
    }

    /// Starts a program on a free port that treats every connection as told.
    fn serve(answer: impl Fn(TcpStream) + Send + Sync + 'static) -> u16 {
        let server = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let port = server.local_addr().unwrap().port();
        let answer = std::sync::Arc::new(answer);
        std::thread::spawn(move || {
            for stream in server.incoming().flatten() {
                let answer = answer.clone();
                std::thread::spawn(move || answer(stream));
            }
        });
        port
    }

    #[test]
    fn a_late_hive_answer_keeps_the_last_status_for_a_while() {
        const ALWAYS: usize = usize::MAX;
        let late = std::sync::Arc::new(Mutex::new(ALWAYS));
        let left = late.clone();
        let port = serve(move |mut stream| {
            let _ = stream.read(&mut [0; 1024]);
            let is_late = {
                let mut left = left.lock().unwrap();
                let is_late = *left > 0;
                if *left != ALWAYS {
                    *left = left.saturating_sub(1);
                }
                is_late
            };
            if is_late {
                std::thread::sleep(Duration::from_secs(4));
            }
            let _ = stream
                .write_all(b"HTTP/1.1 200 OK\r\n\r\n{\"ok\":true,\"service\":\"stagefloor-hive\"}");
        });
        let state = Mutex::new(BackendState::default());
        let status = || hive_status(&mut state.lock().unwrap(), port);
        let status_later = || {
            let later = Instant::now() + HIVE_PATIENCE + Duration::from_secs(1);
            hive_status_at(&mut state.lock().unwrap(), port, later)
        };
        let next_late = |answers| *late.lock().unwrap() = answers;
        // Nobody knows yet who this is, so do not name another program or start a second Hive.
        assert_eq!(status(), (false, "not-answering".to_string()));
        ensure_hive(&mut state.lock().unwrap(), Some(Path::new("none")), port);
        assert!(state.lock().unwrap().hive_child.is_none());
        assert_eq!(status(), (false, "not-answering".to_string()));

        next_late(0);
        assert_eq!(status(), (true, "external".to_string()));
        next_late(ALWAYS);
        assert_eq!(status(), (true, "external".to_string()));
        assert_eq!(status(), (true, "external".to_string()));

        // Nobody asked for a while, and it happens to be busy for two questions.
        next_late(2);
        assert_eq!(status_later(), (true, "external".to_string()));

        // It does not count for ever.
        next_late(ALWAYS);
        assert_eq!(status(), (true, "external".to_string()));
        assert_eq!(status_later(), (false, "not-answering".to_string()));
        assert_eq!(status(), (false, "not-answering".to_string()));
        next_late(0);
        assert_eq!(status(), (true, "external".to_string()));
        // One answer, and the time starts again.
        next_late(ALWAYS);
        assert_eq!(status(), (true, "external".to_string()));
    }

    #[test]
    fn a_started_hive_that_stays_silent_is_not_starting_any_more() {
        let port = serve(|stream| {
            std::thread::sleep(Duration::from_secs(20));
            drop(stream);
        });
        let mut wait = Command::new(find_node_binary());
        wait.args(["-e", "setTimeout(() => {}, 60000)"]);
        configure_hidden(&mut wait);
        let state = Mutex::new(BackendState {
            hive_child: Some(wait.spawn().unwrap()),
            ..Default::default()
        });
        let first = hive_status(&mut state.lock().unwrap(), port);
        let later = Instant::now() + HIVE_PATIENCE + Duration::from_secs(1);
        let last = hive_status_at(&mut state.lock().unwrap(), port, later);
        shutdown_managed_inner(&state);
        assert_eq!(first, (false, "managed-starting".to_string()));
        assert_eq!(last, (false, "not-answering".to_string()));
    }

    #[test]
    fn a_silent_program_does_not_hold_up_the_start() {
        let port = serve(|stream| {
            std::thread::sleep(Duration::from_secs(20));
            drop(stream);
        });
        let state = Mutex::new(BackendState::default());
        let start = Instant::now();
        let status = wait_for_hive(&state, port, Duration::from_secs(12));
        assert_eq!(status, (false, "not-answering".to_string()));
        assert!(
            start.elapsed() < Duration::from_secs(8),
            "{:?}",
            start.elapsed()
        );
    }

    #[test]
    fn the_request_goes_out_in_one_piece() {
        struct Pieces(Vec<Vec<u8>>);
        impl Write for Pieces {
            fn write(&mut self, piece: &[u8]) -> std::io::Result<usize> {
                self.0.push(piece.to_vec());
                Ok(piece.len())
            }
            fn flush(&mut self) -> std::io::Result<()> {
                Ok(())
            }
        }
        let mut pieces = Pieces(Vec::new());
        send_request(&mut pieces, ([127, 0, 0, 1], 3774).into()).unwrap();
        assert_eq!(pieces.0.len(), 1);
        assert!(pieces.0[0].ends_with(b"Host: 127.0.0.1:3774\r\nConnection: close\r\n\r\n"));
    }

    #[test]
    fn a_wait_that_ends_too_early_is_late_and_not_another_program() {
        use std::io::ErrorKind::{ConnectionReset, TimedOut, WouldBlock};
        let deadline = Instant::now() + Duration::from_secs(60);
        for kind in [TimedOut, WouldBlock] {
            assert!(read_answer(deadline, |_, _| Err(kind.into())) == HivePort::Late);
        }
        assert!(read_answer(deadline, |_, _| Err(ConnectionReset.into())) == HivePort::Other);
        // What has arrived until then still counts.
        let mut parts = vec![
            &b"\"stagefloor-hive\"}"[..],
            b"HTTP/1.1 200 OK\r\n\r\n{\"service\":",
        ];
        let found = read_answer(deadline, |_, buffer| {
            let part = parts.pop().ok_or(TimedOut)?;
            buffer[..part.len()].copy_from_slice(part);
            Ok(part.len())
        });
        assert!(found == HivePort::Hive);
    }

    #[test]
    fn a_program_that_keeps_sending_does_not_hold_up_the_check() {
        let port = serve(|mut stream| {
            for _ in 0..80 {
                if stream.write_all(b"more\n").is_err() {
                    return;
                }
                std::thread::sleep(Duration::from_millis(100));
            }
        });
        let start = Instant::now();
        let status = hive_status(&mut BackendState::default(), port);
        assert_eq!(status, (false, "port-in-use".to_string()));
        assert!(
            start.elapsed() < Duration::from_secs(5),
            "{:?}",
            start.elapsed()
        );
    }
}
