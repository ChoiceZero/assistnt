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
#[cfg(windows)]
pub use real::{act, find, list};

#[derive(serde::Serialize)]
pub struct Window { id: String, title: String, app: String }

#[cfg(windows)]
mod real {
    use super::*;
    use crate::text::fold;
    use std::{thread::sleep, time::Duration};
    use windows::{
        Win32::{
            Foundation::{CloseHandle, HWND, LPARAM, WPARAM},
            Graphics::Dwm::{DWMWA_CLOAKED, DwmGetWindowAttribute},
            System::Threading::{OpenProcess, PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION, QueryFullProcessImageNameW},
            UI::WindowsAndMessaging::*,
        },
        core::{BOOL, PWSTR},
    };

    #[derive(Clone)]
    struct Win { h: HWND, title: String, app: String, pid: u32 }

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

    /// Top to bottom, only what the user would see in Alt+Tab.
    fn all() -> Vec<Win> {
        let mut handles: Vec<HWND> = Vec::new();
        let _ = unsafe { EnumWindows(Some(each), LPARAM(&raw mut handles as isize)) };
        handles.into_iter().filter_map(|h| unsafe {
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
    fn choose(action: &str, title: Option<&str>) -> Res<Win> {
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
    }
}
