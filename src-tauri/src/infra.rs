//! The containers with everything that does not need the desktop, and the link to them.
use crate::{desktop::Res, process::{command, which, write_private}};
use std::{
    fs,
    io::{BufRead, BufReader, Read, Write},
    net::{SocketAddr, TcpStream},
    path::Path,
    process::Stdio,
    sync::Mutex,
    time::Duration,
};

const CORE: SocketAddr = SocketAddr::V4(std::net::SocketAddrV4::new(std::net::Ipv4Addr::LOCALHOST, 48765));

/// The key the interface and the core recognise each other by. Made once and kept with the user's data.
pub fn token(dir: &Path) -> Res {
    let file = dir.join("core-token");
    if let Ok(t) = fs::read_to_string(&file) && t.len() == 64 {
        return Ok(t);
    }
    let mut bytes = [0u8; 32];
    getrandom::fill(&mut bytes).map_err(|e| e.to_string())?;
    let token: String = bytes.iter().map(|b| format!("{b:02x}")).collect();
    write_private(&file, &token)?;
    Ok(token)
}

/// Asks the core something. Returns the HTTP status and the body. `language` is the computer's, like "en-GB", or empty.
pub fn post(token: &str, path: &str, body: &str, language: &str, wait: Duration) -> std::io::Result<(u16, String)> {
    let mut s = TcpStream::connect_timeout(&CORE, Duration::from_secs(3))?;
    s.set_read_timeout(Some(wait))?;
    write!(s, "POST {path} HTTP/1.1\r\nHost: 127.0.0.1\r\nAuthorization: Bearer {token}\r\nAccept-Language: {language}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}", body.len())?;
    let mut answer = String::new();
    s.read_to_string(&mut answer)?;
    let (head, body) = answer.split_once("\r\n\r\n").unwrap_or_default();
    Ok((head.split(' ').nth(1).and_then(|code| code.parse().ok()).unwrap_or(0), body.into()))
}

/// Tells the core what this computer has. It goes from here, so the interface never handles the keys.
#[allow(dead_code)] // jarvis-cli shares this file and has nothing to tell
pub fn tell(token: &str, body: &str) -> Res<()> {
    match post(token, "/host", body, "", Duration::from_secs(5)) {
        Ok((204, _)) => Ok(()),
        Ok((code, _)) => Err(format!("La infraestructura ha respondido: {code}")),
        Err(e) => Err(format!("Sin conexión con la infraestructura: {e}")),
    }
}

pub fn running() -> bool {
    TcpStream::connect_timeout(&CORE, Duration::from_secs(3)).is_ok()
}

const NO_DOCKER: &str = "Docker no está instalado. Instala Docker Desktop desde docker.com y vuelve a intentarlo.";
/// Starting and stopping at the same time would leave it half way.
static ONE_AT_A_TIME: Mutex<()> = Mutex::new(());

/// Left in the user's data while it is stopped on purpose, so that an open window does not start it again by itself.
fn mark(data: &Path) -> std::path::PathBuf {
    data.join("server-stopped")
}
#[allow(dead_code)] // jarvis-cli only starts it when told to
pub fn stopped(data: &Path) -> bool {
    mark(data).exists()
}

/// What the containers keep stays in their volumes. False if there was nothing to stop.
pub fn stop(data: &Path) -> Res<bool> {
    let _guard = ONE_AT_A_TIME.lock();
    let docker = which("docker").ok_or(NO_DOCKER)?;
    // By their label and not with the compose file, which is not at hand everywhere.
    let list = command(&docker).args(["ps", "--quiet", "--filter", "label=com.docker.compose.project=jarvis"]).output().map_err(|e| format!("No he podido usar Docker: {e}"))?;
    let ids = String::from_utf8_lossy(&list.stdout).split_whitespace().map(String::from).collect::<Vec<_>>();
    fs::write(mark(data), "").map_err(|e| format!("No he podido guardar {}: {e}", mark(data).display()))?;
    let failed = |why: String| {
        let _ = fs::remove_file(mark(data));
        Err(why)
    };
    if !ids.is_empty() {
        match command(&docker).arg("stop").args(&ids).output() {
            Err(e) => return failed(format!("No he podido usar Docker: {e}")),
            Ok(out) if !out.status.success() => return failed(format!("Docker ha fallado: {}", String::from_utf8_lossy(&out.stderr).trim())),
            Ok(_) => {}
        }
    }
    // The port takes a moment to close.
    if (0..20).all(|_| running() && { std::thread::sleep(Duration::from_millis(100)); true }) {
        return failed("El servidor en marcha no es de los contenedores de JARVIS, así que no puedo pararlo.".into());
    }
    Ok(!ids.is_empty())
}

/// Builds the image if this version has none, and starts everything. Safe to call when it is already running.
pub fn start(folder: &Path, data: &Path, token: &str, version: &str, line: impl Fn(String)) -> Res<()> {
    let _guard = ONE_AT_A_TIME.lock();
    let _ = fs::remove_file(mark(data));
    let docker = which("docker").ok_or(NO_DOCKER)?;
    let quiet = |args: &[&str]| command(&docker).args(args).output().is_ok_and(|o| o.status.success());
    if !quiet(&["info"]) {
        line("Arrancando Docker...".into());
        if !quiet(&["desktop", "start"]) || !quiet(&["info"]) {
            return Err("Docker no está en marcha. Abre Docker Desktop, espera a que arranque y vuelve a intentarlo.".into());
        }
    }
    let compose = |args: &[&str]| -> Res<()> {
        let mut child = command(&docker).args(["compose", "--progress", "plain", "-f"]).arg(folder.join("compose.yml")).args(args)
            .env("JARVIS_TOKEN", token).env("JARVIS_VERSION", version)
            .stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::piped()).spawn().map_err(|e| format!("No he podido usar Docker: {e}"))?;
        let mut last = String::new();
        for l in BufReader::new(child.stderr.take().unwrap()).split(b'\n').map_while(Result::ok) {
            let l = String::from_utf8_lossy(&l).trim().to_string();
            if !l.is_empty() {
                last = l.clone();
                line(l);
            }
        }
        if child.wait().is_ok_and(|s| s.success()) { Ok(()) } else { Err(format!("Docker ha fallado: {last}")) }
    };
    if !quiet(&["image", "inspect", &format!("jarvis-core:{version}")]) {
        line("Preparando el contenedor...".into());
        compose(&["build", "core"])?;
    }
    line("Arrancando los contenedores...".into());
    compose(&["up", "-d", "--wait"])
}
