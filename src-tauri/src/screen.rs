//! Using the programs of this computer as a person would: reading what a window shows, and the mouse and the keyboard.
//! The model works with the names on the screen, not with pixels, like with the phone.
use crate::desktop::Res;
use serde::Serialize;

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct Element {
    label: String,
    kind: &'static str,
    x: i32,
    y: i32,
    /// Only for the side that reads the window.
    #[serde(skip)]
    #[cfg_attr(windows, allow(dead_code))]
    id: usize,
}
#[derive(Serialize)]
pub struct Screen { title: String, elements: Vec<Element> }

/// Whatever is typed in one of these is run.
const TERMINALS: &[&str] = &["cmd", "powershell", "pwsh", "powershell_ise", "windowsterminal", "conhost", "openconsole", "wsl", "ubuntu", "bash", "mintty", "alacritty", "wezterm-gui",
    "konsole", "yakuake", "gnome-terminal-server", "gnome-terminal", "kgx", "ptyxis", "kitty", "foot", "xterm", "tilix", "terminator", "xfce4-terminal", "qterminal", "lxterminal", "guake", "ghostty"];

/// Each name only once, so that a name is enough to know which one. Several buttons alike get a number.
fn tidy(all: Vec<Element>) -> Vec<Element> {
    let mut found: Vec<Element> = Vec::new();
    for e in &all {
        // The text inside a button is announced apart from it.
        let repeated = found.iter().any(|f| f.label == e.label && (e.kind == "texto" || (f.x, f.y) == (e.x, e.y)))
            || (e.kind == "texto" && all.iter().any(|o| o.label == e.label && o.kind != "texto"));
        if !repeated {
            found.push(e.clone());
        }
    }
    let labels: Vec<String> = found.iter().map(|e| e.label.clone()).collect();
    for (i, e) in found.iter_mut().enumerate() {
        if labels.iter().filter(|l| **l == e.label).count() > 1 {
            e.label = format!("{} ({})", e.label, labels[..=i].iter().filter(|l| **l == labels[i]).count());
        }
    }
    found
}

/// «ctrl+mayus+s» as Windows' own numbers for each key.
fn keys(text: &str) -> Res<Vec<u16>> {
    text.split('+').map(|raw| Ok(match crate::text::fold(raw).as_str() {
        "ctrl" | "control" => 0x11,
        "alt" => 0x12,
        "mayus" | "mayusculas" | "shift" => 0x10,
        "enter" | "intro" | "return" => 0x0D,
        "tab" | "tabulador" => 0x09,
        "esc" | "escape" => 0x1B,
        "espacio" | "space" => 0x20,
        "retroceso" | "backspace" => 0x08,
        "supr" | "suprimir" | "delete" | "del" => 0x2E,
        "insertar" | "insert" => 0x2D,
        "inicio" | "home" => 0x24,
        "fin" | "end" => 0x23,
        "repag" | "pageup" | "re pag" => 0x21,
        "avpag" | "pagedown" | "av pag" => 0x22,
        "izquierda" | "left" => 0x25,
        "arriba" | "up" => 0x26,
        "derecha" | "right" => 0x27,
        "abajo" | "down" => 0x28,
        // It opens the menu from which anything can be run.
        "win" | "windows" | "super" => return Err("Por seguridad no uso la tecla Windows.".into()),
        name => match (raw.trim().as_bytes(), name.strip_prefix('f').and_then(|n| n.parse::<u16>().ok())) {
            (_, Some(n @ 1..=24)) => 0x6F + n,
            ([c], _) if c.is_ascii_alphanumeric() => c.to_ascii_uppercase().into(),
            _ => return Err(format!("No conozco la tecla «{name}».")),
        },
    })).collect()
}

/// Whether they write something, and are not an order like Ctrl+S or a way to move.
fn writes(codes: &[u16]) -> bool {
    !codes.iter().any(|c| matches!(c, 0x11 | 0x12)) && codes.iter().any(|c| matches!(c, 0x20 | 0x30..=0x5A))
}
const NO_PASSWORDS: &str = "No escribo en los campos de contraseña. Hazlo tú.";
const LOST: &str = "He dejado de escribir porque la ventana ya no está delante. Revisa lo que falta.";

#[cfg(not(windows))]
#[path = "screen_linux.rs"]
mod linux;
#[cfg(not(windows))]
pub use linux::{act, find, look};
#[cfg(windows)]
pub use {crate::window::find, real::{act, look}};

#[cfg(windows)]
mod real {
    use super::*;
    use crate::{phone::pick, window::{self, Win, choose, popups}};
    use std::{sync::Mutex, thread::sleep, time::Duration};
    use windows::Win32::{
        Foundation::{CloseHandle, HANDLE, HWND, POINT, RECT},
        Security::TOKEN_QUERY,
        System::{
            Com::{CLSCTX_INPROC_SERVER, COINIT_MULTITHREADED, CoCreateInstance, CoInitializeEx},
            Threading::{OpenProcess, OpenProcessToken, PROCESS_QUERY_LIMITED_INFORMATION},
        },
        UI::{Accessibility::*, Input::KeyboardAndMouse::*, WindowsAndMessaging::*},
    };

    fn automation() -> Res<IUIAutomation> {
        unsafe {
            let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
            CoCreateInstance(&CUIAutomation, None, CLSCTX_INPROC_SERVER).map_err(|e| format!("Windows no me deja leer la pantalla: {}", e.message()))
        }
    }

    #[allow(non_upper_case_globals)]
    fn kind(id: UIA_CONTROLTYPE_ID) -> Option<&'static str> {
        Some(match id {
            UIA_ButtonControlTypeId | UIA_SplitButtonControlTypeId => "botón",
            UIA_EditControlTypeId | UIA_ComboBoxControlTypeId | UIA_SpinnerControlTypeId | UIA_DocumentControlTypeId => "campo",
            UIA_CheckBoxControlTypeId | UIA_RadioButtonControlTypeId => "casilla",
            UIA_HyperlinkControlTypeId => "enlace",
            UIA_MenuItemControlTypeId => "menú",
            UIA_TabItemControlTypeId => "pestaña",
            UIA_ListItemControlTypeId | UIA_TreeItemControlTypeId | UIA_DataItemControlTypeId | UIA_CustomControlTypeId | UIA_SliderControlTypeId | UIA_HeaderItemControlTypeId => "elemento",
            UIA_TextControlTypeId => "texto",
            _ => return None,
        })
    }

    /// Everything with a name that can be seen in the window and in the menus it has open. Never what is written in a field.
    fn read(w: &Win) -> Res<Vec<Element>> {
        let uia = automation()?;
        let mut all = Vec::new();
        for h in std::iter::once(w.h).chain(popups(w)) {
            let found = unsafe {
                let mut edges = RECT::default();
                let _ = GetWindowRect(h, &mut edges);
                let one = || -> windows::core::Result<Vec<Element>> {
                    // Asked all at once: one by one would be a trip to the other program for each.
                    let cache = uia.CreateCacheRequest()?;
                    for property in [UIA_NamePropertyId, UIA_ControlTypePropertyId, UIA_BoundingRectanglePropertyId, UIA_IsOffscreenPropertyId, UIA_IsEnabledPropertyId] {
                        cache.AddProperty(property)?;
                    }
                    let list = uia.ElementFromHandle(h)?.FindAllBuildCache(TreeScope_Subtree, &uia.ControlViewCondition()?, &cache)?;
                    let mut found = Vec::new();
                    for i in 0..list.Length()? {
                        let e = list.GetElement(i)?;
                        let Some(kind) = e.CachedControlType().ok().and_then(kind) else { continue };
                        let name = e.CachedName().map(|n| n.to_string()).unwrap_or_default();
                        let label: String = name.split_whitespace().collect::<Vec<_>>().join(" ").chars().take(80).collect();
                        let label = if label.is_empty() && kind == "campo" { "campo sin nombre".into() } else { label };
                        let r = e.CachedBoundingRectangle().unwrap_or_default();
                        let (x, y) = ((r.left + r.right) / 2, (r.top + r.bottom) / 2);
                        let seen = r.right > r.left && r.bottom > r.top && (edges.left..edges.right).contains(&x) && (edges.top..edges.bottom).contains(&y);
                        if seen && !label.is_empty() && !e.CachedIsOffscreen().is_ok_and(|b| b.as_bool()) && !e.CachedIsEnabled().is_ok_and(|b| !b.as_bool()) {
                            found.push(Element { label, kind, x, y, id: 0 });
                        }
                    }
                    Ok(found)
                };
                one()
            };
            match found {
                Ok(found) => all.extend(found),
                Err(e) if e.code().is_ok() => {} // nothing at all, which is not a failure
                Err(e) if h == w.h => return Err(format!("Windows no me deja leer la pantalla: {}", e.message())),
                Err(_) => {} // a menu that has just closed
            }
        }
        Ok(tidy(all))
    }

    pub fn look(title: Option<&str>) -> Res<Screen> {
        let w = choose("find", title)?;
        // Browsers only prepare the names of a page once somebody asks for them, so the first answer has none.
        static ASKED: Mutex<Vec<isize>> = Mutex::new(Vec::new());
        let id = w.h.0 as isize;
        if !ASKED.lock().unwrap().contains(&id) {
            read(&w)?;
            ASKED.lock().unwrap().push(id);
            sleep(Duration::from_millis(700));
        }
        Ok(Screen { elements: read(&w)?, title: w.title })
    }

    /// Windows drops, without a word, what is sent to a program running as administrator.
    fn elevated(pid: u32) -> bool {
        unsafe {
            let Ok(process) = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid) else { return true };
            let mut token = HANDLE::default();
            let open = OpenProcessToken(process, TOKEN_QUERY, &mut token);
            let _ = CloseHandle(process);
            if open.is_ok() {
                let _ = CloseHandle(token);
            }
            open.is_err()
        }
    }

    fn send(inputs: &[INPUT]) -> Res<()> {
        let sent = unsafe { SendInput(inputs, size_of::<INPUT>() as i32) };
        if sent as usize == inputs.len() { Ok(()) } else { Err("Windows no me ha dejado usar el ratón ni el teclado.".into()) }
    }
    fn mouse(flags: MOUSE_EVENT_FLAGS, data: i32) -> INPUT {
        INPUT { r#type: INPUT_MOUSE, Anonymous: INPUT_0 { mi: MOUSEINPUT { mouseData: data as u32, dwFlags: flags, ..Default::default() } } }
    }
    fn key(code: u16, unit: u16, flags: KEYBD_EVENT_FLAGS) -> INPUT {
        INPUT { r#type: INPUT_KEYBOARD, Anonymous: INPUT_0 { ki: KEYBDINPUT { wVk: VIRTUAL_KEY(code), wScan: unit, dwFlags: flags, ..Default::default() } } }
    }
    fn press(codes: &[u16]) -> Res<()> {
        let flags = |code: u16| if (0x21..=0x2E).contains(&code) { KEYEVENTF_EXTENDEDKEY } else { KEYBD_EVENT_FLAGS(0) };
        let down = codes.iter().map(|c| key(*c, 0, flags(*c)));
        let up = codes.iter().rev().map(|c| key(*c, 0, flags(*c) | KEYEVENTF_KEYUP));
        send(&down.chain(up).collect::<Vec<_>>())
    }

    /// Moves the pointer there, only if what is there belongs to that window.
    fn point(w: &Win, x: i32, y: i32) -> Res<()> {
        unsafe {
            let there = GetAncestor(WindowFromPoint(POINT { x, y }), GA_ROOT);
            let mut pid = 0;
            GetWindowThreadProcessId(there, Some(&mut pid));
            if there != w.h && pid != w.pid {
                return Err(format!("Otra ventana tapa «{}».", w.title));
            }
            SetCursorPos(x, y).map_err(|_| "Windows no me ha dejado usar el ratón ni el teclado.".into())
        }
    }

    fn click(w: &Win, x: i32, y: i32, right: bool, times: usize) -> Res<()> {
        point(w, x, y)?;
        // Left-handed people have the buttons the other way round, also for what is sent.
        let right = right != (unsafe { GetSystemMetrics(SM_SWAPBUTTON) } != 0);
        let click = if right { [mouse(MOUSEEVENTF_RIGHTDOWN, 0), mouse(MOUSEEVENTF_RIGHTUP, 0)] } else { [mouse(MOUSEEVENTF_LEFTDOWN, 0), mouse(MOUSEEVENTF_LEFTUP, 0)] };
        send(&click.repeat(times))
    }

    /// The window of a program without one of its own, as Python: it belongs to that program and not to the terminal.
    fn console(h: HWND) -> bool {
        let mut class = [0u16; 32];
        let len = unsafe { GetClassNameW(h, &mut class) } as usize;
        String::from_utf16_lossy(&class[..len]) == "ConsoleWindowClass"
    }

    pub fn act(action: &str, target: &str, title: Option<&str>) -> Res {
        let w = choose("find", title)?;
        if TERMINALS.contains(&w.app.to_lowercase().as_str()) || console(w.h) {
            return Err("Por seguridad no manejo ventanas de comandos.".into());
        }
        if elevated(w.pid) {
            return Err(format!("«{}» se ejecuta como administrador y Windows no me deja manejarla.", w.title));
        }
        // Its own notices and menus count as itself.
        let front = || unsafe { let f: HWND = GetForegroundWindow(); f == w.h || GetAncestor(f, GA_ROOTOWNER) == w.h };
        if !front() {
            let _ = window::act("switch", Some(&format!("#{}", w.h.0 as isize)));
            if !front() {
                return Err(format!("Windows no ha aplicado el cambio a «{}».", w.title));
            }
            sleep(Duration::from_millis(200));
        }
        // Just before each key: the user, or a notice, may have taken the keyboard to another window.
        let still = || if front() { Ok(()) } else { Err(String::from(LOST)) };
        let secret = || unsafe { automation()?.GetFocusedElement().and_then(|e| e.CurrentIsPassword()) }.map_or(Ok(()), |b| if b.as_bool() { Err(String::from(NO_PASSWORDS)) } else { Ok(()) });
        let done = match action {
            "pulsar" | "doble clic" | "clic derecho" => {
                let steps: Vec<_> = target.split(" > ").map(str::trim).collect();
                let mut last = String::new();
                for (i, step) in steps.iter().enumerate() {
                    if i > 0 {
                        sleep(Duration::from_millis(400)); // a menu takes a moment to open
                    }
                    let e = pick(&read(&w)?, |e| e.label.clone(), step, &format!("No encuentro «{step}» en «{}».", w.title))?;
                    let end = i + 1 == steps.len();
                    click(&w, e.x, e.y, end && action == "clic derecho", if end && action == "doble clic" { 2 } else { 1 })?;
                    last = e.label;
                }
                format!("He pulsado «{last}» en «{}».", w.title)
            }
            "escribir" => {
                let mut moved = true;
                for c in target.replace("\r\n", "\n").encode_utf16() {
                    if std::mem::take(&mut moved) {
                        secret()?;
                    }
                    still()?;
                    match c {
                        // These may go on to another field.
                        0x0A | 0x09 => {
                            press(&[if c == 0x0A { 0x0D } else { 0x09 }])?;
                            sleep(Duration::from_millis(100));
                            moved = true;
                        }
                        _ => send(&[key(0, c, KEYEVENTF_UNICODE), key(0, c, KEYEVENTF_UNICODE | KEYEVENTF_KEYUP)])?,
                    }
                }
                format!("He escrito el texto en «{}».", w.title)
            }
            "tecla" => {
                let codes = keys(target)?;
                if writes(&codes) {
                    secret()?;
                }
                still()?;
                press(&codes)?;
                format!("He pulsado {target} en «{}».", w.title)
            }
            "subir" | "bajar" => {
                let mut r = RECT::default();
                unsafe { GetWindowRect(w.h, &mut r) }.map_err(|e| e.message())?;
                point(&w, (r.left + r.right) / 2, (r.top + r.bottom) / 2)?;
                send(&[mouse(MOUSEEVENTF_WHEEL, if action == "subir" { 600 } else { -600 })])?;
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
        use windows::{Win32::Foundation::{LPARAM, LRESULT, WPARAM}, core::w};

        #[test]
        fn reconoce_la_consola_de_otro_programa() {
            unsafe extern "system" fn nothing(h: HWND, m: u32, a: WPARAM, b: LPARAM) -> LRESULT {
                unsafe { DefWindowProcW(h, m, a, b) }
            }
            let class = w!("ConsoleWindowClass");
            unsafe { RegisterClassW(&WNDCLASSW { lpfnWndProc: Some(nothing), lpszClassName: class, ..Default::default() }) };
            let hidden = |class| unsafe { CreateWindowExW(WINDOW_EX_STYLE(0), class, w!("Python"), WS_OVERLAPPEDWINDOW, 0, 0, 90, 90, None, None, None, None) }.unwrap();
            assert!(console(hidden(class)) && !console(hidden(w!("#32770"))));
        }

        /// Real controls of Windows, read and used as a person would.
        #[test]
        fn lee_pulsa_y_escribe() {
            let (tell, told) = std::sync::mpsc::channel();
            std::thread::spawn(move || unsafe {
                let window = CreateWindowExW(WINDOW_EX_STYLE(0), w!("#32770"), w!("Prueba de manejo"), WS_OVERLAPPEDWINDOW | WS_VISIBLE, 80, 80, 420, 300, None, None, None, None).unwrap();
                let child = |class, name, style: i32, y| CreateWindowExW(WINDOW_EX_STYLE(0), class, name, WS_CHILD | WS_VISIBLE | WS_TABSTOP | WINDOW_STYLE(style as u32), 20, y, 300, 30, Some(window), None, None, None).unwrap();
                let check = child(w!("BUTTON"), w!("Recordar señal"), BS_AUTOCHECKBOX, 20);
                let field = child(w!("EDIT"), w!(""), 0, 70);
                let secret = child(w!("EDIT"), w!(""), ES_PASSWORD, 120);
                tell.send([window, check, field, secret].map(|h| h.0 as isize)).unwrap();
                let mut m = MSG::default();
                while GetMessageW(&mut m, None, 0, 0).as_bool() {
                    let _ = TranslateMessage(&m);
                    DispatchMessageW(&m);
                }
            });
            let [window, check, field, secret] = told.recv().unwrap();
            sleep(Duration::from_millis(500));
            let id = format!("#{window}");
            // Wine does not find the controls inside a window, so there the names can only be read without failing.
            let wine = unsafe { windows::Win32::System::LibraryLoader::GetProcAddress(windows::Win32::System::LibraryLoader::GetModuleHandleW(w!("ntdll.dll")).unwrap(), windows::core::s!("wine_get_version")) }.is_some();
            let seen = look(Some(&id)).unwrap().elements;
            assert!(wine || seen.iter().any(|e| e.label == "Recordar señal" && e.kind == "casilla"), "{seen:?}");
            let enter = |h: isize| {
                let mut r = RECT::default();
                unsafe { GetWindowRect(HWND(h as _), &mut r) }.unwrap();
                click(&choose("find", Some(&id)).unwrap(), r.left + 20, r.top + 10, false, 1).unwrap();
                sleep(Duration::from_millis(300));
            };

            let message = |h: isize, m, a, b| unsafe { SendMessageW(HWND(h as _), m, Some(WPARAM(a)), Some(LPARAM(b))) }.0;
            if wine {
                enter(check);
            } else {
                assert_eq!(act("pulsar", "recordar senal", Some(&id)).unwrap(), "He pulsado «Recordar señal» en «Prueba de manejo».");
            }
            assert_eq!(message(check, BM_GETCHECK, 0, 0), 1);
            assert!(act("pulsar", "no está", Some(&id)).unwrap_err().contains("No encuentro"));

            let text = |h: isize| { let mut t = [0u16; 100]; let n = message(h, WM_GETTEXT, t.len(), t.as_mut_ptr() as isize); String::from_utf16_lossy(&t[..n as usize]) };
            enter(field);
            act("escribir", "Ñandú: 5 €", Some(&id)).unwrap();
            assert_eq!(text(field), "Ñandú: 5 €");
            act("tecla", "retroceso", Some(&id)).unwrap();
            assert_eq!(text(field), "Ñandú: 5 ");
            if !wine { // nor which fields are for passwords
                enter(secret);
                assert!(act("escribir", "1234", Some(&id)).unwrap_err().contains("contraseña"));
                assert_eq!(text(secret), "");
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn cada_nombre_señala_uno_solo() {
        let e = |label: &str, kind, x| Element { label: label.into(), kind, x, y: 0, id: 0 };
        let names: Vec<_> = tidy(vec![e("Guardar", "botón", 1), e("Guardar", "texto", 2), e("Borrar", "botón", 3), e("Hola", "texto", 4), e("Borrar", "botón", 5), e("Hola", "texto", 6), e("Borrar", "elemento", 5)])
            .into_iter().map(|e| (e.label, e.x)).collect();
        assert_eq!(names, [("Guardar".into(), 1), ("Borrar (1)".into(), 3), ("Hola".into(), 4), ("Borrar (2)".into(), 5)]);
    }
    #[test]
    fn entiende_las_teclas() {
        assert_eq!(keys("Ctrl+Mayús+S").unwrap(), [0x11, 0x10, 0x53]);
        assert_eq!((keys("alt + F4").unwrap(), keys("av pag").unwrap(), keys("5").unwrap()), (vec![0x12, 0x73], vec![0x22], vec![0x35]));
        assert_eq!(["a", "mayus+5", "espacio", "ctrl+v", "tab", "enter", "f5"].map(|k| writes(&keys(k).unwrap())), [true, true, true, false, false, false, false]);
        assert!(keys("win+r").unwrap_err().contains("Windows") && keys("ctrl+").is_err() && keys("f25").is_err() && keys("ñ").is_err());
    }
}
