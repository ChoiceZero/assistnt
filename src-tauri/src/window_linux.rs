//! window.rs on Linux. On X11 any program may ask the window manager. On Wayland each desktop decides, and only KDE
//! Plasma has a way in for the others: its scripts.
use super::{Before, Place, Window};
use crate::{desktop::Res, text::fold};
use serde::Deserialize;
use std::{thread::sleep, time::{Duration, Instant}};

const UNKNOWN: &str = "Este escritorio no deja que otros programas manejen sus ventanas. Con X11 y con KDE Plasma sí puedo.";

#[derive(Clone, Default, Debug, Deserialize)]
#[serde(default)]
struct Win {
    id: String,
    title: String,
    app: String,
    pid: u32,
    minimized: bool,
    maximized: bool,
    /// In the desktop, of several, that is in view.
    here: bool,
    resizable: bool,
    urgent: bool,
}
/// Top to bottom, only what the user would see in the task bar.
#[derive(Default, Deserialize)]
struct Seen { list: Vec<Win>, front: String }

enum Order { Minimize, Maximize, Switch, Close, /** Over ours, inside this place of it, whose size is the first pair. */ Over([u32; 2], Place), /** Under ours. */ Under }

fn wayland() -> bool {
    std::env::var_os("WAYLAND_DISPLAY").is_some_and(|v| !v.is_empty())
}
fn see() -> Res<Seen> {
    if wayland() { kwin::see() } else { x11::see() }
}
fn order(id: &str, what: Order) -> Res<()> {
    if wayland() { kwin::order(id, what) } else { x11::order(id, what) }
}

/// For the desktop panel, which acts on each one by its id.
pub fn list() -> Res<Vec<Window>> {
    Ok(see()?.list.into_iter().filter(|w| w.pid != std::process::id()).map(shown).collect())
}
fn shown(w: Win) -> Window {
    Window { id: format!("#{}", w.id), title: w.title, app: w.app }
}

/// "The window" is the one in front, never JARVIS itself, which may have just taken the focus.
fn choose(seen: &Seen, action: &str, title: Option<&str>) -> Res<Win> {
    let others = || seen.list.iter().filter(|w| w.pid != std::process::id());
    let found = match title {
        Some(t) if t.starts_with('#') => seen.list.iter().find(|w| w.id == t[1..]),
        Some(t) => others().find(|w| fold(&w.title).contains(&fold(t)) || fold(&w.app).contains(&fold(t))).or_else(|| {
            let class = fold(&crate::apps::class(t)?);
            // X11 programs often use only the last part of «org.gnome.Evince».
            others().find(|w| !w.app.is_empty() && (fold(&w.app) == class || class.rsplit('.').next() == Some(fold(&w.app).as_str())))
        }),
        None => {
            let open: Vec<_> = others().filter(|w| w.here && !w.minimized).collect();
            open.get(usize::from(action == "switch" && open.len() > 1 && open[0].id == seen.front)).copied()
        }
    };
    found.cloned().ok_or_else(|| title.map_or("No hay ninguna ventana abierta.".into(), |t| format!("No encuentro ninguna ventana «{t}».")))
}
/// Pins the window a question refers to, so focus changes while answering cannot redirect the action.
pub fn find(title: Option<&str>) -> Res<(String, String)> {
    let w = choose(&see()?, "find", title)?;
    Ok((format!("#{}", w.id), w.title))
}

pub fn before() -> Before {
    see().map(|s| Before { known: true, urgent: s.list.iter().filter(|w| w.urgent).map(|w| w.id.clone()).collect(), all: s.list.into_iter().map(|w| w.id).collect(), front: s.front }).unwrap_or_default()
}
/// The window that whatever was just opened has shown, or none if nothing suitable appears in ten seconds.
pub fn opened(before: &Before) -> Option<Window> {
    // Everything would seem new.
    if !before.known {
        return None;
    }
    // One search at a time, and each window for one alone: two programs opened together must not be taken for the same.
    static FOUND: std::sync::Mutex<Vec<String>> = std::sync::Mutex::new(Vec::new());
    let mut taken = FOUND.lock().unwrap();
    let start = Instant::now();
    while start.elapsed() < Duration::from_secs(10) {
        let seen = see().ok()?;
        // What cannot be resized is a notice or a loading screen.
        let fit = || seen.list.iter().filter(|w| w.pid != std::process::id() && w.resizable && !w.minimized);
        let found = fit().find(|w| !before.all.contains(&w.id) && !taken.contains(&w.id))
            // A program that was already open only comes to the front, or asks for attention if the desktop does not let it.
            .or_else(|| fit().find(|w| (w.id == seen.front && seen.front != before.front || w.urgent && !before.urgent.contains(&w.id)) && start.elapsed() > Duration::from_secs(1)));
        if let Some(w) = found {
            sleep(Duration::from_millis(400)); // many go first to where they were the last time
            taken.push(w.id.clone());
            return Some(shown(w.clone()));
        }
        sleep(Duration::from_millis(250));
    }
    None
}

/// Puts a window over that place of ours, which measures `view`, or under it if there is none.
pub fn dock(id: &str, view: [u32; 2], place: Option<Place>) -> Res<()> {
    order(id.strip_prefix('#').unwrap_or(id), place.map_or(Order::Under, |place| Order::Over(view, place)))
}
/// Where `place` is on the screen, given where ours is. The two may count in different units.
fn on_screen(ours: [f64; 4], view: [u32; 2], place: Place) -> [f64; 4] {
    let scale = ours[2] / f64::from(view[0].max(1));
    let [x, y, width, height] = place.map(|v| f64::from(v) * scale);
    // On some desktops the window includes a title of its own above the page.
    [ours[0] + x, ours[1] + ours[3] - f64::from(view[1]) * scale + y, width, height]
}

pub fn act(action: &str, title: Option<&str>) -> Res {
    if action == "list" {
        let names: Vec<_> = list()?.into_iter().map(|w| format!("{} ({})", w.title, w.app)).collect();
        return Ok(if names.is_empty() { "No hay ventanas abiertas.".into() } else { format!("Hay {} ventanas abiertas.\n{}", names.len(), names.join("\n")) });
    }
    let w = choose(&see()?, action, title)?;
    let (what, verb) = match action {
        "minimize" => (Order::Minimize, "He minimizado"),
        "maximize" => (Order::Maximize, "He maximizado"),
        "switch" => (Order::Switch, "He cambiado a"),
        "close" => (Order::Close, "He cerrado"),
        _ => return Err("No conozco esa acción de ventana.".into()),
    };
    order(&w.id, what)?;
    let done = || see().is_ok_and(|seen| {
        let now = seen.list.iter().find(|o| o.id == w.id);
        match action {
            "close" => now.is_none(),
            "switch" => seen.front == w.id,
            "minimize" => now.is_some_and(|o| o.minimized),
            _ => now.is_some_and(|o| o.maximized),
        }
    });
    if (0..20).any(|_| done() || { sleep(Duration::from_millis(100)); false }) {
        return Ok(format!("{verb} «{}».", w.title));
    }
    Err(if action == "close" { format!("«{}» no se ha cerrado. Puede que esté preguntando si quieres guardar.", w.title) }
        else { format!("El escritorio no ha aplicado el cambio a «{}».", w.title) })
}

mod kwin {
    use super::*;
    use std::{fs, path::PathBuf, sync::{Mutex, atomic::{AtomicU32, Ordering}, mpsc::{Receiver, channel}}};
    use zbus::{Connection, MessageStream, block_on, connection, export::futures_core::Stream, message::Type};

    const HELPERS: &str = "
        const all = () => workspace.stackingOrder.filter((w) => !w.deleted && !w.skipTaskbar && w.normalWindow && w.caption).reverse();
        const find = (id) => { const w = all().find((w) => String(w.internalId) === id); if (!w) throw 'gone'; return w };
        const ours = () => { const w = all().find((w) => w.pid === ME); if (!w) throw 'ours'; return w };
        const here = (w) => w.onAllDesktops || w.desktops.some((d) => d.id === workspace.currentDesktop.id);
        const see = () => ({ front: workspace.activeWindow ? String(workspace.activeWindow.internalId) : '', list: all().map((w) => ({
            id: String(w.internalId), title: w.caption, app: String(w.resourceClass), pid: w.pid, minimized: w.minimized, maximized: w.maximizeMode === 3,
            here: here(w), resizable: w.resizeable, urgent: w.demandsAttention })) });
    ";

    struct Link { bus: Connection, answers: Receiver<(String, String)> }
    /// Also makes them take turns.
    static LINK: Mutex<Option<Link>> = Mutex::new(None);

    fn open() -> zbus::Result<Link> {
        let bus = block_on(connection::Builder::session().method_timeout(Duration::from_secs(3)).build())?;
        let mut messages = MessageStream::from(&bus);
        let (tell, answers) = channel();
        std::thread::spawn(move || while let Some(message) = block_on(std::future::poll_fn(|cx| std::pin::Pin::new(&mut messages).poll_next(cx))) {
            let Ok(message) = message else { continue };
            if message.message_type() == Type::MethodCall && let Ok(answer) = message.body().deserialize::<(String, String)>() && tell.send(answer).is_err() {
                break;
            }
        });
        Ok(Link { bus, answers })
    }

    /// Runs a script inside KWin and brings back what it returns.
    fn run(body: &str) -> Res<String> {
        static COUNT: AtomicU32 = AtomicU32::new(0);
        let mut kept = LINK.lock().unwrap();
        if kept.is_none() {
            *kept = Some(open().map_err(|_| UNKNOWN)?);
        }
        let link = kept.as_ref().unwrap();
        let turn = format!("jarvis-{}-{}", std::process::id(), COUNT.fetch_add(1, Ordering::Relaxed));
        let me = link.bus.unique_name().map(|n| n.to_string()).unwrap_or_default();
        let script = format!("const ME = {};{HELPERS}let answer; try {{ answer = {{ ok: (() => {{ {body} }})() ?? null }} }} catch (e) {{ answer = {{ error: String(e) }} }}
            callDBus({me:?}, '/', 'com.choicezero.jarvis', 'Answer', {turn:?}, JSON.stringify(answer));", std::process::id());
        // Only this user can write there, or somebody else could change what runs inside the desktop.
        let folder = std::env::var_os("XDG_RUNTIME_DIR").map(PathBuf::from).ok_or(UNKNOWN)?;
        let file = folder.join(format!("{turn}.js"));
        crate::process::write_private(&file, &script)?;
        let outcome = ask(link, &file, &turn);
        let _ = fs::remove_file(&file);
        let answer: serde_json::Value = serde_json::from_str(&outcome.ok_or(UNKNOWN)?).map_err(|e| e.to_string())?;
        match answer["error"].as_str() {
            Some("gone") => Err("No encuentro ninguna ventana con ese nombre.".into()),
            Some(e) => Err(format!("El escritorio no me ha obedecido: {e}")),
            None => Ok(answer["ok"].to_string()),
        }
    }
    fn ask(link: &Link, file: &std::path::Path, turn: &str) -> Option<String> {
        const NAME: &str = "org.kde.KWin";
        const SCRIPTING: &str = "org.kde.kwin.Scripting";
        let call = |path: &str, interface: &str, method: &str| (path.to_string(), interface.to_string(), method.to_string());
        let (path, interface, method) = call("/Scripting", SCRIPTING, "loadScript");
        let id: i32 = block_on(link.bus.call_method(Some(NAME), path.as_str(), Some(interface.as_str()), method.as_str(), &(file.to_str()?, turn))).ok()?.body().deserialize().ok()?;
        let started = id >= 0 && block_on(link.bus.call_method(Some(NAME), format!("/Scripting/Script{id}").as_str(), Some("org.kde.kwin.Script"), "run", &())).is_ok();
        let start = Instant::now();
        let mut found = None;
        while started && found.is_none() && start.elapsed() < Duration::from_secs(3) {
            // An older one may arrive late.
            found = link.answers.recv_timeout(Duration::from_secs(3)).ok().filter(|(of, _)| of == turn).map(|(_, answer)| answer);
        }
        let _ = block_on(link.bus.call_method(Some(NAME), "/Scripting", Some(SCRIPTING), "unloadScript", &(turn,)));
        found
    }

    pub fn see() -> Res<Seen> {
        serde_json::from_str(&run("return see()")?).map_err(|e| e.to_string())
    }
    pub fn order(id: &str, what: Order) -> Res<()> {
        let body = match what {
            Order::Minimize => "w.minimized = true".into(),
            Order::Maximize => "w.minimized = false; w.setMaximize(true, true)".into(),
            Order::Switch => "w.minimized = false; workspace.activeWindow = w".into(),
            Order::Close => "w.closeWindow()".into(),
            Order::Over(view, place) => {
                let ours: [f64; 4] = serde_json::from_str(&run("const { x, y, width, height } = ours().clientGeometry; return [x, y, width, height]")?).map_err(|e| e.to_string())?;
                let [x, y, width, height] = on_screen(ours, view, place);
                format!("w.minimized = false; w.fullScreen = false; w.setMaximize(false, false);
                    w.frameGeometry = {{ x: {x}, y: {y}, width: {width}, height: {height} }}; workspace.raiseWindow(w)")
            }
            // What is typed must not reach a window that cannot be seen.
            Order::Under => "if (workspace.activeWindow === w) workspace.activeWindow = ours(); workspace.raiseWindow(ours())".into(),
        };
        run(&format!("const w = find({id:?}); {body}")).map(drop)
    }
}

mod x11 {
    use super::*;
    use x11rb::{
        connection::Connection,
        properties::WmSizeHints,
        protocol::xproto::{Atom, AtomEnum, ClientMessageEvent, CONFIGURE_REQUEST_EVENT, ConfigWindow, ConfigureRequestEvent, ConnectionExt, EventMask, StackMode, Window as X},
        rust_connection::RustConnection,
        wrapper::ConnectionExt as _,
    };

    x11rb::atom_manager! {
        Atoms: Cookies {
            _GTK_FRAME_EXTENTS, _NET_ACTIVE_WINDOW, _NET_CLIENT_LIST, _NET_CLIENT_LIST_STACKING, _NET_CLOSE_WINDOW, _NET_CURRENT_DESKTOP, _NET_FRAME_EXTENTS, _NET_MOVERESIZE_WINDOW,
            _NET_RESTACK_WINDOW, _NET_SUPPORTED, _NET_WM_DESKTOP, _NET_WM_NAME, _NET_WM_PID, _NET_WM_STATE, _NET_WM_STATE_DEMANDS_ATTENTION, _NET_WM_STATE_FULLSCREEN, _NET_WM_STATE_HIDDEN,
            _NET_WM_STATE_MAXIMIZED_HORZ, _NET_WM_STATE_MAXIMIZED_VERT, _NET_WM_STATE_SKIP_TASKBAR, _NET_WM_WINDOW_TYPE, _NET_WM_WINDOW_TYPE_NORMAL, _NET_WM_WINDOW_TYPE_DIALOG, WM_CHANGE_STATE,
        }
    }
    struct Link { x: RustConnection, root: X, atoms: Atoms }
    type Tried<T> = Result<T, Box<dyn std::error::Error>>;

    impl Link {
        fn open() -> Tried<Link> {
            let (x, screen) = x11rb::connect(None)?;
            let atoms = Atoms::new(&x)?.reply()?;
            Ok(Link { root: x.setup().roots[screen].root, x, atoms })
        }
        fn numbers(&self, w: X, property: Atom) -> Vec<u32> {
            self.x.get_property(false, w, property, AtomEnum::ANY, 0, 4096).ok().and_then(|c| c.reply().ok()).and_then(|r| Some(r.value32()?.collect())).unwrap_or_default()
        }
        fn text(&self, w: X, property: Atom) -> String {
            let read = self.x.get_property(false, w, property, AtomEnum::ANY, 0, 1024).ok().and_then(|c| c.reply().ok());
            read.map(|r| String::from_utf8_lossy(&r.value).into_owned()).unwrap_or_default()
        }
        /// The request goes to the window manager, as the ones of a task bar do.
        fn tell(&self, w: X, kind: Atom, data: [u32; 5]) -> Tried<()> {
            let event = ClientMessageEvent::new(32, w, kind, data);
            self.x.send_event(false, self.root, EventMask::SUBSTRUCTURE_REDIRECT | EventMask::SUBSTRUCTURE_NOTIFY, event)?.check()?;
            Ok(())
        }
        fn state(&self, w: X, on: bool, one: Atom, two: Atom) -> Tried<()> {
            self.tell(w, self.atoms._NET_WM_STATE, [on.into(), one, two, 2, 0])
        }
        /// Xfce has no order of its own for this, but does as any program did before there was one.
        fn restack(&self, w: X, other: X, how: StackMode) -> Tried<()> {
            if self.numbers(self.root, self.atoms._NET_SUPPORTED).contains(&self.atoms._NET_RESTACK_WINDOW) {
                return self.tell(w, self.atoms._NET_RESTACK_WINDOW, [2, other, u32::from(how), 0, 0]);
            }
            // As a message and not as an order, which X would refuse: each window is inside its own frame, so they are not siblings.
            let event = ConfigureRequestEvent {
                response_type: CONFIGURE_REQUEST_EVENT, stack_mode: how, sequence: 0, parent: self.root, window: w, sibling: other,
                x: 0, y: 0, width: 0, height: 0, border_width: 0, value_mask: ConfigWindow::SIBLING | ConfigWindow::STACK_MODE,
            };
            Ok(self.x.send_event(false, self.root, EventMask::SUBSTRUCTURE_REDIRECT | EventMask::SUBSTRUCTURE_NOTIFY, event)?.check()?)
        }
        fn all(&self) -> Vec<(X, Win)> {
            let a = &self.atoms;
            let desktop = self.numbers(self.root, a._NET_CURRENT_DESKTOP).first().copied();
            let mut windows = self.numbers(self.root, a._NET_CLIENT_LIST_STACKING);
            if windows.is_empty() {
                // Xfce does not say the order until one window has covered another.
                let front = self.numbers(self.root, a._NET_ACTIVE_WINDOW);
                windows = self.numbers(self.root, a._NET_CLIENT_LIST);
                windows.sort_by_key(|w| front.contains(w));
            }
            windows.into_iter().rev().filter_map(|w| {
                let (state, kinds) = (self.numbers(w, a._NET_WM_STATE), self.numbers(w, a._NET_WM_WINDOW_TYPE));
                let owned = self.numbers(w, AtomEnum::WM_TRANSIENT_FOR.into()).first().is_some_and(|o| *o != 0 && *o != self.root);
                let title = Some(self.text(w, a._NET_WM_NAME)).filter(|t| !t.is_empty()).unwrap_or_else(|| self.text(w, AtomEnum::WM_NAME.into()));
                if state.contains(&a._NET_WM_STATE_SKIP_TASKBAR) || owned || title.is_empty() || !(kinds.is_empty() || kinds.contains(&a._NET_WM_WINDOW_TYPE_NORMAL) || kinds.contains(&a._NET_WM_WINDOW_TYPE_DIALOG)) {
                    return None;
                }
                let place = self.numbers(w, a._NET_WM_DESKTOP).first().copied();
                let limits = WmSizeHints::get_normal_hints(&self.x, w).ok().and_then(|c| c.reply().ok()).flatten().map(|h| (h.min_size, h.max_size));
                Some((w, Win {
                    id: w.to_string(), title, app: self.text(w, AtomEnum::WM_CLASS.into()).split('\0').rfind(|t| !t.is_empty()).unwrap_or("").into(),
                    pid: self.numbers(w, a._NET_WM_PID).first().copied().unwrap_or(0), minimized: state.contains(&a._NET_WM_STATE_HIDDEN),
                    maximized: state.contains(&a._NET_WM_STATE_MAXIMIZED_HORZ) && state.contains(&a._NET_WM_STATE_MAXIMIZED_VERT),
                    // The last number is for the ones that are in all of them.
                    here: place.is_none() || place == desktop || place == Some(u32::MAX),
                    resizable: !limits.is_some_and(|(min, max)| min.is_some() && min == max), urgent: state.contains(&a._NET_WM_STATE_DEMANDS_ATTENTION),
                }))
            }).collect()
        }
        fn order(&self, id: &str, what: Order) -> Tried<()> {
            let a = &self.atoms;
            let all = self.all();
            let w = all.iter().find(|(_, w)| w.id == id).ok_or("gone")?.0;
            let ours = || all.iter().find(|(_, w)| w.pid == std::process::id()).map(|(x, _)| *x).ok_or("ours");
            // 2 is a task bar or something like it, which may do what a normal program may not.
            let front = |w: X| self.tell(w, a._NET_ACTIVE_WINDOW, [2, 0, 0, 0, 0]);
            let sides = |property| <[u32; 4]>::try_from(self.numbers(w, property)).unwrap_or_default().map(|v| v as i32); // left, right, top, bottom
            match what {
                Order::Minimize => self.tell(w, a.WM_CHANGE_STATE, [3, 0, 0, 0, 0])?,
                Order::Maximize => {
                    front(w)?;
                    self.state(w, true, a._NET_WM_STATE_MAXIMIZED_HORZ, a._NET_WM_STATE_MAXIMIZED_VERT)?;
                }
                Order::Switch => front(w)?,
                Order::Close => self.tell(w, a._NET_CLOSE_WINDOW, [0, 2, 0, 0, 0])?,
                Order::Over(view, place) => {
                    let main = ours()?;
                    let size = self.x.get_geometry(main)?.reply()?;
                    let corner = self.x.translate_coordinates(main, self.root, 0, 0)?.reply()?;
                    let [x, y, width, height] = on_screen([corner.dst_x.into(), corner.dst_y.into(), size.width.into(), size.height.into()], view, place).map(|v| v.round() as i32);
                    self.state(w, false, a._NET_WM_STATE_MAXIMIZED_HORZ, a._NET_WM_STATE_MAXIMIZED_VERT)?;
                    self.state(w, false, a._NET_WM_STATE_FULLSCREEN, 0)?;
                    // The frame that the desktop draws goes inside the place, and the shadow that some programs draw, outside.
                    let (frame, shadow) = (sides(a._NET_FRAME_EXTENTS), sides(a._GTK_FRAME_EXTENTS));
                    let [left, right, top, bottom] = [0, 1, 2, 3].map(|i| frame[i] - shadow[i]);
                    // 10: the numbers are of the window itself, without its frame. The rest, which of them are given.
                    let flags = 10 | 0b1111 << 8 | 2 << 12;
                    self.tell(w, a._NET_MOVERESIZE_WINDOW, [flags, (x + left) as u32, (y + top) as u32, (width - left - right).max(1) as u32, (height - top - bottom).max(1) as u32])?;
                    self.restack(w, main, StackMode::ABOVE)?;
                }
                Order::Under => {
                    let main = ours()?;
                    self.restack(w, main, StackMode::BELOW)?;
                    if self.numbers(self.root, a._NET_ACTIVE_WINDOW).first() == Some(&w) {
                        front(main)?; // what is typed must not reach a window that cannot be seen
                    }
                }
            }
            self.x.sync()?;
            Ok(())
        }
    }

    pub fn see() -> Res<Seen> {
        let link = Link::open().map_err(|_| UNKNOWN)?;
        Ok(Seen { list: link.all().into_iter().map(|(_, w)| w).collect(), front: link.numbers(link.root, link.atoms._NET_ACTIVE_WINDOW).first().map(u32::to_string).unwrap_or_default() })
    }
    pub fn order(id: &str, what: Order) -> Res<()> {
        Link::open().map_err(|_| UNKNOWN)?.order(id, what).map_err(|e| match e.to_string().as_str() {
            "gone" => "No encuentro ninguna ventana con ese nombre.".into(),
            e => format!("El escritorio no me ha obedecido: {e}"),
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn el_sitio_se_mide_desde_nuestra_pagina() {
        // A page of 1000 by 800, in a window that also has a title of 40, on a screen drawn at twice the size.
        assert_eq!(on_screen([100.0, 50.0, 500.0, 420.0], [1000, 800], [20, 10, 600, 400]), [110.0, 75.0, 300.0, 200.0]);
    }
    /// With JARVIS_TEST_WINDOW, a program that shows a window that can be resized.
    #[test]
    #[ignore = "needs a desktop, and opens and closes a window in it"]
    fn encuentra_minimiza_maximiza_cambia_y_cierra() {
        let program = std::env::var("JARVIS_TEST_WINDOW").unwrap();
        let start = before();
        crate::desktop::launch(program.as_ref()).unwrap();
        let w = opened(&start).expect("no la reconoce");
        let started = Instant::now();
        assert!(list().unwrap().iter().any(|o| o.id == w.id && !o.app.is_empty()));
        println!("list: {:?}", started.elapsed());
        for (action, verb) in [("maximize", "He maximizado"), ("minimize", "He minimizado"), ("switch", "He cambiado a"), ("close", "He cerrado")] {
            assert!(act(action, Some(&w.id)).unwrap().starts_with(verb), "{action}");
        }
        assert!(act("minimize", Some(&w.id)).unwrap_err().contains("No encuentro"));
    }
}
