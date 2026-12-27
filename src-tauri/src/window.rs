//! The windows on the desktop.
use crate::desktop::Res;

#[cfg(not(windows))]
pub fn act(_: &str, _: Option<&str>) -> Res {
    Err("La gestión de ventanas solo funciona en Windows.".into())
}
#[cfg(not(windows))]
pub fn find(_: Option<&str>) -> Res<(String, String)> {
    Err("La gestión de ventanas solo funciona en Windows.".into())
}
#[cfg(not(windows))]
pub fn list() -> Res<Vec<Window>> {
    Err("La gestión de ventanas solo funciona en Windows.".into())
}
#[cfg(not(windows))]
pub fn before() -> Before {
    Before::default()
}
#[cfg(not(windows))]
pub fn opened(_: &Before) -> Option<Window> {
    None
}
#[cfg(not(windows))]
pub fn dock(_: &str, _: isize, _: Option<Place>) -> Res<()> {
    Err("La gestión de ventanas solo funciona en Windows.".into())
}
#[cfg(windows)]
pub use real::{Win, act, before, choose, dock, find, list, opened, popups};

/// What there was just before opening something, to recognise what appears.
#[derive(Clone, Default)]
#[cfg_attr(not(windows), allow(dead_code))]
pub struct Before { all: Vec<isize>, front: isize }
/// Pixels of the screen: left, top, width and height.
pub type Place = [i32; 4];

#[derive(serde::Serialize)]
pub struct Window { id: String, title: String, app: String }

#[cfg(windows)]
mod real {
    use super::*;
    use crate::text::fold;
    use std::{sync::Mutex, thread::sleep, time::{Duration, Instant}};
    use windows::{
        Win32::{
            Foundation::{CloseHandle, HWND, LPARAM, RECT, WPARAM},
            Graphics::Dwm::{DWMWA_CLOAKED, DWMWA_EXTENDED_FRAME_BOUNDS, DwmGetWindowAttribute},
            System::Threading::{OpenProcess, PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION, QueryFullProcessImageNameW},
            UI::WindowsAndMessaging::*,
        },
        core::{BOOL, PWSTR},
    };

    #[derive(Clone)]
    pub struct Win { pub h: HWND, pub title: String, pub app: String, pub pid: u32 }

    fn app(pid: u32) -> String {
        let mut name = [0u16; 512];
        let mut len = name.len() as u32;
        unsafe {
            let Ok(process) = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid) else { return String::new() };
            let read = QueryFullProcessImageNameW(process, PROCESS_NAME_WIN32, PWSTR(name.as_mut_ptr()), &mut len);
            let _ = CloseHandle(process);
            if read.is_err() {
                return String::new();
            }
        }
        let path = String::from_utf16_lossy(&name[..len as usize]);
        path.rsplit('\\').next().unwrap_or("").trim_end_matches(".exe").into()
    }

    unsafe extern "system" fn each(h: HWND, list: LPARAM) -> BOOL {
        // SAFETY: `list` is the vector below, alive for the whole enumeration.
        unsafe { (*(list.0 as *mut Vec<HWND>)).push(h) };
        true.into()
    }

    fn handles() -> Vec<HWND> {
        let mut handles: Vec<HWND> = Vec::new();
        let _ = unsafe { EnumWindows(Some(each), LPARAM(&raw mut handles as isize)) };
        handles
    }
    /// The menus and lists the program of that window has open, which are windows of their own.
    pub fn popups(w: &Win) -> Vec<HWND> {
        let list = all();
        handles().into_iter().filter(|h| unsafe {
            let mut pid = 0;
            GetWindowThreadProcessId(*h, Some(&mut pid));
            pid == w.pid && IsWindowVisible(*h).as_bool() && !list.iter().any(|o| o.h == *h)
        }).collect()
    }

    /// Top to bottom, only what the user would see in Alt+Tab.
    fn all() -> Vec<Win> {
        handles().into_iter().filter_map(|h| unsafe {
            if !IsWindowVisible(h).as_bool() || GetWindow(h, GW_OWNER).is_ok_and(|o| !o.is_invalid())
                || GetWindowLongW(h, GWL_EXSTYLE) as u32 & WS_EX_TOOLWINDOW.0 != 0 {
                return None;
            }
            let mut cloaked = 0u32;
            let _ = DwmGetWindowAttribute(h, DWMWA_CLOAKED, (&raw mut cloaked).cast(), 4);
            let mut text = [0u16; 300];
            let len = GetWindowTextW(h, &mut text) as usize;
            let title = String::from_utf16_lossy(&text[..len]);
            if cloaked != 0 || title.is_empty() || title == "Program Manager" {
                return None;
            }
            let mut pid = 0;
            GetWindowThreadProcessId(h, Some(&mut pid));
            Some(Win { h, title, app: app(pid), pid })
        }).collect()
    }

    /// For the desktop panel, which acts on each one by its id.
    pub fn list() -> Res<Vec<Window>> {
        Ok(all().into_iter().filter(|w| w.pid != std::process::id()).map(|w| Window { id: format!("#{}", w.h.0 as isize), title: w.title, app: w.app }).collect())
    }

    /// "The window" is the one in front, never JARVIS itself, which may have just taken the focus.
    pub fn choose(action: &str, title: Option<&str>) -> Res<Win> {
        let me = std::process::id();
        let list = all();
        let found = match title {
            Some(t) if t.starts_with('#') => list.iter().find(|w| format!("#{}", w.h.0 as isize) == t),
            Some(t) => {
                let t = fold(t);
                list.iter().find(|w| w.pid != me && (fold(&w.title).contains(&t) || fold(&w.app).contains(&t)))
            }
            None => {
                let open: Vec<_> = list.iter().filter(|w| w.pid != me && !unsafe { IsIconic(w.h) }.as_bool()).collect();
                let front = unsafe { GetForegroundWindow() };
                let skip = usize::from(action == "switch" && open.len() > 1 && open[0].h == front);
                open.get(skip).copied()
            }
        };
        found.cloned().ok_or_else(|| title.map_or("No hay ninguna ventana abierta.".into(), |t| format!("No encuentro ninguna ventana «{t}».")))
    }

    /// Pins the window a question refers to, so focus changes while answering cannot redirect the action.
    pub fn find(title: Option<&str>) -> Res<(String, String)> {
        let w = choose("find", title)?;
        Ok((format!("#{}", w.h.0 as isize), w.title))
    }

    pub fn before() -> Before {
        Before { all: all().iter().map(|w| w.h.0 as isize).collect(), front: unsafe { GetForegroundWindow() }.0 as isize }
    }

    /// The window that whatever was just opened has shown, or none if nothing suitable appears in ten seconds.
    pub fn opened(before: &Before) -> Option<Window> {
        // One search at a time, and each window for one alone: two programs opened together must not be taken for the same.
        static FOUND: Mutex<Vec<isize>> = Mutex::new(Vec::new());
        let mut taken = FOUND.lock().unwrap();
        let (me, start) = (std::process::id(), Instant::now());
        // Without a border to resize it is a notice, a menu or a loading screen.
        let fits = |w: &&Win| w.pid != me && unsafe { GetWindowLongW(w.h, GWL_STYLE) as u32 & WS_THICKFRAME.0 != 0 && !IsIconic(w.h).as_bool() };
        while start.elapsed() < Duration::from_secs(10) {
            let list = all();
            let front = unsafe { GetForegroundWindow() }.0 as isize;
            let found = list.iter().filter(fits).find(|w| !before.all.contains(&(w.h.0 as isize)) && !taken.contains(&(w.h.0 as isize)))
                // A program that was already open only comes to the front, as a browser does with a new tab.
                .or_else(|| list.iter().filter(fits).find(|w| w.h.0 as isize == front && front != before.front && start.elapsed() > Duration::from_secs(1)));
            if let Some(w) = found {
                sleep(Duration::from_millis(400)); // many go first to where they were the last time
                taken.push(w.h.0 as isize);
                return Some(Window { id: format!("#{}", w.h.0 as isize), title: w.title.clone(), app: w.app.clone() });
            }
            sleep(Duration::from_millis(150));
        }
        None
    }

    /// Puts a window exactly there, with `main` right behind. Without a place, it goes behind `main`.
    pub fn dock(id: &str, main: isize, place: Option<Place>) -> Res<()> {
        let gone = || format!("No encuentro ninguna ventana «{id}».");
        let h = HWND(id.strip_prefix('#').and_then(|n| n.parse::<isize>().ok()).ok_or_else(gone)? as _);
        let main = HWND(main as _);
        // Whoever calls is the thread that draws JARVIS: nothing here may wait for another program.
        let keep = SWP_NOACTIVATE | SWP_ASYNCWINDOWPOS;
        unsafe {
            if h == main || !IsWindow(Some(h)).as_bool() || IsHungAppWindow(h).as_bool() {
                return Err(gone());
            }
            let Some([x, y, width, height]) = place else {
                let focused = GetForegroundWindow() == h;
                let _ = SetWindowPos(h, Some(main), 0, 0, 0, 0, keep | SWP_NOMOVE | SWP_NOSIZE);
                if focused {
                    SwitchToThisWindow(main, true); // what is typed must not reach a window that cannot be seen
                }
                return Ok(());
            };
            if IsIconic(h).as_bool() || IsZoomed(h).as_bool() {
                let _ = ShowWindowAsync(h, SW_SHOWNOACTIVATE);
            }
            // The real edges include some invisible pixels around the visible ones.
            let (mut real, mut seen) = (RECT::default(), RECT::default());
            let known = GetWindowRect(h, &mut real).is_ok() && DwmGetWindowAttribute(h, DWMWA_EXTENDED_FRAME_BOUNDS, (&raw mut seen).cast(), size_of::<RECT>() as u32).is_ok();
            let (left, top, right, bottom) = if known { (seen.left - real.left, seen.top - real.top, real.right - seen.right, real.bottom - seen.bottom) } else { (0, 0, 0, 0) };
            // Refused for programs running as administrator: those stay where they are.
            SetWindowPos(h, Some(HWND_TOP), x - left, y - top, width + left + right, height + top + bottom, keep).map_err(|_| gone())?;
            let _ = SetWindowPos(main, Some(h), 0, 0, 0, 0, keep | SWP_NOMOVE | SWP_NOSIZE);
        }
        Ok(())
    }

    pub fn act(action: &str, title: Option<&str>) -> Res {
        if action == "list" {
            let names: Vec<_> = list()?.into_iter().map(|w| format!("{} ({})", w.title, w.app)).collect();
            return Ok(if names.is_empty() { "No hay ventanas abiertas.".into() } else { format!("Hay {} ventanas abiertas.\n{}", names.len(), names.join("\n")) });
        }
        let w = choose(action, title)?;
        let wait = |done: &dyn Fn() -> bool| (0..20).any(|_| done() || { sleep(Duration::from_millis(100)); false });
        let (ok, verb) = unsafe {
            match action {
                "minimize" => {
                    let _ = ShowWindow(w.h, SW_MINIMIZE);
                    (wait(&|| IsIconic(w.h).as_bool()), "He minimizado")
                }
                "maximize" => {
                    let _ = ShowWindow(w.h, SW_MAXIMIZE);
                    (wait(&|| IsZoomed(w.h).as_bool()), "He maximizado")
                }
                "switch" => {
                    if IsIconic(w.h).as_bool() {
                        let _ = ShowWindow(w.h, SW_RESTORE);
                    }
                    SwitchToThisWindow(w.h, true);
                    (wait(&|| GetForegroundWindow() == w.h), "He cambiado a")
                }
                "close" => {
                    let _ = PostMessageW(Some(w.h), WM_CLOSE, WPARAM(0), LPARAM(0));
                    (wait(&|| !IsWindow(Some(w.h)).as_bool()), "He cerrado")
                }
                _ => return Err("No conozco esa acción de ventana.".into()),
            }
        };
        match (ok, action) {
            (true, _) => Ok(format!("{verb} «{}».", w.title)),
            (_, "close") => Err(format!("«{}» no se ha cerrado. Puede que esté preguntando si quieres guardar.", w.title)),
            _ => Err(format!("Windows no ha aplicado el cambio a «{}».", w.title)),
        }
    }

    #[cfg(test)]
    mod tests {
        use super::*;

        /// Makes a real window and handles it as the user would.
        #[test]
        fn encuentra_minimiza_maximiza_cambia_y_cierra() {
            use windows::core::w;
            let window = std::thread::spawn(|| unsafe {
                CreateWindowExW(WINDOW_EX_STYLE(0), w!("STATIC"), w!("Prueba Ñandú"), WS_OVERLAPPEDWINDOW | WS_VISIBLE, 50, 50, 400, 300, None, None, None, None).unwrap();
                let mut m = MSG::default();
                for _ in 0..600 {
                    while PeekMessageW(&mut m, None, 0, 0, PM_REMOVE).as_bool() {
                        DispatchMessageW(&m);
                    }
                    sleep(Duration::from_millis(20));
                }
            });
            sleep(Duration::from_millis(500));
            // The test window belongs to this very process, which `act` leaves out on purpose, so it goes by its id.
            let w = all().into_iter().find(|w| w.title == "Prueba Ñandú").expect("la ventana no aparece");
            assert!(w.app.contains("jarvis"), "{}", w.app);
            let id = format!("#{}", w.h.0 as isize);
            assert_eq!(act("minimize", Some(&id)).unwrap(), "He minimizado «Prueba Ñandú».");
            assert_eq!(act("maximize", Some(&id)).unwrap(), "He maximizado «Prueba Ñandú».");
            assert_eq!(act("switch", Some(&id)).unwrap(), "He cambiado a «Prueba Ñandú».");
            assert_eq!(act("close", Some(&id)).unwrap(), "He cerrado «Prueba Ñandú».");
            assert!(act("minimize", Some("prueba nandu")).unwrap_err().contains("No encuentro"));
            drop(window);
        }

        /// Another program's window, as when the user asks for one.
        #[test]
        fn reconoce_la_que_se_abre_y_la_coloca() {
            let start = before();
            let mut notepad = std::process::Command::new("notepad.exe").spawn().unwrap();
            let w = opened(&start).expect("no la reconoce");
            assert!(w.app.to_lowercase().contains("notepad"), "{}", w.app);
            let h = HWND(w.id[1..].parse::<isize>().unwrap() as _);
            let at = || { let mut r = RECT::default(); unsafe { GetWindowRect(h, &mut r) }.unwrap(); (r.left, r.top, r.right - r.left, r.bottom - r.top) };
            dock(&w.id, 0, Some([120, 90, 640, 420])).unwrap();
            assert!((0..30).any(|_| { sleep(Duration::from_millis(100)); let (x, y, width, height) = at(); (x - 120).abs() < 12 && (y - 90).abs() < 12 && (width - 640).abs() < 24 && (height - 420).abs() < 24 }), "{:?}", at());
            act("close", Some(&w.id)).unwrap();
            assert!(dock(&w.id, 0, None).is_err());
            let _ = notepad.kill();
        }
    }
}
