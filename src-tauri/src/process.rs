//! Running other programs: finding them, never through a shell, with a time limit and a way to stop them.
use crate::desktop::Res;
use std::{
    env, fs,
    io::{Read, Write},
    path::{Path, PathBuf},
    process::{Child, Command, Stdio},
    sync::atomic::{AtomicU64, Ordering},
    thread,
    time::{Duration, Instant},
};

fn home() -> PathBuf {
    env::home_dir().unwrap_or_default()
}

/// Installers often use folders a desktop application does not inherit in PATH.
pub fn which(bin: &str) -> Option<PathBuf> {
    let mut dirs: Vec<PathBuf> = env::split_paths(&env::var_os("PATH").unwrap_or_default()).collect();
    dirs.push(home().join(".local/bin"));
    if cfg!(windows) {
        let var = |name: &str| PathBuf::from(env::var_os(name).unwrap_or_default());
        dirs.push(var("APPDATA").join("npm"));
        dirs.push(var("LOCALAPPDATA").join("Android/Sdk/platform-tools"));
        dirs.push(var("ProgramFiles").join("Docker/Docker/resources/bin"));
    } else {
        dirs.extend([home().join(".opencode/bin"), home().join(".t3/bin"), home().join("Android/Sdk/platform-tools"), "/usr/local/bin".into()]);
    }
    let names: Vec<String> = if cfg!(windows) { ["exe", "cmd", "bat"].iter().map(|e| format!("{bin}.{e}")).collect() } else { vec![bin.into()] };
    dirs.iter().filter(|d| d.is_absolute()).flat_map(|d| names.iter().map(move |n| d.join(n))).find(|f| runs(f))
}
/// Whether it is a program and not a document. Windows tells them apart by the name.
pub fn runs(file: &Path) -> bool {
    #[cfg(unix)]
    return file.metadata().is_ok_and(|m| m.is_file() && std::os::unix::fs::PermissionsExt::mode(&m.permissions()) & 0o111 != 0);
    // winget is an alias of the Microsoft Store, a link that cannot be followed.
    #[cfg(windows)]
    fs::symlink_metadata(file).is_ok_and(|m| !m.is_dir())
}

pub fn command(file: &PathBuf) -> Command {
    let mut c = Command::new(file);
    #[cfg(windows)]
    std::os::windows::process::CommandExt::creation_flags(&mut c, 0x0800_0000); // no console window
    #[cfg(unix)]
    std::os::unix::process::CommandExt::process_group(&mut c, 0);
    #[cfg(unix)]
    if let Some(own) = env::var_os("APPDIR") {
        outside(&mut c, &own.to_string_lossy());
    }
    c
}
/// An AppImage points the system at the libraries it carries, and with those other programs break.
#[cfg(unix)]
fn outside(c: &mut Command, own: &str) {
    for (name, value) in env::vars_os().filter_map(|(k, v)| Some((k, v.into_string().ok()?))) {
        if value.contains(own) {
            let rest = value.split(':').filter(|part| !part.is_empty() && !part.starts_with(own)).collect::<Vec<_>>().join(":");
            if rest.is_empty() { c.env_remove(name) } else { c.env(name, rest) };
        }
    }
    // Its own start-up script chooses these.
    c.env_remove("GDK_BACKEND").env_remove("GTK_THEME");
}

/// The launcher starts other processes: stop the whole tree.
fn kill(child: &mut Child) {
    let id = child.id();
    let _ = if cfg!(windows) {
        command(&PathBuf::from("taskkill")).args(["/pid", &id.to_string(), "/T", "/F"]).output()
    } else {
        Command::new("kill").args(["-KILL", "--", &format!("-{id}")]).output()
    };
    let _ = child.kill();
}

/// Keeps the end of what a program writes, so an endless one cannot fill the memory.
fn collect(mut from: impl Read + Send + 'static, max: usize) -> thread::JoinHandle<Vec<u8>> {
    thread::spawn(move || {
        let (mut all, mut buffer) = (Vec::new(), [0; 16384]);
        while let Ok(n @ 1..) = from.read(&mut buffer) {
            all.extend_from_slice(&buffer[..n]);
            if all.len() > max * 2 {
                all.drain(..all.len() - max);
            }
        }
        all
    })
}

pub struct Output {
    pub code: i32,
    pub out: Vec<u8>,
    pub err: String,
}

/// Incremented to stop everything that is running.
#[derive(Default)]
pub struct Stop(AtomicU64);
impl Stop {
    pub fn all(&self) {
        self.0.fetch_add(1, Ordering::SeqCst);
    }
    pub fn now(&self) -> u64 {
        self.0.load(Ordering::SeqCst)
    }
}

pub fn run(label: &str, mut c: Command, input: &str, limit: Duration, stop: &Stop) -> Res<Output> {
    let (started, turn) = (Instant::now(), stop.now());
    let mut child = c.stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::piped()).spawn()
        .map_err(|e| format!("No he podido iniciar {label}: {e}"))?;
    let (mut stdin, input) = (child.stdin.take().unwrap(), input.as_bytes().to_vec());
    thread::spawn(move || stdin.write_all(&input)); // the program may exit without reading
    let out = collect(child.stdout.take().unwrap(), 20_000_000);
    let err = collect(child.stderr.take().unwrap(), 20_000);
    // What it leaves behind may keep the output open after it ends: until that is read, it can still be stopped.
    // shortcut: on Windows what a finished launcher left behind is abandoned, not killed; use a job object if it piles up
    let status = loop {
        if let (Some(status), true) = (child.try_wait().map_err(|e| e.to_string())?, out.is_finished() && err.is_finished()) {
            break status;
        }
        let reason = if stop.now() != turn { Some("Tarea cancelada.".to_string()) }
            else if started.elapsed() > limit { Some(format!("{label} ha superado el tiempo máximo.")) } else { None };
        if let Some(reason) = reason {
            kill(&mut child);
            let _ = child.wait();
            return Err(reason);
        }
        thread::sleep(Duration::from_millis(30));
    };
    Ok(Output { code: status.code().unwrap_or(-1), out: out.join().unwrap_or_default(), err: plain(&err.join().unwrap_or_default()) })
}

/// Text without the colours and cursor movements meant for a terminal. The library drops tabs too, so they go first.
pub fn plain(bytes: &[u8]) -> String {
    strip_ansi_escapes::strip_str(String::from_utf8_lossy(bytes).replace('\t', "    ")).trim().to_string()
}
pub fn tail(text: &str, max: usize) -> &str {
    let from = text.char_indices().rev().nth(max - 1).map_or(0, |(i, _)| i);
    &text[from..]
}

pub fn write_private(path: &PathBuf, text: &str) -> Res<()> {
    let part = path.with_extension("tmp");
    let mut open = fs::OpenOptions::new();
    open.write(true).create(true).truncate(true);
    // On Windows the user's own folder is already closed to others.
    #[cfg(unix)]
    std::os::unix::fs::OpenOptionsExt::mode(&mut open, 0o600);
    open.open(&part).and_then(|mut f| f.write_all(text.as_bytes())).and_then(|_| fs::rename(&part, path)).map_err(|e| format!("No he podido guardar {}: {e}", path.display()))
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;

    #[test]
    fn otros_programas_no_reciben_las_bibliotecas_del_appimage() {
        let path = env::var("PATH").unwrap();
        let first = env::split_paths(&path).next().unwrap();
        let mut c = Command::new("/bin/sh");
        outside(&mut c, first.to_str().unwrap());
        let given = c.get_envs().find(|(k, _)| *k == "PATH").unwrap().1; // none if that was the only folder
        assert!(given.is_none_or(|v| !v.is_empty() && !env::split_paths(v).any(|p| p.starts_with(&first))));
        assert!(c.get_envs().any(|(k, v)| k == "GDK_BACKEND" && v.is_none()));
    }
    #[test]
    fn un_documento_no_es_un_programa() {
        let dir = tempfile::tempdir().unwrap();
        fs::write(dir.path().join("x"), "").unwrap();
        assert!(runs(Path::new("/bin/sh")) && !runs(&dir.path().join("x")) && !runs(dir.path()));
    }
    #[test]
    fn lo_que_deja_un_lanzador_no_alarga_el_plazo() {
        let mut c = command(&PathBuf::from("/bin/sh"));
        c.args(["-c", "sleep 5 & exit 0"]);
        let started = Instant::now();
        let e = run("Prueba", c, "", Duration::from_millis(200), &Stop::default()).err().unwrap();
        assert!(e.contains("tiempo máximo") && started.elapsed() < Duration::from_secs(3), "{e}");
    }
}
