//! screen.rs on Linux, through AT-SPI, which is how screen readers know what each program shows. Programs are asked to
//! press their own buttons, so it also works on Wayland, where nobody can move the pointer over somebody else's window.
use super::{Element, LOST, NO_PASSWORDS, Screen, TERMINALS, keys, tidy, writes};
use crate::{desktop::Res, phone::pick, text::fold};
use serde::{Deserialize, Serialize};
use std::{
    collections::HashMap,
    future::poll_fn,
    num::NonZeroUsize,
    pin::Pin,
    sync::{Mutex, atomic::{AtomicU32, Ordering}},
    thread::sleep,
    time::{Duration, Instant},
};
use zbus::{
    Connection, MatchRule, Message, MessageStream, OwnedObjectPath, OwnedVariant, Variant, block_on, connection,
    export::futures_core::Stream,
    message::Type::Signal,
    zvariant::{DynamicType, Type},
};

/// The program on the accessibility bus, and one thing it shows.
type Node = (String, OwnedObjectPath);

const REGISTRY: &str = "org.a11y.atspi.Registry";
const ACCESSIBLE: &str = "org.a11y.atspi.Accessible";
/// The desktop itself: panels, wallpaper, notices. And its questions, so that JARVIS cannot give itself a permission.
const DESKTOP: &[&str] = &["plasmashell", "gnome-shell", "kwin_wayland", "kwin_x11", "krunner", "ksmserver", "polkit-kde-authentication-agent-1", "polkit-gnome-authentication-agent-1", "polkit-mate-authentication-agent-1", "xdg-desktop-portal-gtk", "xdg-desktop-portal-kde", "xdg-desktop-portal-gnome", "mutter-x11-frames"];

// Numbers of atspi-constants.h.
const ACTIVE: u32 = 1;
const EDITABLE: u32 = 7;
const ENABLED: u32 = 8;
const FOCUSED: u32 = 12;
const SENSITIVE: u32 = 24;
const SHOWING: u32 = 25;
const COMBO: u32 = 11;
const MENU_BAR: u32 = 34;
const PASSWORD: u32 = 40;
const TERMINAL: u32 = 60;

fn kind(role: u32, editable: bool) -> Option<&'static str> {
    Some(match role {
        43 | 62 | 129 => "botón",
        COMBO | PASSWORD | 52 | 79 => "campo",
        61 | 73 | 82 | 94 if editable => "campo",
        7 | 44 | 130 => "casilla",
        88 => "enlace",
        8 | 33 | 35 | 45 => "menú",
        37 => "pestaña",
        10 | 13 | 26 | 32 | 51 | 56 | 57 | 90 | 91 => "elemento",
        29 | 61 | 73 | 83 | 116 => "texto",
        _ => return None,
    })
}

fn call<R: for<'d> Deserialize<'d> + Type>(bus: &Connection, (name, path): &Node, interface: &str, method: &str, body: &(impl Serialize + DynamicType)) -> zbus::Result<R> {
    let answer = block_on(bus.call_method(Some(name.as_str()), path, Some(interface), method, body))?;
    let body = answer.body();
    body.deserialize()
}
fn property<T: TryFrom<OwnedVariant>>(bus: &Connection, node: &Node, interface: &str, name: &str) -> Option<T> {
    call::<OwnedVariant>(bus, node, "org.freedesktop.DBus.Properties", "Get", &(interface, name)).ok()?.try_into().ok()
}
fn node(name: &str, path: &str) -> Node {
    (name.into(), OwnedObjectPath::try_from(path).expect("path"))
}

fn next(messages: &mut MessageStream) -> Option<zbus::Result<Message>> {
    block_on(poll_fn(|cx| Pin::new(&mut *messages).poll_next(cx)))
}

/// The window that was last in front, not counting ours: whoever types an order has JARVIS in front.
static LAST: Mutex<Option<Node>> = Mutex::new(None);

fn bus() -> Res<Connection> {
    static BUS: Mutex<Option<Connection>> = Mutex::new(None);
    let mut kept = BUS.lock().unwrap();
    if let Some(bus) = &*kept {
        return Ok(bus.clone());
    }
    let open = || -> zbus::Result<Connection> {
        let (session, status) = (block_on(Connection::session())?, node("org.a11y.Bus", "/org/a11y/bus"));
        let address: String = call(&session, &status, "org.a11y.Bus", "GetAddress", &())?;
        // Until somebody asks, most programs say nothing, so as not to waste time.
        if property::<bool>(&session, &status, "org.a11y.Status", "IsEnabled") != Some(true) {
            call::<()>(&session, &status, "org.freedesktop.DBus.Properties", "Set", &("org.a11y.Status", "IsEnabled", Variant::from(true)))?;
            sleep(Duration::from_millis(1500));
        }
        let bus = block_on(connection::Builder::address(address.as_str()).method_timeout(Duration::from_secs(2)).build())?;
        let rule = MatchRule::builder().msg_type(Signal).interface("org.a11y.atspi.Event.Window").member("Activate").build()?;
        let mut events = block_on(MessageStream::for_match_rule(rule, &bus, NonZeroUsize::new(16)))?;
        call::<()>(&bus, &node(REGISTRY, "/org/a11y/atspi/registry"), REGISTRY, "RegisterEvent", &("window:activate"))?;
        let ours = bus.clone();
        std::thread::spawn(move || while let Some(event) = next(&mut events) {
            let Ok(event) = event else { continue };
            let header = event.header();
            if let (Some(from), Some(path)) = (header.sender(), header.path()) && pid(&ours, from) != std::process::id() {
                *LAST.lock().unwrap() = Some((from.to_string(), path.to_owned().into()));
            }
        });
        Ok(bus)
    };
    let new = open().map_err(|e| format!("Linux no me deja leer la pantalla: {e}"))?;
    Ok(kept.insert(new).clone())
}
fn pid(bus: &Connection, name: &str) -> u32 {
    call(bus, &node("org.freedesktop.DBus", "/org/freedesktop/DBus"), "org.freedesktop.DBus", "GetConnectionUnixProcessID", &(name)).unwrap_or(0)
}

fn states(bus: &Connection, node: &Node) -> u64 {
    let parts: Vec<u32> = call(bus, node, ACCESSIBLE, "GetState", &()).unwrap_or_default();
    parts.iter().take(2).enumerate().map(|(i, part)| u64::from(*part) << (32 * i)).sum()
}
fn has(states: u64, one: u32) -> bool {
    states >> one & 1 == 1
}
fn parent(bus: &Connection, node: &Node) -> Option<Node> {
    property::<OwnedVariant>(bus, node, ACCESSIBLE, "Parent")?.try_into().ok()
}
fn role(bus: &Connection, node: &Node) -> u32 {
    call(bus, node, ACCESSIBLE, "GetRole", &()).unwrap_or(0)
}
fn children(bus: &Connection, node: &Node) -> Vec<Node> {
    call(bus, node, ACCESSIBLE, "GetChildren", &()).unwrap_or_default()
}
fn name(bus: &Connection, node: &Node) -> String {
    property(bus, node, ACCESSIBLE, "Name").unwrap_or_default()
}

/// What programs are drawn with. Each one leaves something out.
#[derive(Clone, Copy, PartialEq)]
enum Toolkit { Gtk3, Gtk4, Qt, Other }
struct Win { node: Node, program: Node, title: String, app: String, active: bool }
impl Win {
    fn id(&self) -> String {
        format!("#{}{}", self.node.0, self.node.1.as_str())
    }
    fn toolkit(&self, bus: &Connection) -> Toolkit {
        let of = |name| property::<String>(bus, &self.program, "org.a11y.atspi.Application", name).unwrap_or_default();
        match fold(&of("ToolkitName")).as_str() {
            "gtk" if of("Version").starts_with('4') => Toolkit::Gtk4,
            "gtk" => Toolkit::Gtk3,
            "qt" => Toolkit::Qt,
            _ => Toolkit::Other,
        }
    }
}
/// And whether some program does not answer.
fn windows(bus: &Connection) -> (Vec<Win>, bool) {
    let (mut found, mut silent) = (Vec::new(), false);
    for program in children(bus, &node(REGISTRY, "/org/a11y/atspi/accessible/root")) {
        if pid(bus, &program.0) == std::process::id() {
            continue;
        }
        let shown = match call::<Vec<Node>>(bus, &program, ACCESSIBLE, "GetChildren", &()) {
            Err(e) => { silent |= late(&e); continue }
            Ok(shown) => shown,
        };
        let app = name(bus, &program);
        if DESKTOP.contains(&fold(&app).as_str()) {
            continue;
        }
        for node in shown {
            let (states, title) = (states(bus, &node), name(bus, &node));
            if has(states, SHOWING) && !title.is_empty() {
                found.push(Win { node, program: program.clone(), title, app: app.clone(), active: has(states, ACTIVE) });
            }
        }
    }
    (found, silent)
}
fn late(e: &zbus::Error) -> bool {
    matches!(e, zbus::Error::InputOutput(e) if e.kind() == std::io::ErrorKind::TimedOut)
}
fn choose(bus: &Connection, title: Option<&str>) -> Res<Win> {
    let (mut list, silent) = windows(bus);
    let at = match title {
        Some(id) if id.starts_with('#') => list.iter().position(|w| w.id() == id),
        Some(t) => list.iter().position(|w| fold(&w.title).contains(&fold(t)) || fold(&w.app).contains(&fold(t))),
        None => {
            let last = LAST.lock().unwrap().clone();
            let found = list.iter().position(|w| w.active).or_else(|| list.iter().position(|w| Some(&w.node) == last.as_ref()));
            let several = list.iter().any(|w| w.program != list[0].program);
            if found.is_none() && several {
                return Err(format!("Hay varias ventanas abiertas. Dime en cuál: {}", list.iter().take(8).map(|w| w.title.as_str()).collect::<Vec<_>>().join(", ")));
            }
            found.or((!list.is_empty()).then_some(0))
        }
    };
    at.map(|i| list.swap_remove(i)).ok_or_else(|| if silent {
        "Un programa no me responde. Puede que espere a que contestes una pregunta en su ventana.".into()
    } else { title.map_or("No hay ninguna ventana abierta.".into(), |t| format!("No encuentro ninguna ventana «{t}». Si está abierta, ciérrala y vuelve a abrirla: algunos navegadores solo se dejan manejar así.")) })
}
pub fn find(title: Option<&str>) -> Res<(String, String)> {
    let w = choose(&bus()?, title)?;
    Ok((w.id(), w.title))
}

struct Item { node: Node, role: u32, states: u64 }
/// `Element::id` is the place in `items` of what each name stands for.
struct Shown { elements: Vec<Element>, items: Vec<Item>, terminal: bool }

fn wayland() -> bool {
    std::env::var_os("WAYLAND_DISPLAY").is_some_and(|v| !v.is_empty())
}
/// Everything with a name that can be seen in the window and in the menus it has open. Never what is written in a field.
fn read(bus: &Connection, w: &Win) -> Shown {
    let shown = read_once(bus, w);
    if shown.elements.len() >= 5 {
        return shown;
    }
    // Chrome and what is made with it only prepare their contents once somebody asks for this.
    let _ = call::<HashMap<String, String>>(bus, &w.node, ACCESSIBLE, "GetAttributes", &());
    sleep(Duration::from_millis(700));
    read_once(bus, w)
}
fn read_once(bus: &Connection, w: &Win) -> Shown {
    // shortcut: at most these many things and this long, so the end of an endless page is missing; ask for less at a time if it matters
    let (mut left, start) = (4000, Instant::now());
    // GTK 4 only knows where each thing is inside the one that holds it.
    let placed = w.toolkit(bus) != Toolkit::Gtk4;
    let mut shown = Shown { elements: Vec::new(), items: Vec::new(), terminal: false };
    // Some programs hang their menus from themselves and not from the window. Without a title they are not one of `windows`.
    let menus = children(bus, &w.program).into_iter().filter(|n| *n != w.node && name(bus, n).is_empty());
    let mut pending: Vec<Node> = menus.chain([w.node.clone()]).collect();
    while let Some(node) = pending.pop() {
        if left == 0 || start.elapsed() > Duration::from_secs(8) {
            break;
        }
        left -= 1;
        let states = states(bus, &node);
        if !has(states, SHOWING) {
            continue;
        }
        let mut inside = children(bus, &node);
        inside.truncate(left);
        pending.extend(inside.into_iter().rev());
        let role = role(bus, &node);
        shown.terminal |= role == TERMINAL;
        let Some(kind) = kind(role, has(states, EDITABLE)).filter(|_| has(states, SENSITIVE) || has(states, ENABLED)) else { continue };
        let mut label = name(bus, &node);
        if label.trim().is_empty() && kind == "campo" {
            // The text beside it that says what it is for.
            let relations: Vec<(u32, Vec<Node>)> = call(bus, &node, ACCESSIBLE, "GetRelationSet", &()).unwrap_or_default();
            label = relations.iter().find(|(relation, _)| *relation == 2).and_then(|(_, by)| by.first()).map(|by| name(bus, by)).unwrap_or_default();
            if label.trim().is_empty() {
                label = "campo sin nombre".into();
            }
        } else if label.trim().is_empty() && kind == "texto" {
            label = call(bus, &node, "org.a11y.atspi.Text", "GetText", &(0i32, 80i32)).unwrap_or_default();
        }
        let label: String = label.replace('\u{fffc}', " ").split_whitespace().collect::<Vec<_>>().join(" ").chars().take(80).collect();
        if label.is_empty() {
            continue;
        }
        let id = shown.items.len();
        let (x, y, width, height): (i32, i32, i32, i32) = call(bus, &node, "org.a11y.atspi.Component", "GetExtents", &(u32::from(wayland()),)).unwrap_or_default();
        // Without a place of its own it gets an impossible one: two things alike must not pass for the same.
        let (x, y) = if placed && width > 0 && height > 0 { (x + width / 2, y + height / 2) } else { (-1 - id as i32, i32::MIN) };
        shown.elements.push(Element { label, kind, x, y, id });
        shown.items.push(Item { node, role, states });
    }
    shown.elements = tidy(shown.elements);
    shown
}

pub fn look(title: Option<&str>) -> Res<Screen> {
    let bus = bus()?;
    let w = choose(&bus, title)?;
    let elements = read(&bus, &w).elements;
    Ok(Screen { title: w.title, elements })
}

/// Asks the program to do it itself. False if it offers nothing like it.
fn perform(bus: &Connection, node: &Node, wanted: &[&str]) -> Res<bool> {
    const ACTION: &str = "org.a11y.atspi.Action";
    let actions: Vec<(String, String, String)> = call(bus, node, ACTION, "GetActions", &()).unwrap_or_default();
    // Chrome leaves the names of that list empty, and only tells them one by one.
    let names: Vec<String> = actions.into_iter().enumerate().map(|(i, (name, ..))| if name.is_empty() { call(bus, node, ACTION, "GetName", &(i as i32,)).unwrap_or_default() } else { name }).collect();
    let Some(i) = wanted.iter().find_map(|w| names.iter().position(|name| name.eq_ignore_ascii_case(w))) else { return Ok(false) };
    match call::<bool>(bus, node, ACTION, "DoAction", &(i as i32,)) {
        // A button that opens a question may not answer until the question is closed.
        Err(e) if late(&e) => Ok(true),
        done => done.map_err(|e| format!("Linux no me deja leer la pantalla: {e}")),
    }
}

fn grab(bus: &Connection, node: &Node) -> bool {
    call(bus, node, "org.a11y.atspi.Component", "GrabFocus", &()).unwrap_or(false)
}
/// Some programs let nobody choose what has the focus, so it is walked there with these keys.
fn walk(bus: &Connection, node: &Node, step: &[i32]) -> Res<bool> {
    // shortcut: gives up after this many stops; use the mouse of the portal if that falls short
    for _ in 0..60 {
        if has(states(bus, node), FOCUSED) {
            return Ok(true);
        }
        press(bus, step)?;
        sleep(Duration::from_millis(40));
    }
    Ok(false)
}

/// KWin says that the number of each answer has no sign and then sends it with one, so both are tried.
fn matches<Kind: for<'d> Deserialize<'d> + Type>(session: &Connection, runner: &Node, title: &str) -> zbus::Result<Vec<String>> {
    let found: Vec<(String, String, String, Kind, f64, HashMap<String, OwnedVariant>)> = call(session, runner, "org.kde.krunner1", "Match", &(title))?;
    Ok(found.into_iter().map(|one| one.0).collect())
}

/// Puts the window in front, which the keyboard needs. Not every desktop lets another program do it.
fn activate(bus: &Connection, w: &Win) -> Res<()> {
    let active = || has(states(bus, &w.node), ACTIVE);
    if active() {
        return Ok(());
    }
    // KDE's own search box can switch windows, and answers to anybody.
    let runner = node("org.kde.KWin", "/WindowsRunner");
    if let Ok(session) = block_on(connection::Builder::session().method_timeout(Duration::from_secs(2)).build()) {
        let found = matches::<i32>(&session, &runner, &w.title).or_else(|_| matches::<u32>(&session, &runner, &w.title)).unwrap_or_default();
        // Each window comes several times, once for each thing that can be done. The ones that start with 0 switch to it.
        let mut found = found.iter().filter(|id| id.starts_with("0_"));
        if let (Some(one), None) = (found.next(), found.next()) {
            let _ = call::<()>(&session, &runner, "org.kde.krunner1", "Run", &(one.as_str(), ""));
        }
    }
    if !active() {
        grab(bus, &w.node);
    }
    if (0..15).any(|_| active() || { sleep(Duration::from_millis(100)); false }) {
        sleep(Duration::from_millis(150));
        return Ok(());
    }
    Err(format!("No puedo poner delante «{}». Hazlo tú y repite la orden.", w.title))
}

/// X11 lets the accessibility service press keys and the mouse. The last number of each event is what atspi-constants.h says.
fn generate(bus: &Connection, method: &str, body: &(impl Serialize + DynamicType)) -> Res<()> {
    call(bus, &node(REGISTRY, "/org/a11y/atspi/registry/deviceeventcontroller"), "org.a11y.atspi.DeviceEventController", method, body)
        .map_err(|e| format!("Linux no me ha dejado usar el ratón ni el teclado: {e}"))
}

const PORTAL: &str = "org.freedesktop.portal.Desktop";
const REMOTE: &str = "org.freedesktop.portal.RemoteDesktop";
fn portal() -> Node {
    node(PORTAL, "/org/freedesktop/portal/desktop")
}
/// The portal answers later, once the user has decided, with a signal whose path is known beforehand.
fn ask<B: Serialize + DynamicType>(bus: &Connection, method: &str, body: impl FnOnce(HashMap<&'static str, Variant<'static>>) -> B) -> zbus::Result<HashMap<String, OwnedVariant>> {
    static COUNT: AtomicU32 = AtomicU32::new(0);
    let token = format!("jarvis{}", COUNT.fetch_add(1, Ordering::Relaxed));
    let me = bus.unique_name().map(|n| n.trim_start_matches(':').replace('.', "_")).unwrap_or_default();
    let path = format!("/org/freedesktop/portal/desktop/request/{me}/{token}");
    let rule = MatchRule::builder().msg_type(Signal).interface("org.freedesktop.portal.Request").member("Response").path(path).build()?;
    let mut answers = block_on(MessageStream::for_match_rule(rule, bus, None))?;
    call::<OwnedObjectPath>(bus, &portal(), REMOTE, method, &body(HashMap::from([("handle_token", token.into())])))?;
    let answer = next(&mut answers).ok_or_else(|| zbus::Error::Failure("portal".into()))??;
    let body = answer.body();
    let (code, results): (u32, HashMap<String, OwnedVariant>) = body.deserialize()?;
    // Anything else is that the user has said no.
    if code == 0 { Ok(results) } else { Err(zbus::Error::Failure(method.into())) }
}
type Keyboard = (Connection, OwnedObjectPath);
static KEYBOARD: Mutex<Option<Keyboard>> = Mutex::new(None);
/// On Wayland the desktop itself asks the user, once each time JARVIS is opened.
fn keyboard() -> Res<Keyboard> {
    let mut kept = KEYBOARD.lock().unwrap();
    if let Some(open) = &*kept {
        return Ok(open.clone());
    }
    let open = || -> zbus::Result<Keyboard> {
        let bus = block_on(Connection::session())?;
        let session = ask(&bus, "CreateSession", |mut o| { o.insert("session_handle_token", "jarvis".into()); (o,) })?;
        let session: String = session.get("session_handle").and_then(|v| v.try_clone().ok()?.try_into().ok()).ok_or_else(|| zbus::Error::Failure("session_handle".into()))?;
        let session = OwnedObjectPath::try_from(session)?;
        ask(&bus, "SelectDevices", |mut o| { o.insert("types", 1u32.into()); (session.clone(), o) })?;
        ask(&bus, "Start", |o| (session.clone(), "", o))?;
        Ok((bus, session))
    };
    let new = open().map_err(|e| match e {
        zbus::Error::Failure(_) => "No me has dado permiso para usar el teclado.".into(),
        e => format!("El escritorio no me deja usar el teclado: {e}"),
    })?;
    Ok(kept.insert(new).clone())
}

/// X's own number for each key of `keys`.
fn symbol(code: u16) -> i32 {
    match code {
        0x10 => 0xFFE1, 0x11 => 0xFFE3, 0x12 => 0xFFE9,
        0x08 | 0x09 | 0x0D | 0x1B => 0xFF00 + i32::from(code),
        0x21..=0x28 => [0xFF55, 0xFF56, 0xFF57, 0xFF50, 0xFF51, 0xFF52, 0xFF53, 0xFF54][usize::from(code - 0x21)],
        0x2D => 0xFF63, 0x2E => 0xFFFF,
        0x70..=0x87 => 0xFFBE + i32::from(code - 0x70),
        _ => i32::from(code as u8 as char as u16).max(0) + if (0x41..=0x5A).contains(&code) { 0x20 } else { 0 },
    }
}
/// All down in order and up in reverse.
fn press(bus: &Connection, symbols: &[i32]) -> Res<()> {
    let steps = symbols.iter().map(|s| (*s, true)).chain(symbols.iter().rev().map(|s| (*s, false)));
    if wayland() {
        let (session_bus, session) = keyboard()?;
        for (symbol, down) in steps {
            let sent: zbus::Result<()> = call(&session_bus, &portal(), REMOTE, "NotifyKeyboardKeysym", &(&session, HashMap::<&str, Variant>::new(), symbol, u32::from(down)));
            if let Err(e) = sent {
                *KEYBOARD.lock().unwrap() = None; // the user has taken the permission back
                return Err(format!("El escritorio no me deja usar el teclado: {e}"));
            }
        }
        return Ok(());
    }
    for (symbol, down) in steps {
        match (symbol, down) {
            // Held down by their place on the keyboard, which is the same everywhere.
            (0xFFE1 | 0xFFE3 | 0xFFE9, _) => generate(bus, "GenerateKeyboardEvent", &(match symbol { 0xFFE1 => 50i32, 0xFFE3 => 37, _ => 64 }, "", u32::from(!down)))?,
            (_, true) => generate(bus, "GenerateKeyboardEvent", &(symbol, "", 3u32))?,
            _ => {}
        }
    }
    Ok(())
}

/// Before typing. The question of the portal goes first, because it would take the window's place in front.
fn ready(bus: &Connection, w: &Win) -> Res<()> {
    if wayland() {
        let _ = keyboard()?;
    }
    activate(bus, w)
}

/// With Ctrl or Mayus, or a text would get the tabs written in it.
const FORWARD: &[i32] = &[0xFFE3, 0xFF09];
const BACK: &[i32] = &[0xFFE1, 0xFF09];
/// Puts the keyboard on one thing of the window.
fn reach(bus: &Connection, w: &Win, item: &Item) -> Res<bool> {
    if grab(bus, &item.node) {
        return Ok(true);
    }
    match w.toolkit(bus) {
        Toolkit::Gtk4 => walk(bus, &item.node, FORWARD),
        // One of a list: first the list and then down to it.
        Toolkit::Qt => Ok(match parent(bus, &item.node) {
            Some(list) if walk(bus, &list, BACK)? => {
                press(bus, &[0xFF50])?;
                walk(bus, &item.node, &[0xFF54])?
            }
            _ => false,
        }),
        _ => Ok(false),
    }
}

/// The last field pressed: on Wayland a window behind another has no field with the focus.
static FIELD: Mutex<Option<Node>> = Mutex::new(None);

fn click(bus: &Connection, w: &Win, e: &Element, item: &Item, action: &str) -> Res<()> {
    let refused = || format!("El programa no deja pulsar «{}» desde fuera.", e.label);
    let mouse = !wayland() && e.y != i32::MIN;
    *FIELD.lock().unwrap() = None;
    if action == "pulsar" {
        if e.kind == "campo" && item.role != COMBO {
            // Its action would be the one of Enter, which may send a form.
            *FIELD.lock().unwrap() = Some(item.node.clone());
            grab(bus, &item.node);
            return Ok(());
        }
        // GTK 3 stops answering while a question opened this way is waiting, so there the mouse goes first.
        let first = mouse && w.toolkit(bus) == Toolkit::Gtk3;
        // What is chosen from a list is not toggled, or pressing it twice would leave it out.
        let toggle = if e.kind == "elemento" { "click" } else { "toggle" };
        if !first && perform(bus, &item.node, &["press", "click", "activate", toggle, "jump", "push", "open", "select", "dodefault", "showmenu"])? {
            return close_menu(bus, w, item);
        }
    }
    if action == "clic derecho" && perform(bus, &item.node, &["showmenu", "showcontextmenu", "menu"])? {
        return Ok(());
    }
    if mouse {
        activate(bus, w)?;
        // Its own double click is too fast for some programs.
        let buttons: &[&str] = match action { "doble clic" => &["b1c", "b1c"], "clic derecho" => &["b3c"], _ => &["b1c"] };
        return buttons.iter().try_for_each(|button| {
            generate(bus, "GenerateMouseEvent", &(e.x, e.y, *button))?;
            sleep(Duration::from_millis(60));
            Ok(())
        });
    }
    // Without a mouse, what a person without one does: go to it and press a key. To be chosen, going to it is enough.
    let key = match (action, e.kind) {
        ("clic derecho", _) => Some(0xFF67), // the menu key
        ("doble clic", _) | (_, "enlace" | "menú") => Some(0xFF0D),
        (_, "botón" | "casilla") => Some(0x20),
        _ => None,
    };
    let list = parent(bus, &item.node);
    let choose = || {
        let place: i32 = call(bus, &item.node, ACCESSIBLE, "GetIndexInParent", &()).unwrap_or(-1);
        place >= 0 && list.as_ref().is_some_and(|list| call(bus, list, "org.a11y.atspi.Selection", "SelectChild", &(place,)).unwrap_or(false))
    };
    let Some(key) = key else { return if choose() || grab(bus, &item.node) { Ok(()) } else { Err(refused()) } };
    ready(bus, w)?;
    if reach(bus, w, item)? || choose() && list.as_ref().is_some_and(|list| grab(bus, list)) { press(bus, &[key]) } else { Err(refused()) }
}

/// Qt leaves its menus open when something in them is chosen this way, and an open menu keeps the keyboard.
fn close_menu(bus: &Connection, w: &Win, item: &Item) -> Res<()> {
    if w.toolkit(bus) != Toolkit::Qt || kind(item.role, false) != Some("menú") || !children(bus, &item.node).is_empty() {
        return Ok(());
    }
    sleep(Duration::from_millis(100));
    if !has(states(bus, &item.node), SHOWING) {
        return Ok(());
    }
    let mut above = item.node.clone();
    while let Some(next) = parent(bus, &above).filter(|n| *n != above && n.1.as_str() != "/org/a11y/atspi/null") {
        if role(bus, &next) == MENU_BAR {
            return perform(bus, &above, &["showmenu"]).map(|_| ()); // the same that opened it
        }
        above = next;
    }
    ready(bus, w)?;
    press(bus, &[0xFF1B])
}

fn secret(shown: &Shown) -> Res<()> {
    if shown.items.iter().any(|i| i.role == PASSWORD && has(i.states, FOCUSED)) { Err(NO_PASSWORDS.into()) } else { Ok(()) }
}

fn write(bus: &Connection, w: &Win, shown: &Shown, text: &str) -> Res<()> {
    const TEXT: &str = "org.a11y.atspi.Text";
    let fields: Vec<&Item> = shown.elements.iter().filter(|e| e.kind == "campo").map(|e| &shown.items[e.id]).collect();
    let last = FIELD.lock().unwrap().clone();
    let focused = fields.iter().find(|f| has(f.states, FOCUSED));
    let pressed = fields.iter().find(|f| Some(&f.node) == last.as_ref());
    // Pressing a field gives it the focus everywhere but in GTK 4.
    let field = if w.toolkit(bus) == Toolkit::Gtk4 { pressed.or(focused) } else { focused.or(pressed) }
        .or(match fields.as_slice() { [one] => Some(one), _ => None }).ok_or("No sé en qué campo escribir. Pulsa uno antes.")?;
    if field.role == PASSWORD {
        return Err(NO_PASSWORDS.into());
    }
    let caret = property::<i32>(bus, &field.node, TEXT, "CaretOffset").unwrap_or(0).max(0);
    // Qt counts letters, and the rest, bytes.
    let qt = w.toolkit(bus) == Toolkit::Qt;
    let length = if qt { text.encode_utf16().count() } else { text.len() } as i32;
    if call::<bool>(bus, &field.node, "org.a11y.atspi.EditableText", "InsertText", &(caret, text, length)).unwrap_or(false) {
        let after = caret + if qt { length } else { text.chars().count() as i32 };
        let _ = call::<bool>(bus, &field.node, TEXT, "SetCaretOffset", &(after,));
        return Ok(());
    }
    // It has to be typed, then.
    ready(bus, w)?;
    if !grab(bus, &field.node) && !has(states(bus, &field.node), FOCUSED) && !reach(bus, w, field)? {
        return Err("No sé en qué campo escribir. Pulsa uno antes.".into());
    }
    let mut moved = false;
    for c in text.replace("\r\n", "\n").chars() {
        // Just before each key: the user, or a notice, may have taken the keyboard to another window.
        if !has(states(bus, &w.node), ACTIVE) {
            return Err(LOST.into());
        }
        // A tab or a new line may go on to another field.
        if std::mem::replace(&mut moved, matches!(c, '\t' | '\n')) {
            sleep(Duration::from_millis(100));
            secret(&read(bus, w))?;
        }
        press(bus, &[match c {
            '\n' => 0xFF0D,
            '\t' => 0xFF09,
            ' '..='~' | '\u{a0}'..='\u{ff}' => c as i32,
            _ => 0x0100_0000 + c as i32,
        }])?;
        // X11 lends a key to each letter that the keyboard does not have, and the program needs time to see which.
        if !wayland() && !c.is_ascii() {
            sleep(Duration::from_millis(80));
        }
    }
    // An old desktop drops the letters that the keyboard of the user does not have.
    sleep(Duration::from_millis(200));
    let left: String = call(bus, &field.node, TEXT, "GetText", &(0i32, -1i32)).unwrap_or_default();
    if !left.is_empty() && text.chars().any(|c| !c.is_ascii() && !left.contains(c)) {
        return Err("Lo he escrito, pero faltan las letras que no están en tu teclado. Revísalo.".into());
    }
    Ok(())
}

pub fn act(action: &str, target: &str, title: Option<&str>) -> Res {
    let bus = bus()?;
    let w = choose(&bus, title)?;
    let mut shown = read(&bus, &w);
    if shown.terminal || TERMINALS.contains(&fold(&w.app).as_str()) {
        return Err("Por seguridad no manejo ventanas de comandos.".into());
    }
    let type_keys = |codes: &[u16]| {
        ready(&bus, &w)?;
        // A field pressed before that did not take the focus.
        if let Some(field) = FIELD.lock().unwrap().take() && field.0 == w.node.0 && w.toolkit(&bus) == Toolkit::Gtk4 {
            if !walk(&bus, &field, FORWARD)? {
                return Err("No sé en qué campo escribir. Pulsa uno antes.".into());
            }
        }
        if writes(codes) {
            secret(&read(&bus, &w))?;
        }
        press(&bus, &codes.iter().map(|c| symbol(*c)).collect::<Vec<_>>())
    };
    let done = match action {
        "pulsar" | "doble clic" | "clic derecho" => {
            let steps: Vec<_> = target.split(" > ").map(str::trim).collect();
            let mut last = String::new();
            for (i, step) in steps.iter().enumerate() {
                if i > 0 {
                    sleep(Duration::from_millis(400)); // a menu takes a moment to open
                    shown = read(&bus, &w);
                }
                let e = pick(&shown.elements, |e| e.label.clone(), step, &format!("No encuentro «{step}» en «{}».", w.title))?;
                click(&bus, &w, &e, &shown.items[e.id], if i + 1 == steps.len() { action } else { "pulsar" })?;
                last = e.label;
            }
            format!("He pulsado «{last}» en «{}».", w.title)
        }
        "escribir" => {
            write(&bus, &w, &shown, target)?;
            format!("He escrito el texto en «{}».", w.title)
        }
        "tecla" => {
            type_keys(&keys(target)?)?;
            format!("He pulsado {target} en «{}».", w.title)
        }
        "subir" | "bajar" => {
            type_keys(&[if action == "subir" { 0x21 } else { 0x22 }])?;
            format!("He desplazado «{}».", w.title)
        }
        _ => return Err("No conozco esa acción del ordenador.".into()),
    };
    sleep(Duration::from_millis(400)); // so that looking next shows the result
    Ok(done)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn las_teclas_de_x() {
        let of = |text| keys(text).unwrap().into_iter().map(symbol).collect::<Vec<_>>();
        assert_eq!(of("Ctrl+Mayús+S"), [0xFFE3, 0xFFE1, 's' as i32]);
        assert_eq!((of("alt+F4"), of("av pag"), of("5"), of("espacio")), (vec![0xFFE9, 0xFFC1], vec![0xFF56], vec!['5' as i32], vec![0x20]));
        assert_eq!((of("suprimir"), of("izquierda"), of("enter"), of("escape")), (vec![0xFFFF], vec![0xFF51], vec![0xFF0D], vec![0xFF1B]));
    }
}
