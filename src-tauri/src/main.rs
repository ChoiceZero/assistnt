#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
//! The part of JARVIS that owns the computer: files, programs, windows, agents, the phone and the keys.

mod agents;
mod apps;
mod desktop;
mod infra;
mod phone;
mod power;
mod process;
mod screen;
mod secrets;
mod system;
mod text;
mod window;

use base64::{Engine, prelude::BASE64_STANDARD};
use desktop::{Desktop, Res};
use serde::{Deserialize, Serialize};
use std::{
    collections::{BTreeMap, HashMap},
    ffi::OsStr,
    fs,
    path::PathBuf,
    sync::{Arc, Mutex, mpsc::{Receiver, channel}},
    time::Duration,
};
use tauri::{Manager, State, ipc::Channel};
use tauri_plugin_autostart::ManagerExt;
use tauri_plugin_dialog::DialogExt;

#[derive(Clone, Default, Serialize, Deserialize)]
struct Program { name: String, path: PathBuf }
/// Kept here, out of reach of the core and of any model.
#[derive(Clone, Default, Serialize, Deserialize)]
#[serde(default)]
struct Config { workspace: Option<PathBuf>, allow_edits: bool, programs: Vec<Program>, secrets: Vec<String> }

struct Host {
    dir: PathBuf,
    config: Mutex<Config>,
    desktop: Desktop,
    stop: process::Stop,
    /// The agent acting as the brain, apart from the ones doing a task.
    chat: process::Stop,
    /// The order to turn the computer off that is about to be carried out.
    countdown: Arc<Mutex<Countdown>>,
    token: String,
    /// JARVIS_CORE_TOKEN is set: whoever set it runs the core, so Docker is left alone.
    external: bool,
    /// The names of the programs, as last seen.
    installed: Mutex<Vec<String>>,
    /// The windows there were before the last thing opened.
    before: Mutex<window::Before>,
    /// The one shown inside JARVIS and its place, measured from the corner of our window.
    docked: Mutex<Option<(String, window::Place)>>,
}

/// How long the answer has to be heard, and the user to change their mind.
const WAIT: Duration = Duration::from_secs(15);
#[derive(Default)]
struct Countdown { turn: u64, on: bool, outcome: Option<Receiver<Option<String>>> }
impl Countdown {
    /// The last order replaces the previous one. Each has its own outcome: why it failed, if it did, or nothing at all if it was not carried out.
    fn start(this: &Arc<Mutex<Self>>, wait: Duration, go: impl FnOnce() -> Option<String> + Send + 'static) {
        let mut now = this.lock().unwrap();
        now.turn += 1;
        now.on = true;
        let (tell, outcome) = channel();
        now.outcome = Some(outcome);
        let (turn, this) = (now.turn, this.clone());
        std::thread::spawn(move || {
            std::thread::sleep(wait);
            let mut now = this.lock().unwrap();
            if now.on && now.turn == turn {
                now.on = false;
                drop(now);
                let _ = tell.send(go());
            }
        });
    }
    /// Whether there was something to cancel.
    fn cancel(&mut self) -> bool {
        std::mem::take(&mut self.on)
    }
}

impl Host {
    fn config(&self) -> Config {
        self.config.lock().unwrap().clone()
    }
    fn change(&self, edit: impl FnOnce(&mut Config)) -> Res<()> {
        let mut config = self.config.lock().unwrap();
        let mut next = config.clone();
        edit(&mut next);
        process::write_private(&self.dir.join("host.json"), &serde_json::to_string_pretty(&next).unwrap())?;
        *config = next;
        Ok(())
    }
    fn workspace(&self) -> PathBuf {
        self.config().workspace.unwrap_or_else(|| self.desktop.folders["inicio"].join("JARVIS"))
    }

    fn open_app(&self, name: &str) -> Res {
        let wanted = text::fold(name);
        if let Some(p) = self.config().programs.iter().find(|p| text::fold(&p.name) == wanted) {
            if !p.path.exists() {
                return Err(format!("No encuentro el programa de «{name}» en este ordenador."));
            }
            desktop::launch(p.path.as_os_str())?;
            return Ok(format!("He abierto {}.", p.name));
        }
        let target = desktop::program(&wanted).ok_or_else(|| if wanted == "correo" {
            "No hay ningún programa de correo predeterminado. Prueba «abre gmail» o «abre outlook», o añade el tuyo en Configuración.".into()
        } else if cfg!(not(windows)) && desktop::NAMES.contains(&wanted.as_str()) {
            format!("No encuentro ningún programa de «{name}» en este ordenador. Puedes añadir el tuyo en Configuración.")
        } else { unknown(name) })?;
        desktop::launch(OsStr::new(&target))?;
        Ok(format!("He abierto {wanted}."))
    }

    fn save_image(&self, data: &str) -> Res {
        let bytes = BASE64_STANDARD.decode(data).map_err(|_| "La imagen no es válida.")?;
        let ext = match bytes.as_slice() {
            [0x89, b'P', b'N', b'G', ..] => "png",
            [0xff, 0xd8, ..] => "jpg",
            [b'R', b'I', b'F', b'F', _, _, _, _, b'W', b'E', b'B', b'P', ..] => "webp",
            _ => return Err("El proveedor no ha devuelto una imagen.".into()),
        };
        let folder = self.desktop.folders["imagenes"].join("JARVIS");
        let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap_or_default().as_millis();
        let file = folder.join(format!("imagen-{now}.{ext}"));
        fs::create_dir_all(&folder).and_then(|_| fs::write(&file, bytes)).map_err(|e| format!("No he podido guardar la imagen: {e}"))?;
        Ok(file.display().to_string())
    }

    fn power(&self, action: &str) -> Res {
        let said = match action {
            "cancelar" => return Ok(if self.countdown.lock().unwrap().cancel() { "Cancelado. El ordenador sigue como estaba." } else { "No había nada que cancelar." }.into()),
            "bloquear" => return power::act(action).map(|_| "He bloqueado el ordenador.".into()),
            "suspender" => "Suspenderé el ordenador en 15 segundos. Di «para» si cambias de idea.",
            "hibernar" => "Hibernaré el ordenador en 15 segundos. Di «para» si cambias de idea.",
            "cerrar sesion" => "Cerraré tu sesión en 15 segundos. Di «para» si cambias de idea.",
            "reiniciar" => "Reiniciaré el ordenador en 15 segundos. Di «para» si cambias de idea.",
            "apagar" => "Apagaré el ordenador en 15 segundos. Di «para» si cambias de idea.",
            _ => return Err("No conozco esa acción del ordenador.".into()),
        };
        power::check(action)?;
        let action = action.to_string();
        Countdown::start(&self.countdown, WAIT, move || power::act(&action).err());
        Ok(said.into())
    }

    /// Everything the core may ask for. Names and arguments are the ones of HostFunction in shared/types.ts.
    fn act(&self, function: &str, args: &HashMap<String, String>) -> Res {
        let maybe = |k: &str| args.get(k).map(String::as_str).filter(|v| !v.is_empty());
        let need = |k: &str| maybe(k).ok_or_else(|| format!("Falta «{k}»."));
        let json = |v: serde_json::Value| Ok(v.to_string());
        let (d, dir) = (&self.desktop, self.workspace());
        if function.starts_with("open_") {
            *self.before.lock().unwrap() = window::before();
        }
        match function {
            // Only the authorised ones. For the rest, which the user has just chosen or allowed, there is the next one.
            "open_app" => self.open_app(need("name")?),
            "open_program" => need("name").and_then(|name| apps::open(name).unwrap_or_else(|| Err(unknown(name)))),
            "apps_list" => Ok(apps::json(self.programs())),
            "apps_manage" => {
                let action = need("action")?;
                let said = apps::manage(action, maybe("name"), maybe("source"), &self.stop);
                if matches!(action, "instalar" | "quitar") {
                    self.programs();
                }
                said
            }
            "open_folder" => d.open_folder(need("name")?),
            "open_file" => d.open_file(need("name")?),
            "search_files" => d.search(need("query")?).and_then(|(found, partial)| json(serde_json::json!({ "found": found, "partial": partial }))),
            "create_folder" => d.create_folder(need("name")?, maybe("parent")),
            "locate" => d.locate(need("path")?, false).map(|p| p.display().to_string()),
            "trash" => d.to_trash(need("path")?),
            "window" => window::act(need("action")?, maybe("title")),
            "window_find" => window::find(maybe("title")).and_then(|(id, title)| json(serde_json::json!({ "id": id, "title": title }))),
            "window_list" => window::list().and_then(|w| json(serde_json::to_value(w).unwrap())),
            "power" => self.power(need("action")?),
            // Pins the window a question refers to, like window_find, which only exists on Windows.
            "pc_find" => screen::find(maybe("title")).and_then(|(id, title)| json(serde_json::json!({ "id": id, "title": title }))),
            "pc_look" => screen::look(maybe("window")).and_then(|s| json(serde_json::to_value(s).unwrap())),
            "pc_act" => screen::act(need("action")?, maybe("target").unwrap_or(""), maybe("window")),
            "system_info" => system::info(&d.folders["inicio"]).and_then(|i| json(serde_json::to_value(i).unwrap())),
            "save_image" => self.save_image(need("data")?),
            "agent_run" => agents::task(need("agent")?, need("task")?, self.config().allow_edits, &dir, &self.stop),
            // As the brain it answers without asking first, so it never gets permission to change files.
            "agent_chat" => {
                self.chat.all(); // a new message replaces the previous one
                agents::task(need("agent")?, need("task")?, false, &dir, &self.chat)
            }
            "agent_info" => agents::info(need("agent")?, need("what")?, &dir, &self.stop),
            "agent_extend" => agents::extend(need("agent")?, need("kind")?, need("action")?, maybe("name"), &dir, &self.stop),
            "agent_send" => agents::send(need("agent")?, need("channel")?, maybe("target"), need("message")?, &dir, &self.stop),
            // The panel asks every few seconds: stopping an agent must not show as a failure there.
            "t3_list" | "t3_show" => agents::t3(function, maybe("thread"), "", &dir, &process::Stop::default()),
            "t3_send" | "t3_start" => agents::t3(function, maybe("thread"), need("message")?, &dir, &self.stop),
            "phone_look" => phone::look(&self.stop).and_then(|s| json(serde_json::to_value(s).unwrap())),
            "phone_act" => phone::act(need("action")?, maybe("target").unwrap_or(""), &self.stop),
            _ => Err(format!("La función «{function}» no existe.")),
        }
    }

    fn sync(&self) -> Res<()> {
        // One at a time, or an older list could arrive last and bring back a deleted key.
        static LAST: Mutex<BTreeMap<String, secrets::Secret>> = Mutex::new(BTreeMap::new());
        let mut last = LAST.lock().unwrap();
        let config = self.config();
        // While the keyring does not answer, a key it gave before goes on working.
        let secrets: BTreeMap<_, _> = config.secrets.iter().filter_map(|id| Some((id.clone(), secrets::get(id).unwrap_or_else(|_| last.get(id).cloned())?))).collect();
        last.clone_from(&secrets);
        infra::tell(&self.token, &serde_json::json!({
            "apps": config.programs.iter().map(|p| &p.name).collect::<Vec<_>>(),
            "installed": *self.installed.lock().unwrap(),
            "agents": agents::list().iter().filter(|a| a.installed).map(|a| a.id).collect::<Vec<_>>(),
            "phone": process::which("adb").is_some(),
            "secrets": secrets,
        }).to_string())
    }
    /// Looks for the programs, and tells the core the names it understands without any AI. Windows may take seconds, so `sync` does not wait for it.
    fn programs(&self) -> Vec<String> {
        // One at a time, or an older list could arrive last.
        static ONE: Mutex<()> = Mutex::new(());
        let _one = ONE.lock().unwrap();
        let names: Vec<_> = apps::list().into_iter().map(|a| a.name).collect();
        *self.installed.lock().unwrap() = names.clone();
        let _ = self.sync();
        names
    }
}

fn unknown(name: &str) -> String {
    format!("No encuentro ningún programa que se llame «{name}» en este ordenador. Puedes añadirlo en Configuración.")
}

/// Runs blocking work away from the interface's thread.
async fn work<T: Send + 'static>(app: tauri::AppHandle, f: impl FnOnce(&Host) -> Res<T> + Send + 'static) -> Res<T> {
    tauri::async_runtime::spawn_blocking(move || f(&app.state::<Host>())).await.map_err(|e| e.to_string())?
}

#[tauri::command]
async fn host_state(app: tauri::AppHandle) -> Res<serde_json::Value> {
    let autostart = app.autolaunch().is_enabled().unwrap_or(false);
    work(app, move |h| {
        let c = h.config();
        Ok(serde_json::json!({
            "config": { "workspace": c.workspace, "allowEdits": c.allow_edits, "autostart": autostart, "apps": c.programs.iter().map(|p| &p.name).collect::<Vec<_>>() },
            "agents": agents::list(),
            "phone": process::which("adb").is_some(),
            "secrets": c.secrets,
        }))
    }).await
}
#[tauri::command]
async fn act(app: tauri::AppHandle, function: String, args: HashMap<String, String>) -> Res {
    work(app, move |h| h.act(&function, &args)).await
}
#[tauri::command]
fn cancel_agents(host: State<Host>) {
    host.stop.all();
    host.chat.all();
    host.countdown.lock().unwrap().cancel();
}
/// Not async: it must take effect before the next request to that agent begins.
#[tauri::command]
fn cancel_chat(host: State<Host>) {
    host.chat.all();
}
/// Waits for the last order to finish, however long the computer takes to answer.
#[tauri::command]
async fn power_failure(app: tauri::AppHandle) -> Res<Option<String>> {
    work(app, |h| {
        let outcome = h.countdown.lock().unwrap().outcome.take();
        Ok(outcome.and_then(|o| o.recv().ok().flatten()))
    }).await
}
#[tauri::command]
fn allow_edits(host: State<Host>, on: bool) -> Res<()> {
    host.change(|c| c.allow_edits = on)
}
#[tauri::command]
fn autostart(app: tauri::AppHandle, on: bool) -> Res<()> {
    let a = app.autolaunch();
    if on { a.enable() } else { a.disable() }.map_err(|e| format!("No he podido cambiar el inicio automático: {e}"))
}
/// Folders and programs are chosen in the system's own dialog, so nothing else can authorise them.
#[tauri::command]
async fn pick_workspace(app: tauri::AppHandle) -> Res<()> {
    let dialog = app.dialog().file().set_title("Carpeta de trabajo de los agentes");
    work(app, move |h| match dialog.blocking_pick_folder().and_then(|f| f.into_path().ok()) {
        Some(path) => h.change(|c| c.workspace = Some(path)),
        None => Ok(()),
    }).await
}
#[tauri::command]
async fn add_app(app: tauri::AppHandle, name: String) -> Res<()> {
    let name = name.trim().to_string();
    if name.is_empty() || name.chars().count() > 60 {
        return Err("Escribe primero el nombre con el que la llamarás.".into());
    }
    let mut dialog = app.dialog().file().set_title(format!("Programa para «{name}»"));
    if cfg!(windows) {
        dialog = dialog.add_filter("Programas", &["exe", "lnk"]);
    }
    work(app, move |h| match dialog.blocking_pick_file().and_then(|f| f.into_path().ok()) {
        Some(path) => h.change(|c| {
            c.programs.retain(|p| text::fold(&p.name) != text::fold(&name));
            c.programs.push(Program { name, path });
        }),
        None => Ok(()),
    }).await
}
#[tauri::command]
fn remove_app(host: State<Host>, name: String) -> Res<()> {
    host.change(|c| c.programs.retain(|p| p.name != name))
}
#[tauri::command]
async fn set_secret(app: tauri::AppHandle, provider: String, host: String, value: String) -> Res<()> {
    if provider.is_empty() || !provider.chars().all(|c| c.is_ascii_lowercase()) || host.len() > 300 || value.len() > 1000 {
        return Err("Dato no válido.".into());
    }
    work(app, move |h| {
        // Saving and erasing the same key at once could leave it on the list and not in the keyring.
        static ONE: Mutex<()> = Mutex::new(());
        let _guard = ONE.lock();
        let known = h.config().secrets.contains(&provider);
        secrets::set(&provider, (!value.trim().is_empty()).then(|| secrets::Secret { host, value: value.trim().into() }))?;
        let noted = h.change(|c| {
            c.secrets.retain(|s| *s != provider);
            if !value.trim().is_empty() {
                c.secrets.push(provider.clone());
            }
        });
        if noted.is_err() && !known {
            let _ = secrets::set(&provider, None); // nobody would find it to erase it
        }
        noted?;
        h.sync()
    }).await
}
/// The only addresses the interface can open: nothing it shows, or a model writes, can choose another one.
const LINKS: &[&str] = &[
    "https://github.com/ChoiceZero", "https://github.com/markel2547",
    "https://github.com/sponsors/ChoiceZero", "https://buymeacoffee.com/choicezero",
    // Windows' own privacy settings.
    "ms-settings:privacy-microphone", "ms-settings:privacy-webcam",
];
/// Any page of the project itself is fine: reports carry their text in the address.
const PROJECT: &str = "https://github.com/ChoiceZero/assistnt";
/// Where T3 Code shows each of its threads.
const THREADS: &str = "https://app.t3.codes/threads";
/// Browsers read `%2e` as a dot too. After the `?` they are only text, as the dots of a report.
fn climbs(rest: &str) -> bool {
    rest.split(['?', '#']).next().unwrap_or("").to_lowercase().replace("%2e", ".").contains("..")
}
fn link_allowed(url: &str) -> bool {
    LINKS.contains(&url) || url == PROJECT || [PROJECT, THREADS].iter().any(|site| url.strip_prefix(site)
        .is_some_and(|rest| rest.starts_with('/') && !climbs(rest) && url.len() < 4000 && url.chars().all(|c| c.is_ascii_graphic() && !matches!(c, '"' | '\\' | '<' | '>'))))
}
#[tauri::command]
async fn open_link(app: tauri::AppHandle, url: String) -> Res<()> {
    if !link_allowed(&url) {
        return Err("Dato no válido.".into());
    }
    work(app, move |h| {
        *h.before.lock().unwrap() = window::before();
        (h.desktop.open)(OsStr::new(&url))
    }).await
}

/// The window of what has just been opened. Nothing if JARVIS is minimised: there is nowhere to show it.
#[tauri::command]
async fn opened_window(app: tauri::AppHandle, window: tauri::WebviewWindow) -> Res<Option<window::Window>> {
    if window.is_minimized().unwrap_or(false) {
        return Ok(None);
    }
    work(app, |h| {
        let before = h.before.lock().unwrap().clone();
        Ok(window::opened(&before))
    }).await
}
/// Shows a window of another program over a place of ours, or hides it behind. Not async: the order of the calls matters.
#[tauri::command]
fn dock_window(host: State<Host>, window: tauri::WebviewWindow, id: String, place: Option<window::Place>) -> Res<()> {
    *host.docked.lock().unwrap() = place.map(|p| (id.clone(), p));
    match place {
        Some(_) => dock(&window.as_ref().window()),
        None => put(&window.as_ref().window(), &id, None),
    }
}
fn put(w: &tauri::Window, id: &str, place: Option<window::Place>) -> Res<()> {
    #[cfg(windows)]
    {
        let corner = w.inner_position().map_err(|e| e.to_string())?;
        window::dock(id, w.hwnd().map_or(0, |h| h.0 as isize), place.map(|[x, y, width, height]| [corner.x + x, corner.y + y, width, height]))
    }
    // On Wayland no program knows where its own window is, only the desktop does.
    #[cfg(not(windows))]
    {
        let view = w.inner_size().map_err(|e| e.to_string())?;
        window::dock(id, [view.width, view.height], place)
    }
}
/// Again each time ours moves or comes to the front, which would cover it.
fn dock(w: &tauri::Window) -> Res<()> {
    let docked = w.state::<Host>().docked.lock().unwrap().clone();
    let (Some((id, place)), false) = (docked, w.is_minimized().unwrap_or(false)) else { return Ok(()) };
    put(w, &id, Some(place))
}
/// The place is chosen in the system's own dialog; the interface only suggests a name.
#[tauri::command]
async fn save_export(app: tauri::AppHandle, name: String, text: String) -> Res<bool> {
    let dialog = app.dialog().file().set_file_name(name).add_filter("JSON", &["json"]);
    work(app, move |_| match dialog.blocking_save_file().and_then(|f| f.into_path().ok()) {
        Some(path) => fs::write(&path, text).map(|_| true).map_err(|e| format!("No he podido guardar {}: {e}", path.display())),
        None => Ok(false),
    }).await
}
/// Everything this side keeps, except the key shared with the container: without it they could not talk.
#[tauri::command]
async fn clear_computer(app: tauri::AppHandle, window: tauri::WebviewWindow) -> Res<()> {
    if app.autolaunch().is_enabled().unwrap_or(false) {
        autostart(app.clone(), false)?;
    }
    work(app, |h| {
        for id in h.config().secrets {
            secrets::set(&id, None)?;
        }
        h.change(|c| *c = Config::default())?;
        h.sync()
    }).await?;
    ask_again(window)
}
/// WebView2 remembers a blocked microphone and has no screen to change it: the only way is to forget everything it keeps.
#[tauri::command]
fn ask_again(window: tauri::WebviewWindow) -> Res<()> {
    window.clear_all_browsing_data().map_err(|e| e.to_string())
}
#[tauri::command]
fn core_token(host: State<Host>) -> String {
    host.token.clone()
}
#[tauri::command]
async fn sync_core(app: tauri::AppHandle) -> Res<()> {
    work(app, |h| h.sync()).await
}
#[tauri::command]
async fn find_programs(app: tauri::AppHandle) -> Res<()> {
    work(app, |h| Ok(drop(h.programs()))).await
}
/// With `again`, it is the window trying to recover the connection: false if it was stopped on purpose.
#[tauri::command]
async fn start_infra(app: tauri::AppHandle, again: bool, lines: Channel<String>) -> Res<bool> {
    let folder = app.path().resource_dir().map_err(|e| e.to_string())?.join("infra");
    let version = app.package_info().version.to_string();
    work(app, move |h| {
        if h.external {
            return Ok(true);
        }
        if again && infra::stopped(&h.dir) {
            return Ok(false);
        }
        infra::start(dunce::simplified(&folder), &h.dir, &h.token, &version, |l| drop(lines.send(l)))?;
        Ok(true)
    }).await
}
/// The containers, and the agents, whose answer would have nowhere to go.
#[tauri::command]
async fn stop_infra(app: tauri::AppHandle) -> Res<()> {
    work(app, |h| {
        if h.external {
            return Err("El servidor en marcha no es de los contenedores de JARVIS, así que no puedo pararlo.".into());
        }
        h.stop.all();
        h.chat.all();
        infra::stop(&h.dir).map(drop)
    }).await
}
/// Closes JARVIS and the agents. The containers are apart.
#[tauri::command]
fn quit(app: tauri::AppHandle) {
    let host = app.state::<Host>();
    host.stop.all();
    host.chat.all();
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_millis(500)); // what the agents need to stop
        app.exit(0);
    });
}
/// How jarvis-cli asks the open application to close.
const QUIT: &str = "--quit";

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, args, _| {
            if args.iter().any(|a| a == QUIT) {
                quit(app.clone());
            } else if let Some(w) = app.get_webview_window("main") {
                let _ = w.unminimize();
                let _ = w.set_focus();
            }
        }))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_autostart::Builder::new().build())
        .setup(|app| {
            // Had it been open, the request would have gone to that one and this would not be running.
            if std::env::args().any(|a| a == QUIT) {
                std::process::exit(0);
            }
            let p = app.path();
            let dir = std::env::var_os("JARVIS_DATA").map_or_else(|| p.app_local_data_dir(), |d| Ok(d.into()))?;
            fs::create_dir_all(&dir)?;
            let home = p.home_dir()?;
            let or = |found: tauri::Result<PathBuf>, name: &str| found.unwrap_or_else(|_| home.join(name));
            let folders = BTreeMap::from([
                ("escritorio", or(p.desktop_dir(), "Desktop")), ("documentos", or(p.document_dir(), "Documents")), ("descargas", or(p.download_dir(), "Downloads")),
                ("imagenes", or(p.picture_dir(), "Pictures")), ("musica", or(p.audio_dir(), "Music")), ("videos", or(p.video_dir(), "Videos")), ("inicio", home.clone()),
            ]);
            let external = std::env::var("JARVIS_CORE_TOKEN").ok();
            let config = fs::read_to_string(dir.join("host.json")).ok().and_then(|s| serde_json::from_str(&s).ok()).unwrap_or_default();
            app.manage(Host {
                config: Mutex::new(config),
                desktop: Desktop { folders, open: desktop::shell_open, trash: desktop::shell_trash },
                stop: process::Stop::default(),
                chat: process::Stop::default(),
                countdown: Arc::default(),
                external: external.is_some(),
                installed: Mutex::default(),
                before: Mutex::default(),
                docked: Mutex::default(),
                token: external.map_or_else(|| infra::token(&dir), Ok)?,
                dir,
            });
            // Links never open inside the application.
            let window = tauri::WebviewWindowBuilder::from_config(app, &app.config().app.windows[0])?;
            let window = window.on_navigation(|url| matches!(url.host_str(), Some("tauri.localhost" | "localhost")) || url.scheme() == "tauri");
            // WebKitGTK comes with the microphone and the camera off, and asks nobody. JARVIS only uses them once the user has turned them on.
            #[cfg(target_os = "linux")]
            let window = window.on_permission_request(|_, kind| match kind {
                tauri::webview::PermissionKind::Microphone | tauri::webview::PermissionKind::Camera => tauri::webview::PermissionResponse::Allow,
                _ => tauri::webview::PermissionResponse::Deny,
            });
            let _window = window.build()?;
            #[cfg(target_os = "linux")]
            _window.with_webview(|view| {
                use webkit2gtk::{SettingsExt, WebViewExt};
                if let Some(settings) = view.inner().settings() {
                    settings.set_enable_media_stream(true);
                }
            })?;
            Ok(())
        })
        .on_window_event(|w, e| {
            match e {
                tauri::WindowEvent::Destroyed => {
                    w.state::<Host>().stop.all();
                    w.state::<Host>().chat.all();
                }
                tauri::WindowEvent::Focused(true) | tauri::WindowEvent::Moved(_) | tauri::WindowEvent::Resized(_) => drop(dock(w)),
                _ => {}
            }
        })
        .invoke_handler(tauri::generate_handler![
            host_state, act, cancel_agents, cancel_chat, power_failure, allow_edits, autostart, pick_workspace, add_app, remove_app, set_secret, core_token, sync_core, find_programs, start_infra, stop_infra, quit, open_link, opened_window, dock_window, save_export, clear_computer, ask_again
        ])
        .run(tauri::generate_context!())
        .expect("JARVIS no ha podido arrancar");
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn se_puede_cancelar_antes_de_apagar() {
        let (countdown, off) = (Arc::new(Mutex::new(Countdown::default())), Arc::new(Mutex::new(Vec::new())));
        let order = |name: &'static str| {
            let off = off.clone();
            Countdown::start(&countdown, Duration::from_millis(100), move || { off.lock().unwrap().push(name); Some(name.into()) });
            countdown.lock().unwrap().outcome.take().unwrap()
        };
        let cancelled = order("cancelada");
        assert!(countdown.lock().unwrap().cancel() && !countdown.lock().unwrap().cancel());
        let (replaced, last) = (order("sustituida"), order("última"));
        assert_eq!(last.recv().unwrap().as_deref(), Some("última"));
        assert!(cancelled.recv().is_err() && replaced.recv().is_err());
        assert_eq!(*off.lock().unwrap(), ["última"]);
        assert!(!countdown.lock().unwrap().cancel());
    }
    #[test]
    fn solo_abre_los_enlaces_del_proyecto() {
        for ok in [PROJECT, "https://github.com/ChoiceZero", "https://github.com/ChoiceZero/assistnt/issues/new?labels=bug&body=a%0Ab", "https://github.com/ChoiceZero/assistnt/issues/new?body=1.+...", "https://app.t3.codes/threads/a1/mcp:b2"] {
            assert!(link_allowed(ok), "{ok}");
        }
        for no in ["https://github.com/ChoiceZero/assistnt.evil.com", "https://app.t3.codes/otra", "https://app.t3.codes/threads/../x", "https://github.com/otro", "file:///C:/Windows", "calc.exe", "https://github.com/ChoiceZero/assistnt/../otro", "https://github.com/ChoiceZero/assistnt/%2E%2e/otro", "https://github.com/ChoiceZero/assistnt/a b", "https://github.com/ChoiceZero/assistnt/\"x"] {
            assert!(!link_allowed(no), "{no}");
        }
    }
}
