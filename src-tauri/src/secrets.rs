//! Keys, in the Windows Credential Manager or in the keyring of the Linux session. Each one remembers the only server it may be sent to.
use crate::desktop::Res;
use serde::{Deserialize, Serialize};

#[derive(Clone, Serialize, Deserialize)]
pub struct Secret {
    /// A server name, or for AI providers the whole origin: the same machine without encryption is another place.
    pub host: String,
    pub value: String,
}

fn entry(id: &str) -> Res<keyring::Entry> {
    keyring::Entry::new("com.choicezero.jarvis", id).map_err(|e| format!("No puedo usar el almacén de claves del sistema: {e}"))
}
/// None if there is no such key, which is not the same as not being able to read it.
pub fn get(id: &str) -> Res<Option<Secret>> {
    match entry(id)?.get_password() {
        Ok(text) => Ok(serde_json::from_str(&text).ok()),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(e) => Err(format!("No puedo usar el almacén de claves del sistema: {e}")),
    }
}
pub fn set(id: &str, secret: Option<Secret>) -> Res<()> {
    let e = entry(id)?;
    match secret {
        Some(s) => e.set_password(&serde_json::to_string(&s).unwrap()),
        None => e.delete_credential().or_else(|e| if matches!(e, keyring::Error::NoEntry) { Ok(()) } else { Err(e) }),
    }.map_err(|e| format!("No he podido guardar la clave: {e}"))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    #[cfg_attr(not(windows), ignore = "needs an open keyring, and writes in it")]
    fn guarda_y_borra() {
        set("prueba", Some(Secret { host: "h".into(), value: "ñ".into() })).unwrap();
        assert_eq!(get("prueba").unwrap().unwrap().value, "ñ");
        set("prueba", None).unwrap();
        set("prueba", None).unwrap();
        assert!(get("prueba").unwrap().is_none());
    }
}
