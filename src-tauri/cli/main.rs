//! jarvis-cli: installs, prepares, updates, configures, starts and stops JARVIS from a terminal. The settings themselves are in the
//! container, which also decides what is valid; this asks it with the key the application left on this computer.
use serde_json::{Value, json};
use std::{
    cell::RefCell,
    env, fs,
    io::{IsTerminal, Write, stdin, stdout},
    path::{Path, PathBuf},
    process::{Command, ExitCode, Stdio},
    thread::sleep,
    time::{Duration, Instant},
};
use sysinfo::{Pid, ProcessRefreshKind, ProcessesToUpdate, System, UpdateKind};

mod desktop {
    pub type Res<T = String> = Result<T, String>;
}
#[path = "../src/infra.rs"]
mod infra;
#[path = "../src/power.rs"]
mod power;
#[path = "../src/process.rs"]
#[allow(dead_code)]
mod process;
use desktop::Res;

/// Of package.json, like the application.
const VERSION: &str = env!("JARVIS_VERSION");
const RELEASES: &str = "https://api.github.com/repos/ChoiceZero/assistnt/releases?per_page=30";
const DOWNLOADS: &str = "https://github.com/ChoiceZero/assistnt/releases/download";

// Texts: the same tables as the interface, with the Spanish text as the key.

thread_local!(static TABLE: RefCell<Value> = const { RefCell::new(Value::Null) });
/// "en-GB", "en_GB.UTF-8" and "en" are the same. Any other language gets Spanish.
fn set_language(tag: &str) -> &'static str {
    let (id, table) = match tag.split(['-', '_', '.']).next() {
        Some("en") => ("en", include_str!("../../shared/i18n/en.json")),
        Some("eu") => ("eu", include_str!("../../shared/i18n/eu.json")),
        Some("gl") => ("gl", include_str!("../../shared/i18n/gl.json")),
        Some("ca") => ("ca", include_str!("../../shared/i18n/ca.json")),
        _ => ("es", "null"),
    };
    TABLE.set(serde_json::from_str(table).unwrap_or_default());
    id
}
fn tr(text: &str) -> String {
    TABLE.with_borrow(|table| table[text].as_str().unwrap_or(text).to_string())
}
/// Tests look for the first argument in the tables, so it is always written here in full.
fn t(text: &str, values: &[&str]) -> String {
    values.iter().enumerate().fold(tr(text), |all, (i, v)| all.replace(&format!("{{{i}}}"), v))
}
/// What the code shared with the application says, always in Spanish and with one thing filled in at most.
fn native(text: &str) -> String {
    TABLE.with_borrow(|table| {
        let known = table.as_object()?;
        if let Some(found) = known.get(text) {
            return found.as_str().map(String::from);
        }
        known.iter().filter_map(|(key, value)| {
            let (before, after) = key.split_once("{0}").filter(|(before, after)| before.len() > 9 && !after.contains('{'))?;
            Some((key.len(), value.as_str()?.replace("{0}", text.strip_prefix(before)?.strip_suffix(after)?)))
        }).max().map(|(_, found)| found)
    }).unwrap_or_else(|| text.to_string())
}

#[cfg(windows)]
fn system_language() -> String {
    let mut name = [0u16; 85];
    let len = unsafe { windows::Win32::Globalization::GetUserDefaultLocaleName(&mut name) };
    String::from_utf16_lossy(&name[..(len.max(1) - 1) as usize])
}
#[cfg(not(windows))]
fn system_language() -> String {
    ["LC_ALL", "LC_MESSAGES", "LANG"].iter().filter_map(|k| env::var(k).ok()).find(|v| !v.is_empty()).unwrap_or_default()
}

/// The same, as the web writes it: "en_GB.UTF-8" is "en-GB". Without a language ("C", or nothing), the one this program speaks then.
fn language_tag(system: &str) -> String {
    let tag: String = system.split(['.', '@']).next().unwrap_or_default().chars().map(|c| if c == '_' { '-' } else { c }).filter(|c| c.is_ascii_alphanumeric() || *c == '-').collect();
    if ["", "C", "POSIX"].contains(&tag.as_str()) { "es-ES".into() } else { tag }
}

// Questions.

fn ask(question: &str, default: &str) -> Res {
    print!("{question} [{default}]: ");
    let _ = stdout().flush();
    let mut line = String::new();
    if stdin().read_line(&mut line).map_err(|e| e.to_string())? == 0 {
        println!();
        return Err(t("Falta una respuesta. Usa esta orden en un terminal.", &[]));
    }
    Ok(if line.trim().is_empty() { default.to_string() } else { line.trim().to_string() })
}
fn yes(question: &str, default: bool) -> Res<bool> {
    let (yes, no) = (t("sí", &[]), t("no", &[]));
    let answer = ask(&format!("{question} ({yes}/{no})"), if default { &yes } else { &no })?.to_lowercase();
    Ok(answer.chars().next() == yes.chars().next())
}

// This computer.

fn data() -> Res<PathBuf> {
    let base = if cfg!(windows) { env::var_os("LOCALAPPDATA").map(PathBuf::from) }
        else { env::var_os("XDG_DATA_HOME").map(PathBuf::from).filter(|p| p.is_absolute()).or_else(|| Some(env::home_dir()?.join(".local/share"))) };
    let dir = env::var_os("JARVIS_DATA").map(PathBuf::from).or_else(|| Some(base?.join("com.choicezero.jarvis"))).ok_or("HOME")?;
    fs::create_dir_all(&dir).map_err(|e| format!("{}: {e}", dir.display()))?;
    Ok(dir)
}
fn app_image() -> Option<PathBuf> {
    Some(env::home_dir()?.join(".local/bin/JARVIS.AppImage"))
}
/// An AppImage does not say its version, so the one installed from here is written down with its size, to know that it is still the same file.
fn image_note(image: &Path) -> Res<(PathBuf, String)> {
    let size = fs::metadata(image).map_err(|e| format!("{}: {e}", image.display()))?.len();
    Ok((data()?.join("appimage-version"), format!(" {size}")))
}
fn image_version(image: &Path) -> Option<String> {
    let (note, size) = image_note(image).ok()?;
    Some(fs::read_to_string(note).ok()?.strip_suffix(&size)?.into())
}
fn output(program: &str, args: &[&str]) -> Option<String> {
    let out = Command::new(program).args(args).output().ok().filter(|o| o.status.success())?;
    Some(String::from_utf8_lossy(&out.stdout).trim().to_string())
}

/// An AppImage does not appear in the menu of the desktop by itself, and the .deb does.
fn menu_entry(image: &Path) -> Res<()> {
    let icon = data()?.join("icon.png");
    let folder = env::var_os("XDG_DATA_HOME").map(PathBuf::from).filter(|p| p.is_absolute()).or_else(|| Some(env::home_dir()?.join(".local/share"))).ok_or("HOME")?.join("applications");
    // What means something inside the quotes of an entry. The bar goes twice: the file reads it once before.
    let program = image.display().to_string().replace('\\', "\\\\\\\\").replace('"', "\\\\\"").replace('`', "\\\\`").replace('$', "\\\\$").replace('%', "%%");
    let entry = format!("[Desktop Entry]\nType=Application\nName=JARVIS\nExec=\"{program}\"\nIcon={}\nTerminal=false\nCategories=Utility;\n", icon.display());
    fs::write(&icon, include_bytes!("../icons/128x128.png")).and_then(|_| fs::create_dir_all(&folder)).and_then(|_| fs::write(folder.join("jarvis.desktop"), entry))
        .map_err(|e| format!("{}: {e}", folder.display()))
}

/// The folder for the containers and the version. An AppImage has neither at hand, so it does not count.
fn installed() -> Option<(PathBuf, String)> {
    let infra = |dir: &Path| dir.join(if cfg!(windows) { "infra" } else { "../lib/JARVIS/infra" });
    // This program may have come with the application, or on its own.
    let here = env::current_exe().ok().and_then(|exe| Some(infra(exe.parent()?)));
    if let Some(here) = here.filter(|f| f.join("compose.yml").exists()) {
        return Some((here, VERSION.into()));
    }
    let (dir, version) = if cfg!(windows) {
        let value = |name: &str| {
            let key = r"HKCU\Software\Microsoft\Windows\CurrentVersion\Uninstall\JARVIS";
            Some(output("reg", &["query", key, "/v", name])?.split_once("REG_SZ")?.1.trim().trim_matches('"').to_string())
        };
        (PathBuf::from(value("InstallLocation")?), value("DisplayVersion")?)
    } else {
        ("/usr/bin".into(), output("dpkg-query", &["-W", "-f=${Version}", "jarvis"])?)
    };
    Some((infra(&dir), version)).filter(|(f, _)| f.join("compose.yml").exists())
}

/// The application itself, to open it.
fn program() -> Option<PathBuf> {
    let name = if cfg!(windows) { "jarvis.exe" } else { "jarvis" };
    let beside = env::current_exe().ok().and_then(|exe| Some(exe.parent()?.join(name)));
    let installed = installed().and_then(|(infra, _)| if cfg!(windows) { Some(infra.parent()?.join(name)) } else { Some("/usr/bin/jarvis".into()) });
    [beside, installed, app_image()].into_iter().flatten().find(|f| f.is_file())
}
/// Those of the open application. By its path: another program may have the same name.
fn open() -> Res<(System, Vec<Pid>)> {
    // A new list each time: the old one remembers those that have ended.
    let mut system = System::new().map_err(|e| e.to_string())?;
    let real = |f: &Path| f.canonicalize().unwrap_or_else(|_| f.into());
    let program = program().map(|p| real(&p));
    system.refresh_processes_specifics(ProcessesToUpdate::All, true, ProcessRefreshKind::nothing().with_exe(UpdateKind::Always));
    let ids = system.processes().iter().filter(|(_, p)| p.thread_kind().is_none() && p.exe().is_some_and(|exe| {
        // An AppImage runs from a folder of its own, different each time.
        Some(real(exe)) == program || exe.to_string_lossy().contains("/.mount_JARVIS") && exe.file_name() == Some("jarvis".as_ref())
    })).map(|(id, _)| *id).collect();
    Ok((system, ids))
}
fn close_app() -> Res<bool> {
    if open()?.1.is_empty() {
        return Ok(false);
    }
    // Asked first, so that it stops the agents it has working.
    if let Some(program) = program() {
        let _ = process::command(&program).arg("--quit").stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null()).spawn();
    }
    let gone = || (0..40).any(|_| open().is_ok_and(|(_, ids)| ids.is_empty()) || { sleep(Duration::from_millis(250)); false });
    if !gone() {
        let (system, ids) = open()?;
        for id in ids {
            system.process(id).map(|p| p.kill());
        }
        if !gone() {
            return Err(t("JARVIS no se ha cerrado.", &[]));
        }
    }
    Ok(true)
}
fn open_app() -> Res<()> {
    let program = program().ok_or_else(|| t("JARVIS no está instalado. Usa «jarvis-cli install».", &[]))?;
    process::command(&program).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null()).spawn().map_err(|e| format!("{}: {e}", program.display()))?;
    println!("{}", t("JARVIS se está abriendo.", &[]));
    Ok(())
}
fn start_server() -> Res<()> {
    let (folder, version) = installed().ok_or_else(|| t("JARVIS no está instalado. Usa «jarvis-cli install».", &[]))?;
    let data = data()?;
    infra::start(&folder, &data, &infra::token(&data)?, &version, |line| println!("{}", native(&line)))?;
    println!("{}", t("El servidor está en marcha.", &[]));
    Ok(())
}

/// Without `what`, both. The window first when closing, and last when opening: without a server it has nothing to show.
fn control(order: &str, what: Option<&str>) -> Res<()> {
    let (server, app) = (what != Some("app"), what != Some("server"));
    let mut reopen = app && order == "start";
    if order != "start" {
        if app {
            let was = close_app()?;
            println!("{}", if was { t("JARVIS se ha cerrado.", &[]) } else { t("JARVIS no estaba abierto.", &[]) });
            reopen = order == "restart" && (was || what == Some("app"));
        }
        if server {
            let was = infra::stop(&data()?)?;
            println!("{}", if was { t("El servidor se ha parado.", &[]) } else { t("El servidor no estaba en marcha.", &[]) });
        }
    }
    // An AppImage keeps the containers inside: only opening it starts them.
    if server && order != "stop" && !(reopen && installed().is_none()) {
        start_server()?;
    }
    if reopen { open_app() } else { Ok(()) }
}
fn status() -> Res<()> {
    println!("{}", if infra::running() { t("El servidor está en marcha.", &[]) } else { t("El servidor está parado.", &[]) });
    println!("{}", if open()?.1.is_empty() { t("JARVIS está cerrado.", &[]) } else { t("JARVIS está abierto.", &[]) });
    Ok(())
}

/// The words of the terminal and the ones of the application.
const POWER: [(&str, &str); 6] = [("lock", "bloquear"), ("sleep", "suspender"), ("hibernate", "hibernar"), ("signout", "cerrar sesion"), ("restart", "reiniciar"), ("shutdown", "apagar")];
fn power(order: &str, sure: bool) -> Res<()> {
    let (_, action) = POWER.iter().find(|(name, _)| *name == order).ok_or_else(|| t("No conozco «{0}». Usa «jarvis-cli help».", &[order]))?;
    power::check(action)?;
    let question = match *action {
        "cerrar sesion" => t("¿Cierro tu sesión?", &[]),
        "reiniciar" => t("¿Reinicio el ordenador?", &[]),
        "apagar" => t("¿Apago el ordenador?", &[]),
        _ => return power::act(action),
    };
    if sure || yes(&format!("{question} {}", t("Lo que no hayas guardado se puede perder.", &[])), false)? { power::act(action) } else { Ok(()) }
}

// Installing and updating.

/// Year, month and number, and the number of the trial one. A normal version goes after its trials.
fn parse(tag: &str) -> Option<(u32, u32, u32, u32)> {
    let (main, trial) = tag.split_once("-nightly.").map_or((tag, None), |(main, n)| (main, Some(n)));
    let mut parts = main.split('.').map(|p| p.parse().ok());
    let version = (parts.next()??, parts.next()??, parts.next()??, trial.map_or(Some(u32::MAX), |n| n.parse().ok())?);
    parts.next().is_none().then_some(version)
}
fn newest(releases: &Value, trials: bool) -> Option<String> {
    let tags = releases.as_array()?.iter().filter_map(|r| r["tag_name"].as_str()).filter_map(|tag| Some((parse(tag)?, tag)));
    tags.filter(|(v, _)| trials || v.3 == u32::MAX).max().map(|(_, tag)| tag.into())
}

/// Windows 10 and almost every Linux come with curl, so there is no need to carry an HTTPS library.
fn curl(args: &[&str]) -> Res<Command> {
    let mut c = Command::new(process::which("curl").ok_or_else(|| t("Falta el programa curl.", &[]))?);
    c.args(["--fail", "--location", "--proto", "=https,http", "--user-agent", "jarvis-cli"]).args(args);
    Ok(c)
}

fn docker(sure: bool) -> Res<()> {
    if process::which("docker").is_some() {
        return Ok(());
    }
    println!("{}", t("JARVIS necesita Docker y no está instalado.", &[]));
    if cfg!(windows) && process::which("winget").is_some() && (sure || yes(&t("¿Instalar Docker Desktop con winget?", &[]), true)?) {
        let done = Command::new("winget").args(["install", "--exact", "--id", "Docker.DockerDesktop"]).status();
        if done.is_ok_and(|s| s.success()) {
            println!("{}", t("Abre Docker Desktop una vez para aceptar sus condiciones. Puede pedirte reiniciar.", &[]));
            return Ok(());
        }
    }
    println!("{}", t("Instálalo desde {0}. JARVIS no arranca sin él.", &[if cfg!(windows) { "https://www.docker.com/products/docker-desktop/" } else { "https://docs.docker.com/engine/install/" }]));
    Ok(())
}

fn get(first: bool, mut trials: bool, sure: bool) -> Res<()> {
    let current = installed();
    let image = app_image().filter(|f| !cfg!(windows) && f.exists());
    if !first && current.is_none() && image.is_none() {
        return Err(t("JARVIS no está instalado. Usa «jarvis-cli install».", &[]));
    }
    if first {
        docker(sure)?;
    }
    let version = current.as_ref().map(|(_, v)| v.clone()).or_else(|| image_version(image.as_ref()?));
    // Whoever uses a trial version wants to know about the next one.
    trials |= version.as_deref().and_then(parse).is_some_and(|v| v.3 != u32::MAX);
    let releases = env::var("RELEASES_URL").unwrap_or_else(|_| RELEASES.into());
    let list = curl(&["--silent", "--show-error", "--max-time", "30", &releases])?.output().map_err(|e| e.to_string())?;
    if !list.status.success() {
        return Err(t("No he podido leer las versiones de GitHub: {0}", &[String::from_utf8_lossy(&list.stderr).trim()]));
    }
    let releases: Value = serde_json::from_slice(&list.stdout).map_err(|e| t("No he podido leer las versiones de GitHub: {0}", &[&e.to_string()]))?;
    let Some(tag) = newest(&releases, trials) else {
        return Err(t("Todavía no hay ninguna versión publicada.", &[]));
    };
    if let Some(version) = &version {
        if parse(version) >= parse(&tag) {
            println!("{}", t("Ya tienes la última versión, {0}.", &[version]));
            // The menu may have failed the last time.
            return image.filter(|_| current.is_none()).map_or(Ok(()), |i| menu_entry(&i));
        }
        println!("{}", t("Tienes la versión {0}. Al actualizar se cierra JARVIS si está abierto.", &[version]));
    }
    if !sure && !yes(&t("¿Descargar e instalar JARVIS {0}?", &[&tag]), true)? {
        return Ok(());
    }

    let arch = if cfg!(target_arch = "aarch64") { "arm64" } else { "x64" };
    let deb = !cfg!(windows) && process::which("apt-get").is_some() && image.is_none();
    let name = if cfg!(windows) { format!("JARVIS-{tag}-windows-{arch}.exe") } else { format!("JARVIS-{tag}-linux-{arch}.{}", if deb { "deb" } else { "AppImage" }) };
    // Inside the user's own folder: in a shared one somebody else could swap the file.
    let folder = data()?.join("instalador");
    let _ = fs::remove_dir_all(&folder);
    fs::create_dir_all(&folder).map_err(|e| e.to_string())?;
    let file = folder.join(&name);
    let from = format!("{}/{tag}/{name}", env::var("DOWNLOADS_URL").unwrap_or_else(|_| DOWNLOADS.into()));
    let ok = curl(&["--progress-bar", "--output"])?.arg(&file).arg(&from).status().map_err(|e| e.to_string())?;
    if !ok.success() {
        return Err(t("No he podido descargar {0}.", &[&from]));
    }

    if cfg!(windows) {
        // It replaces this very program when it is the one of the application, so nobody waits for it here.
        Command::new(&file).args(if first { &["/P"][..] } else { &["/P", "/UPDATE"] }).spawn().map_err(|e| e.to_string())?;
        println!("{}", t("El instalador sigue en su propia ventana.", &[]));
    } else {
        if deb {
            let done = Command::new("sudo").args(["apt-get", "install", "--yes", "--allow-downgrades"]).arg(&file).status();
            if !done.is_ok_and(|s| s.success()) {
                return Err(t("La instalación ha fallado. El archivo está en {0}.", &[&file.display().to_string()]));
            }
        } else {
            let to = app_image().ok_or("HOME")?;
            fs::create_dir_all(to.parent().unwrap()).map_err(|e| e.to_string())?;
            #[cfg(unix)]
            fs::set_permissions(&file, std::os::unix::fs::PermissionsExt::from_mode(0o755)).map_err(|e| e.to_string())?;
            // The one that is open would go on being the old one.
            if close_app()? {
                println!("{}", t("JARVIS se ha cerrado.", &[]));
            }
            // Not a rename: the two folders may be on different disks.
            let part = to.with_extension("part");
            fs::copy(&file, &part).and_then(|_| fs::rename(&part, &to)).map_err(|e| format!("{}: {e}", to.display()))?;
            let (note, size) = image_note(&to)?;
            fs::write(&note, format!("{tag}{size}")).map_err(|e| format!("{}: {e}", note.display()))?;
            menu_entry(&to)?;
            println!("{}", to.display());
        }
        let _ = fs::remove_dir_all(&folder);
        println!("{}", t("JARVIS {0} está instalado.", &[&tag]));
    }
    if first {
        println!("{}", t("Cuando termine, usa «jarvis-cli setup» o abre JARVIS.", &[]));
    }
    Ok(())
}

// The container.

struct Core { token: String }
impl Core {
    /// Starts the containers if they are not running. The first time that takes minutes.
    fn connect() -> Res<Core> {
        let given = env::var("JARVIS_CORE_TOKEN").ok();
        let token = given.clone().map_or_else(|| infra::token(&data()?), Ok)?;
        if given.is_none() && !infra::running() {
            let (folder, version) = installed().ok_or_else(|| t("JARVIS no está en marcha. Ábrelo y vuelve a intentarlo.", &[]))?;
            infra::start(&folder, &data()?, &token, &version, |line| println!("{}", native(&line)))?;
        }
        let core = Core { token };
        let settings = core.call("settings:get", json!([]))?;
        if let Some(language) = settings["ui"]["language"].as_str().filter(|l| *l != "auto") {
            set_language(language);
        }
        Ok(core)
    }
    fn call(&self, channel: &str, args: Value) -> Res<Value> {
        self.call_within(channel, args, Duration::from_secs(60))
    }
    fn call_within(&self, channel: &str, args: Value, wait: Duration) -> Res<Value> {
        let (status, body) = infra::post(&self.token, "/call", &json!({ "id": 1, "channel": channel, "args": args }).to_string(), &language_tag(&system_language()), wait)
            .map_err(|e| t("Sin conexión con la infraestructura: {0}", &[&e.to_string()]))?;
        match status {
            200 => {}
            401 => return Err(t("La infraestructura en marcha es de otro usuario de este ordenador.", &[])),
            // A container from before this program existed.
            404 => return Err(t("La infraestructura en marcha es de una versión anterior. Abre JARVIS una vez para renovarla.", &[])),
            _ => return Err(t("La infraestructura ha respondido: {0}", &[&status.to_string()])),
        }
        let mut answer: Value = serde_json::from_str(&body).map_err(|e| e.to_string())?;
        if answer["ok"] == true { Ok(answer["value"].take()) } else { Err(answer["error"].as_str().unwrap_or("?").into()) }
    }
}

/// The same questions as the first screen of the application.
fn setup() -> Res<()> {
    let core = Core::connect()?;
    let settings = core.call("settings:get", json!([]))?;
    let language = loop {
        let given = ask(&t("Idioma: auto, es, en, eu, gl o ca", &[]), settings["ui"]["language"].as_str().unwrap_or("auto"))?;
        if ["auto", "es", "en", "eu", "gl", "ca"].contains(&given.as_str()) {
            break given;
        }
    };
    let spoken = set_language(&if language == "auto" { system_language() } else { language.clone() });
    let name = ask(&t("Cómo quieres que te llame", &[]), settings["userName"].as_str().unwrap_or(""))?;
    let mic = yes(&t("Usar el micrófono", &[]), settings["voice"]["micEnabled"] == true)?;
    println!("{}", t("Se pregunta a GitHub, que ve la dirección IP de tu conexión. No se descarga nada solo.", &[]));
    let check = yes(&t("Buscar una versión nueva una vez al día", &[]), true)?;
    core.call("settings:patch", json!([{
        "userName": name, "ui": { "language": language }, "voice": { "micEnabled": mic, "language": spoken }, "search": { "language": spoken }, "updates": { "check": check },
    }]))?;
    core.call("setup:done", json!([]))?;

    // Ollama takes a moment after its container starts. Ten seconds in all: one that hangs takes several to say so.
    let start = Instant::now();
    let left = || Duration::from_secs(10).saturating_sub(start.elapsed());
    let mut ai = json!({ "provider": settings["ai"]["provider"] });
    while !left().is_zero() {
        match core.call_within("ai:status", json!([]), left()) {
            Ok(now) => ai = now,
            Err(_) => break,
        }
        if ai["provider"] != "ollama" || ai["online"] == true {
            break;
        }
        sleep(left().min(Duration::from_secs(1)));
    }
    let model = ai["model"].as_str().unwrap_or("");
    if ai["provider"] == "ollama" && ai["online"] == true && ai["modelReady"] != true && yes(&t("Descargar ahora el modelo de IA ({0}, 1,9 GB)", &[model]), true)? {
        let own = settings["ai"]["baseUrl"]["ollama"].as_str().unwrap_or("").is_empty();
        match process::which("docker").filter(|_| own) {
            Some(docker) => {
                let mut c = Command::new(docker);
                c.args(["exec", if stdout().is_terminal() && stdin().is_terminal() { "-it" } else { "-i" }, "jarvis-ollama-1", "ollama", "pull", model]);
                if !c.status().is_ok_and(|s| s.success()) {
                    return Err(t("El modelo no se ha descargado. Puedes repetirlo en el panel Inteligencia artificial.", &[]));
                }
            }
            // An Ollama of the user's own: it goes on by itself.
            None => {
                core.call("ai:pull", json!([model]))?;
                println!("{}", t("La descarga sigue en segundo plano.", &[]));
            }
        }
    }
    if ai["online"] != true {
        println!("{}", format!("{} {}", ai["detail"].as_str().unwrap_or(""), t("Cuando funcione, elige o descarga el modelo en el panel Inteligencia artificial.", &[])).trim());
    }
    println!("{}", t("Listo. Ya puedes abrir JARVIS.", &[]));
    Ok(())
}

/// Not the number, or nothing after "=", so the lines can be read by another program.
fn line(o: &Value) -> String {
    let text = |k: &str| o[k].as_str().unwrap_or("");
    format!("{} = {}", text("path"), text("value").replace('\n', "\\n"))
}
fn options(args: &[String]) -> Res<()> {
    let args: Vec<&str> = args.iter().map(String::as_str).collect();
    let (path, value) = match args[..] {
        ["set", path, _, ..] => (path, Some(args[2..].join(" "))),
        ["reset", path] => (path, None),
        ["set" | "reset", ..] => return Err(t("Faltan datos. Usa «jarvis-cli help».", &[])),
        _ => {
            let all = Core::connect()?.call("options:list", json!([]))?;
            let wanted = args.join(" ").to_lowercase();
            let text = |o: &Value, k: &str| tr(o[k].as_str().unwrap_or(""));
            let list = all.as_array().ok_or("?")?;
            let exact = list.iter().find(|o| o["path"].as_str().is_some_and(|p| p.eq_ignore_ascii_case(&wanted)));
            if let Some(o) = exact {
                println!("{}\n{}: {}", line(o), text(o, "group"), text(o, "label"));
                if let Some([min, max]) = o["range"].as_array().map(Vec::as_slice) {
                    println!("  {}", t("De {0} a {1}", &[&min.to_string(), &max.to_string()]));
                }
                for c in o["choices"].as_array().into_iter().flatten() {
                    println!("  {:<14} {}", c[0].as_str().unwrap_or(""), tr(c[1].as_str().unwrap_or("")));
                }
                return Ok(());
            }
            let found: Vec<&Value> = list.iter().filter(|o| ["path", "group", "label"].iter().any(|k| text(o, k).to_lowercase().contains(&wanted))).collect();
            if found.is_empty() {
                return Err(t("No hay ninguna opción con «{0}».", &[&wanted]));
            }
            let mut group = String::new();
            for o in found {
                if group != text(o, "group") {
                    group = text(o, "group");
                    println!("\n{group}");
                }
                println!("  {:<42} {}", line(o), text(o, "label"));
            }
            return Ok(());
        }
    };
    let core = Core::connect()?;
    // An agent working for JARVIS can run programs too: it must not be able to give itself permission.
    if path.to_lowercase().starts_with("supervision.") {
        if !stdin().is_terminal() {
            return Err(t("La supervisión solo se cambia en un terminal, con una persona delante.", &[]));
        }
        if !yes(&t("Esto cambia cuándo te pide permiso JARVIS. ¿Seguro?", &[]), false)? {
            return Ok(());
        }
    }
    println!("{}", line(&core.call("options:set", json!([path, value]))?));
    Ok(())
}

fn help() {
    println!("jarvis-cli {VERSION}\n");
    let (text, setting, value) = (t("texto", &[]), t("ajuste", &[]), t("valor", &[]));
    for (order, text) in [
        ("install [--pre] [--yes]".into(), t("Descarga e instala JARVIS", &[])),
        ("setup".into(), t("Pregunta el idioma, tu nombre, el micrófono y el modelo de IA", &[])),
        ("update [--pre] [--yes]".into(), t("Instala la última versión, si es más nueva", &[])),
        (format!("options [{text}]"), t("Enseña los ajustes, todos o los que contienen el texto", &[])),
        (format!("options set <{setting}> <{value}>"), t("Cambia un ajuste", &[])),
        (format!("options reset <{setting}>"), t("Devuelve un ajuste a su valor de fábrica", &[])),
        ("status".into(), t("Dice si JARVIS y su servidor están en marcha", &[])),
        ("start [server|app]".into(), t("Arranca el servidor y abre JARVIS, o solo uno de los dos", &[])),
        ("stop [server|app]".into(), t("Cierra JARVIS y para el servidor, o solo uno de los dos", &[])),
        ("restart [server|app]".into(), t("Para y vuelve a arrancar", &[])),
        (format!("power <{}>", POWER.map(|(name, _)| name).join("|")), format!("\n  {:<30} {}", "", t("Bloquea, suspende, hiberna, cierra la sesión, reinicia o apaga el ordenador", &[]))),
    ] {
        println!("  {order:<30} {text}");
    }
    println!("\n  --pre  {}\n  --yes  {}", t("También las versiones de prueba", &[]), t("Sin preguntar", &[]));
}

fn run(args: &[String]) -> Res<()> {
    let flags = |allowed: &[&str]| match args[1..].iter().find(|a| !allowed.contains(&a.as_str())) {
        Some(other) => Err(t("No conozco «{0}». Usa «jarvis-cli help».", &[other])),
        None => Ok(()),
    };
    let has = |flag: &str| args.iter().any(|a| a == flag);
    match args.first().map(String::as_str) {
        Some(order @ ("install" | "update")) => {
            flags(&["--pre", "--yes"])?;
            get(order == "install", has("--pre"), has("--yes"))
        }
        Some("setup") => flags(&[]).and_then(|_| setup()),
        Some("options") => options(&args[1..]),
        Some("status") => flags(&[]).and_then(|_| status()),
        Some(order @ ("start" | "stop" | "restart")) => {
            flags(&["server", "app"])?;
            // With both, neither is left out.
            if args.len() > 2 && args[1..].iter().all(|a| *a == args[1]) || args.len() > 3 {
                return Err(t("Faltan datos. Usa «jarvis-cli help».", &[]));
            }
            control(order, args.get(1).filter(|_| args.len() == 2).map(String::as_str))
        }
        Some("power") => {
            let words: Vec<&str> = args[1..].iter().map(String::as_str).filter(|a| *a != "--yes").collect();
            match words[..] {
                [order] => power(order, has("--yes")),
                _ => Err(t("Faltan datos. Usa «jarvis-cli help».", &[])),
            }
        }
        Some("--version" | "-V") => {
            println!("{VERSION}");
            Ok(())
        }
        None | Some("help" | "--help" | "-h") => {
            help();
            Ok(())
        }
        Some(other) => Err(t("No conozco «{0}». Usa «jarvis-cli help».", &[other])),
    }
}

fn main() -> ExitCode {
    set_language(&system_language());
    match run(&env::args().skip(1).collect::<Vec<_>>()) {
        Ok(()) => ExitCode::SUCCESS,
        Err(e) => {
            eprintln!("{}", native(&e));
            ExitCode::FAILURE
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn elige_la_version_mas_nueva() {
        let list = json!([{ "tag_name": "2026.12.9" }, { "tag_name": "2026.12.10" }, { "tag_name": "otra" }, { "tag_name": "2027.1.1-nightly.9" }, { "tag_name": "2027.1.1-nightly.10" }]);
        assert_eq!(newest(&list, false).unwrap(), "2026.12.10");
        assert_eq!(newest(&list, true).unwrap(), "2027.1.1-nightly.10");
        assert!(parse("2027.1.1") > parse("2027.1.1-nightly.10") && parse("2027.1.1.1").is_none() && parse("../2027.1.1").is_none());
    }
    #[test]
    fn habla_el_idioma_del_ordenador() {
        assert_eq!(set_language("en_GB.UTF-8"), "en");
        assert_eq!(["en_GB.UTF-8", "ca_ES@valencia", "en-US", "en\r\nx: y", "C.UTF-8", "POSIX", ""].map(language_tag), ["en-GB", "ca-ES", "en-US", "enxy", "es-ES", "es-ES", "es-ES"]);
        assert_eq!(t("De {0} a {1}", &["1", "2"]), "From 1 to 2");
        assert_eq!(native("Arrancando Docker..."), "Starting Docker...");
        assert_ne!(native("Docker ha fallado: x"), "Docker ha fallado: x");
        assert_eq!(native("#5 [2/4] RUN x"), "#5 [2/4] RUN x");
        assert_eq!((set_language("fr"), t("De {0} a {1}", &["1", "2"])), ("es", "De 1 a 2".into()));
    }
}
