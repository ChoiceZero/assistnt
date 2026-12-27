//! Keys, in the Windows Credential Manager. Each one remembers the only server it may be sent to.
use crate::desktop::Res;
use serde::{Deserialize, Serialize};

#[derive(Serialize, Deserialize)]
pub struct Secret {
    /// A server name, or for AI providers the whole origin: the same machine without encryption is another place.
    pub host: String,
    pub value: String,
}

#[cfg(windows)]
fn entry(id: &str) -> Res<keyring::Entry> {
    keyring::Entry::new("com.choicezero.jarvis", id).map_err(|e| format!("No puedo usar el almacén de Windows: {e}"))
}
#[cfg(windows)]
pub fn get(id: &str) -> Option<Secret> {
    serde_json::from_str(&entry(id).ok()?.get_password().ok()?).ok()
}
#[cfg(windows)]
pub fn set(id: &str, secret: Option<Secret>) -> Res<()> {
    let e = entry(id)?;
    match secret {
        Some(s) => e.set_password(&serde_json::to_string(&s).unwrap()),
        None => e.delete_credential().or_else(|e| if matches!(e, keyring::Error::NoEntry) { Ok(()) } else { Err(e) }),
    }.map_err(|e| format!("No he podido guardar la clave: {e}"))
}

#[cfg(not(windows))]
pub fn get(_: &str) -> Option<Secret> {
    None
}
#[cfg(not(windows))]
pub fn set(_: &str, _: Option<Secret>) -> Res<()> {
    Err("Este sistema no permite cifrar la clave, así que no la guardo.".into())
}

#[cfg(all(test, windows))]
mod tests {
    use super::*;
    #[test]
    fn guarda_y_borra() {
        set("prueba", Some(Secret { host: "h".into(), value: "ñ".into() })).unwrap();
        assert_eq!(get("prueba").unwrap().value, "ñ");
        set("prueba", None).unwrap();
        set("prueba", None).unwrap();
        assert!(get("prueba").is_none());
    }
}
