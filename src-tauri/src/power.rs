//! Turning this computer off, and the like. jarvis-cli shares this file.
use crate::{desktop::Res, process::{command, which}};
#[cfg(windows)]
use windows::Win32::{
    Foundation::{LPARAM, WPARAM},
    System::{Power::{GetPwrCapabilities, SYSTEM_POWER_CAPABILITIES, SetSuspendState}, Shutdown::LockWorkStation},
    UI::WindowsAndMessaging::{HWND_BROADCAST, PostMessageW, SC_MONITORPOWER, WM_SYSCOMMAND},
};

const NO_SLEEP: &str = "Este ordenador no permite suspenderse.";
const NO_HIBERNATION: &str = "La hibernación está desactivada en este ordenador.";

/// The program that does it, and its arguments. Nothing for what Windows only does through its own functions.
fn order(action: &str) -> Option<(&'static str, Vec<String>)> {
    let (program, args): (_, &[&str]) = match (action, cfg!(windows)) {
        // Never /f, nor a delay, which implies it: each program can still ask whether to save.
        ("apagar", true) => ("shutdown", &["/s", "/t", "0"]),
        ("reiniciar", true) => ("shutdown", &["/r", "/t", "0"]),
        ("cerrar sesion", true) => ("shutdown", &["/l"]),
        ("apagar", false) => ("systemctl", &["poweroff"]),
        ("reiniciar", false) => ("systemctl", &["reboot"]),
        ("suspender", false) => ("systemctl", &["suspend"]),
        ("hibernar", false) => ("systemctl", &["hibernate"]),
        ("bloquear", false) => ("loginctl", &["lock-session"]),
        ("cerrar sesion", false) => return Some(("loginctl", vec!["terminate-session".into(), std::env::var("XDG_SESSION_ID").ok()?])),
        _ => return None,
    };
    Some((program, args.iter().map(|a| a.to_string()).collect()))
}

#[cfg(windows)]
fn abilities() -> SYSTEM_POWER_CAPABILITIES {
    let mut found = SYSTEM_POWER_CAPABILITIES::default();
    unsafe { GetPwrCapabilities(&mut found) };
    found
}

/// Whether this computer can, before telling anybody that it is about to happen.
pub fn check(action: &str) -> Res<()> {
    #[cfg(windows)]
    let (sleeps, hibernates) = { let a = abilities(); (a.SystemS1 || a.SystemS2 || a.SystemS3 || a.AoAc, a.HiberFilePresent) };
    #[cfg(not(windows))]
    let (sleeps, hibernates) = { let states = std::fs::read_to_string("/sys/power/state").unwrap_or_default(); (states.contains("mem") || states.contains("freeze"), states.contains("disk")) };
    match action {
        "suspender" if !sleeps => return Err(NO_SLEEP.into()),
        "hibernar" if !hibernates => return Err(NO_HIBERNATION.into()),
        "suspender" | "hibernar" | "bloquear" if cfg!(windows) => return Ok(()),
        _ => {}
    }
    let (program, _) = order(action).ok_or("Este ordenador no sabe hacer eso.")?;
    which(program).map(drop).ok_or_else(|| format!("Falta el programa {program} en este ordenador."))
}

pub fn act(action: &str) -> Res<()> {
    check(action)?;
    if let Some((program, args)) = order(action) {
        let out = command(&which(program).unwrap()).args(args).output().map_err(|e| e.to_string())?;
        return if out.status.success() { Ok(()) } else { Err(format!("El ordenador no ha obedecido: {}", String::from_utf8_lossy(&out.stderr).trim())) };
    }
    #[cfg(windows)]
    unsafe {
        let a = abilities();
        let done = match action {
            "bloquear" => LockWorkStation().is_ok(),
            // Many laptops have no other sleep than the one that starts when the screen turns off.
            "suspender" if !(a.SystemS1 || a.SystemS2 || a.SystemS3) => PostMessageW(Some(HWND_BROADCAST), WM_SYSCOMMAND, WPARAM(SC_MONITORPOWER as usize), LPARAM(2)).is_ok(),
            _ => SetSuspendState(action == "hibernar", false, false),
        };
        if !done {
            return Err(format!("El ordenador no ha obedecido: {}", windows::core::Error::from_thread().message()));
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    /// Only what would be run: nothing here may turn off the computer of whoever runs the tests.
    #[test]
    fn apaga_sin_forzar_a_los_programas() {
        for action in ["apagar", "reiniciar", "cerrar sesion"] {
            if let Some((_, args)) = order(action) {
                assert!(!args.iter().any(|a| a == "/f") && args.iter().position(|a| a == "/t").is_none_or(|i| args[i + 1] == "0"), "{action} {args:?}");
            }
        }
        assert!(order("formatear").is_none() && check("formatear").is_err());
    }
}
