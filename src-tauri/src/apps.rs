//! The programs installed on the computer: finding and opening them, and the package managers that install them.
use crate::{desktop::{self, Res}, process::{Stop, command, plain, run, tail, which}, text::fold};
use serde::Serialize;
use std::{ffi::OsString, time::Duration};

pub struct App { pub name: String, target: OsString }

/// By name, without repeating any.
pub fn list() -> Vec<App> {
    let mut all = found();
    all.sort_by_cached_key(|a| fold(&a.name));
    all.dedup_by_key(|a| fold(&a.name));
    all
}

/// Only a program of the list, by its whole name and without arguments.
pub fn open(name: &str) -> Option<Res> {
    let app = list().into_iter().find(|a| fold(&a.name) == fold(name))?;
    Some(desktop::launch(&app.target).map(|_| format!("He abierto {}.", app.name)))
}

/// What the Start menu shows, also the programs of the Microsoft Store.
#[cfg(windows)]
fn found() -> Vec<App> {
    use windows::{
        Win32::{
            System::Com::{COINIT_APARTMENTTHREADED, CoInitializeEx, CoTaskMemFree, CoUninitialize},
            UI::Shell::{BHID_EnumItems, IEnumShellItems, IShellItem, SHCreateItemFromParsingName, SIGDN, SIGDN_NORMALDISPLAY, SIGDN_PARENTRELATIVEPARSING},
        },
        core::w,
    };
    fn text(item: &IShellItem, kind: SIGDN) -> Option<String> { unsafe {
        let raw = item.GetDisplayName(kind).ok()?;
        let text = raw.to_string().ok();
        CoTaskMemFree(Some(raw.0 as _));
        text
    } }
    let all = || -> windows::core::Result<Vec<App>> {
        let mut all = vec![];
        unsafe {
            let folder: IShellItem = SHCreateItemFromParsingName(w!("shell:AppsFolder"), None)?;
            let items: IEnumShellItems = folder.BindToHandler(None, &BHID_EnumItems)?;
            loop {
                let mut one = [None];
                items.Next(&mut one, None)?;
                let [Some(item)] = one else { break };
                if let (Some(name), Some(id)) = (text(&item, SIGDN_NORMALDISPLAY), text(&item, SIGDN_PARENTRELATIVEPARSING)) {
                    all.push(App { name, target: format!("shell:AppsFolder\\{id}").into() });
                }
            }
        }
        Ok(all)
    };
    // On a thread of its own: this kind has to answer the messages of the others, and one left idle would hold up the window.
    std::thread::spawn(move || unsafe {
        let ready = CoInitializeEx(None, COINIT_APARTMENTTHREADED).is_ok();
        let found = all().unwrap_or_default();
        if ready { CoUninitialize() }
        found
    }).join().unwrap_or_default()
}

/// What the menu of the desktop shows. The first folder that has an entry decides about it, also to hide it.
#[cfg(not(windows))]
fn found() -> Vec<App> {
    use std::{collections::HashSet, fs};
    let var = |name: &str| std::env::var(name).ok().filter(|v| !v.is_empty());
    let locale = var("LC_ALL").or_else(|| var("LC_MESSAGES")).or_else(|| var("LANG")).unwrap_or_default();
    let desktops = var("XDG_CURRENT_DESKTOP").unwrap_or_default();
    let (mut seen, mut all) = (HashSet::new(), vec![]);
    for (id, file) in desktop::entries() {
        if let (true, Some(name)) = (seen.insert(id), fs::read_to_string(&file).ok().and_then(|text| shown(&text, &locale, &desktops))) {
            all.push(App { name, target: file.into() });
        }
    }
    all
}

/// What the windows of that program are called, which may be nothing like its name in the menu.
#[cfg(not(windows))]
pub fn class(name: &str) -> Option<String> {
    let file = std::path::PathBuf::from(list().into_iter().find(|a| fold(&a.name) == fold(name))?.target);
    let text = std::fs::read_to_string(&file).ok()?;
    let own = text.lines().find_map(|line| line.strip_prefix("StartupWMClass=")).map(|c| c.trim().to_string());
    own.filter(|c| !c.is_empty()).or_else(|| Some(file.file_stem()?.to_string_lossy().into_owned()))
}

/// The name of an entry in that language, if this desktop shows it.
#[cfg(not(windows))]
fn shown(entry: &str, locale: &str, desktops: &str) -> Option<String> {
    let main = entry.split("\n[").find_map(|group| group.trim_start_matches('[').strip_prefix("Desktop Entry]"))?;
    let get = |key: &str| main.lines().find_map(|line| line.split_once('=').filter(|(k, _)| k.trim_end() == key).map(|(_, v)| v.trim()));
    let here = |key: &str| get(key).map(|list| list.split(';').any(|d| !d.is_empty() && desktops.split(':').any(|own| own.eq_ignore_ascii_case(d))));
    if get("Type") != Some("Application") || get("NoDisplay") == Some("true") || get("Hidden") == Some("true") || here("OnlyShowIn") == Some(false) || here("NotShowIn") == Some(true)
        || get("TryExec").is_some_and(|p| which(p).is_none()) {
        return None;
    }
    let region = locale.split(['.', '@']).next()?;
    let language = region.split('_').next()?;
    get(&format!("Name[{region}]")).or_else(|| get(&format!("Name[{language}]"))).or_else(|| get("Name")).map(String::from)
}

/// Its commands, by the words of `apps_manage`. The name goes last.
struct Manager { id: &'static str, actions: &'static [(&'static str, &'static [&'static str])] }
/// The question JARVIS asks before installing says that the terms of the program are accepted.
const MANAGERS: &[Manager] = &[
    Manager { id: "winget", actions: &[
        ("buscar", &["search", "--source", "winget", "--disable-interactivity", "--accept-source-agreements", "--query"]),
        ("instalar", &["install", "--source", "winget", "--silent", "--disable-interactivity", "--accept-source-agreements", "--accept-package-agreements", "--exact", "--id"]),
        ("actualizar", &["upgrade", "--source", "winget", "--silent", "--disable-interactivity", "--accept-source-agreements", "--accept-package-agreements", "--exact", "--id"]),
        ("quitar", &["uninstall", "--silent", "--disable-interactivity", "--accept-source-agreements", "--exact", "--id"]),
        ("novedades", &["upgrade", "--source", "winget", "--disable-interactivity", "--accept-source-agreements"]),
    ] },
    Manager { id: "flatpak", actions: &[
        ("buscar", &["search", "--columns=application,name,description"]), ("instalar", &["install", "-y", "--noninteractive"]), ("actualizar", &["update", "-y", "--noninteractive"]),
        ("quitar", &["uninstall", "-y", "--noninteractive"]), ("novedades", &["remote-ls", "--updates", "--app", "--columns=application,name,version"]),
    ] },
    Manager { id: "snap", actions: &[("buscar", &["find"]), ("instalar", &["install"]), ("actualizar", &["refresh"]), ("quitar", &["remove"]), ("novedades", &["refresh", "--list"])] },
];

pub fn sources() -> Vec<&'static str> {
    MANAGERS.iter().filter(|m| which(m.id).is_some()).map(|m| m.id).collect()
}

#[derive(Serialize)]
struct Found { apps: Vec<String>, sources: Vec<&'static str> }
pub fn json(apps: Vec<String>) -> String {
    serde_json::to_string(&Found { apps, sources: sources() }).unwrap()
}

/// What to run, once checked: nothing here can be read as an option.
fn order(id: &str, action: &str, name: Option<&str>) -> Res<Vec<String>> {
    let (_, args) = MANAGERS.iter().find(|m| m.id == id).and_then(|m| m.actions.iter().find(|(a, _)| *a == action)).ok_or_else(|| format!("{id} no ofrece «{action}»."))?;
    let text = match (action, name) {
        ("novedades", _) => None,
        (_, None) => return Err(format!("Falta «{}».", "name")),
        ("buscar", Some(words)) if !words.starts_with('-') => Some(words),
        (_, Some(name)) if action != "buscar" && name.len() <= 200 && name.starts_with(|c: char| c.is_ascii_alphanumeric()) && name.chars().all(|c| c.is_ascii_alphanumeric() || "._+-".contains(c))
            // These would be files of the current folder.
            && ![".snap", ".flatpak", ".flatpakref", ".flatpakrepo"].iter().any(|end| name.to_ascii_lowercase().ends_with(end)) => Some(name),
        _ => return Err("Ese nombre no vale. Busca antes el programa y usa su identificador.".into()),
    };
    Ok(args.iter().copied().chain(text).map(String::from).collect())
}

/// `source` says which one when there are several: without it all of them search, and none installs.
pub fn manage(action: &str, name: Option<&str>, source: Option<&str>, stop: &Stop) -> Res {
    let mut from = sources();
    if from.is_empty() {
        return Err("No encuentro winget, Flatpak ni Snap en este ordenador.".into());
    }
    if let Some(source) = source {
        from.retain(|m| *m == source);
        if from.is_empty() {
            return Err(format!("{source} no está en este ordenador."));
        }
    }
    if let [only] = from.as_slice() {
        return one(only, action, name, stop);
    }
    if !matches!(action, "buscar" | "novedades") {
        return Err(format!("Dime de dónde: {}.", from.join(", ")));
    }
    let (turn, mut said) = (stop.now(), vec![]);
    for m in from {
        let r = one(m, action, name, stop);
        if stop.now() != turn {
            return r.and(Err("Tarea cancelada.".into()));
        }
        said.push((m, r));
    }
    if said.iter().all(|(_, r)| r.is_err()) {
        return said.into_iter().next().unwrap().1;
    }
    Ok(said.into_iter().map(|(m, r)| format!("{m}:\n{}", r.unwrap_or_else(|e| e))).collect::<Vec<_>>().join("\n\n"))
}

fn one(id: &str, action: &str, name: Option<&str>, stop: &Stop) -> Res {
    let args = order(id, action, name)?;
    let mut c = command(&which(id).ok_or_else(|| format!("{id} no está en este ordenador."))?);
    c.args(args);
    let r = run(id, c, "", Duration::from_secs(15 * 60), stop)?;
    let out = settled(&r.out);
    let said = if out.is_empty() { r.err.as_str() } else { &out };
    // winget ends with these when nothing matches and when it is up to date already.
    let nothing = id == "winget" && matches!((action, r.code), ("buscar" | "novedades", -1978335212) | ("actualizar", -1978335189));
    if r.code != 0 && !nothing {
        return Err(format!("{id} ha terminado con error {}.\n{}", r.code, tail(if r.err.is_empty() { &out } else { &r.err }, 1500)));
    }
    Ok(if said.is_empty() { if action == "novedades" { "No hay nada que actualizar." } else { "Hecho." }.into() } else { tail(said, 20_000).into() })
}

/// Without the progress they draw by writing over the same line.
fn settled(out: &[u8]) -> String {
    let text = String::from_utf8_lossy(out);
    let lines: Vec<_> = text.lines().map(|l| l.trim_end_matches('\r').rsplit('\r').next().unwrap_or("").trim_end())
        .filter(|l| l.starts_with("---") || !l.contains(['█', '▒']) && !l.chars().all(|c| " -\\|/".contains(c))).collect();
    plain(lines.join("\n").as_bytes())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn solo_pasa_nombres_que_no_son_opciones() {
        assert_eq!(order("snap", "instalar", Some("firefox")).unwrap(), ["install", "firefox"]);
        assert_eq!(order("winget", "quitar", Some("Mozilla.Firefox")).unwrap().last().unwrap(), "Mozilla.Firefox");
        assert_eq!(order("flatpak", "novedades", Some("sobra")).unwrap().len(), 4);
        assert_eq!(order("snap", "buscar", Some("editor de fotos")).unwrap(), ["find", "editor de fotos"]);
        for bad in ["--all", "a b", "./x.snap", "http://x", "a;b", "a/b", "", "x.snap", "x.FlatpakRef"] {
            assert!(order("snap", "instalar", Some(bad)).unwrap_err().contains("no vale"), "{bad}");
        }
        assert!(order("snap", "buscar", Some("--x")).is_err());
        assert!(order("snap", "instalar", None).unwrap_err().contains("Falta"));
        assert!(order("snap", "borrar todo", Some("x")).unwrap_err().contains("no ofrece"));
    }
    #[test]
    fn quita_el_progreso_de_la_salida() {
        assert_eq!(settled("\r   - \r   \\ \r\r\nName Id\r\n-------\r\nGit  Git.Git\r\n  ███▒▒  50 %\r  █████  100 %\r\nListo\r\n".as_bytes()), "Name Id\n-------\nGit  Git.Git\nListo");
    }
    #[cfg(not(windows))]
    #[test]
    fn lee_las_entradas_del_menu() {
        let entry = "#!/usr/bin/env xdg-open\n[Desktop Entry]\nType=Application\nName=Files\nName[es]=Archivos\nExec=x\nOnlyShowIn=GNOME;Unity;\n\n[Desktop Action new]\nName=New window\nNoDisplay=true\n";
        assert_eq!(shown(entry, "es_ES.UTF-8", "ubuntu:GNOME").unwrap(), "Archivos");
        assert_eq!(shown(entry, "C.UTF-8", "GNOME").unwrap(), "Files");
        assert!(shown(entry, "es_ES.UTF-8", "KDE").is_none());
        assert!(shown(&entry.replace("Type=", "NoDisplay=true\nType="), "", "GNOME").is_none());
        assert!(shown(&entry.replace("Type=", "TryExec=/no/existe\nType="), "", "GNOME").is_none());
    }
    #[cfg(windows)]
    #[test]
    fn encuentra_los_programas_del_menu_inicio() {
        // Wine has no such folder.
        assert!(std::env::var_os("GITHUB_ACTIONS").is_none() || list().len() > 5);
    }
}
