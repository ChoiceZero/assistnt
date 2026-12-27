//! The containers with everything that does not need the desktop, and the link to them.
use crate::{desktop::Res, process::{command, which}};
use std::{
    io::{BufRead, BufReader, Read, Write},
    net::{SocketAddr, TcpStream},
    path::Path,
    process::Stdio,
    time::Duration,
};

const CORE: SocketAddr = SocketAddr::V4(std::net::SocketAddrV4::new(std::net::Ipv4Addr::LOCALHOST, 48765));

/// Tells the core what this computer has. It goes from here, so the interface never handles the keys.
pub fn tell(token: &str, body: &str) -> Res<()> {
    let send = || -> std::io::Result<String> {
        let mut s = TcpStream::connect_timeout(&CORE, Duration::from_secs(3))?;
        s.set_read_timeout(Some(Duration::from_secs(5)))?;
        write!(s, "POST /host HTTP/1.1\r\nHost: 127.0.0.1\r\nAuthorization: Bearer {token}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}", body.len())?;
        let mut answer = String::new();
        s.read_to_string(&mut answer)?;
        Ok(answer)
    };
    match send() {
        Ok(a) if a.starts_with("HTTP/1.1 204") => Ok(()),
        Ok(a) => Err(format!("La infraestructura ha respondido: {}", a.lines().next().unwrap_or("nada"))),
        Err(e) => Err(format!("Sin conexión con la infraestructura: {e}")),
    }
}

/// Builds the image if this version has none, and starts everything. Safe to call when it is already running.
pub fn start(folder: &Path, token: &str, line: impl Fn(String)) -> Res<()> {
    let docker = which("docker").ok_or("Docker no está instalado. Instala Docker Desktop desde docker.com y vuelve a intentarlo.")?;
    let quiet = |args: &[&str]| command(&docker).args(args).output().is_ok_and(|o| o.status.success());
    if !quiet(&["info"]) {
        line("Arrancando Docker...".into());
        if !quiet(&["desktop", "start"]) || !quiet(&["info"]) {
            return Err("Docker no está en marcha. Abre Docker Desktop, espera a que arranque y vuelve a intentarlo.".into());
        }
    }
    let version = env!("CARGO_PKG_VERSION");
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
