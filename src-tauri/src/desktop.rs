//! Files, folders and programs. Text that may come from a model only ever picks from lists or names something that
//! already exists inside the user's own folders.
use crate::text::fold;
use std::{
    collections::{BTreeMap, HashSet, VecDeque},
    ffi::OsStr,
    fs,
    path::{Component, Path, PathBuf},
    time::{Duration, Instant},
};

pub type Res<T = String> = Result<T, String>;

const ALIASES: [(&str, &str); 9] = [
    ("escritorio", "escritorio"), ("documentos", "documentos"), ("descargas", "descargas"), ("imagenes", "imagenes"),
    ("fotos", "imagenes"), ("musica", "musica"), ("videos", "videos"), ("inicio", "inicio"), ("carpeta personal", "inicio"),
];
/// Files that run code when opened.
const RUNNABLE: &str = " exe msi msix appx appxbundle bat cmd com ps1 psm1 vbs vbe js jse wsf wsh hta scr pif cpl msc reg lnk url jar wsb py pyw inf scf chm application appref-ms appinstaller msp msixbundle diagcab ws wsc sct xll ppkg gadget settingcontent-ms library-ms iso img vhd vhdx pyz pyzw run sh desktop appimage ";

fn hidden(name: &str) -> bool {
    name.starts_with(['.', '$']) || name.starts_with("~$")
        || ["appdata", "node_modules", "application data", "local settings"].contains(&name.to_lowercase().as_str())
}
fn reserved(name: &str) -> bool {
    let stem = name.split('.').next().unwrap_or("").to_lowercase();
    ["con", "prn", "aux", "nul"].contains(&stem.as_str())
        || (stem.len() == 4 && (stem.starts_with("com") || stem.starts_with("lpt")) && stem.ends_with(|c: char| c.is_ascii_digit()))
}
fn base(path: &Path) -> String {
    path.file_name().unwrap_or(path.as_os_str()).to_string_lossy().into_owned()
}

pub struct Desktop {
    /// Known folders by the name people use; "inicio" is the home folder.
    pub folders: BTreeMap<&'static str, PathBuf>,
    pub open: fn(&OsStr) -> Res<()>,
    pub trash: fn(&Path) -> Res<()>,
}

impl Desktop {
    fn known(&self, name: &str) -> Option<&PathBuf> {
        let name = fold(name);
        ALIASES.iter().find(|(alias, _)| *alias == name).and_then(|(_, key)| self.folders.get(key))
    }

    fn roots(&self) -> Vec<PathBuf> {
        self.folders.values().filter_map(|p| dunce::canonicalize(p).ok()).collect()
    }

    /// Resolves links and rejects anything outside the user's own folders, hidden folders included.
    fn inside(&self, path: &Path) -> Res<PathBuf> {
        // Only looking at a network path already contacts its server, and Windows tells it who the user is.
        let plain = |p: &Path| p.to_string_lossy().replace('/', "\\").to_lowercase();
        if plain(path).starts_with("\\\\") && !self.folders.values().any(|root| plain(path).starts_with(&plain(root))) {
            return Err("Esa ruta está fuera de tus carpetas personales.".into());
        }
        let real = dunce::canonicalize(path).map_err(|_| format!("No existe «{}».", path.display()))?;
        let ok = self.roots().iter().any(|root| {
            real.strip_prefix(root).is_ok_and(|rel| {
                rel.components().all(|c| matches!(c, Component::Normal(n) if !hidden(&n.to_string_lossy())))
            })
        });
        if ok { Ok(real) } else { Err("Esa ruta está fuera de tus carpetas personales.".into()) }
    }

    /// Accepts a full path or a name; a name must lead to a single result.
    pub fn locate(&self, name: &str, folder: bool) -> Res<PathBuf> {
        if Path::new(name).is_absolute() {
            return self.inside(Path::new(name));
        }
        let (found, partial) = self.search(name)?;
        let all: Vec<_> = found.into_iter().filter(|p| p.is_dir() == folder).collect();
        let wanted = fold(name);
        let exact: Vec<_> = all.iter().filter(|p| {
            fold(&base(p)) == wanted || p.file_stem().is_some_and(|s| fold(&s.to_string_lossy()) == wanted)
        }).cloned().collect();
        let hits = if exact.is_empty() { all } else { exact };
        let list = |paths: &[PathBuf]| paths.iter().take(10).map(|p| p.display().to_string()).collect::<Vec<_>>().join("\n");
        match hits.as_slice() {
            // What was not looked at may hold another one with the same name.
            _ if partial => Err(format!("Hay demasiado que mirar para estar seguro de cuál es «{name}». Dime la ruta completa.\n{}", list(&hits)).trim().into()),
            [] => Err(format!("No encuentro {} con el nombre «{name}».", if folder { "ninguna carpeta" } else { "ningún archivo" })),
            [one] => self.inside(one),
            many => Err(format!("Hay {} coincidencias con «{name}». Dime cuál.\n{}", many.len(), list(many))),
        }
    }

    /// Breadth first, for five seconds at most. The flag says whether some folder was left out.
    pub fn search(&self, query: &str) -> Res<(Vec<PathBuf>, bool)> {
        let query = fold(query);
        let words: Vec<_> = query.split_whitespace().collect();
        if words.is_empty() {
            return Err("Dime qué nombre buscar.".into());
        }
        let deadline = Instant::now() + Duration::from_secs(5);
        // The home folder goes last: what people look for is usually in the others.
        let mut queue: VecDeque<_> = self.folders.iter().filter(|(k, _)| **k != "inicio").map(|(_, p)| p.clone()).collect();
        queue.extend(self.folders.get("inicio").cloned());
        let (mut seen, mut found) = (HashSet::new(), Vec::new());
        while let Some(dir) = queue.pop_front() {
            if !seen.insert(dir.clone()) {
                continue;
            }
            for entry in fs::read_dir(&dir).into_iter().flatten().flatten() {
                if Instant::now() > deadline || found.len() >= 50 {
                    return Ok((found, true));
                }
                let name = entry.file_name().to_string_lossy().into_owned();
                let Ok(kind) = entry.file_type() else { continue };
                if hidden(&name) || kind.is_symlink() {
                    continue;
                }
                let (path, name) = (entry.path(), fold(&name));
                if words.iter().all(|w| name.contains(w)) && !found.contains(&path) {
                    found.push(path.clone());
                }
                if kind.is_dir() {
                    queue.push_back(path);
                }
            }
        }
        Ok((found, false))
    }

    pub fn open_folder(&self, name: &str) -> Res {
        let path = match self.known(name) {
            Some(p) => p.clone(),
            None => self.locate(name, true)?,
        };
        if !path.is_dir() {
            return Err("Eso no es una carpeta.".into());
        }
        (self.open)(path.as_os_str())?;
        Ok(format!("He abierto la carpeta {}.", base(&path)))
    }

    pub fn open_file(&self, name: &str) -> Res {
        let path = self.locate(name, false)?;
        if path.is_dir() {
            return Err("Eso es una carpeta, no un archivo.".into());
        }
        let ext = path.extension().map(|e| e.to_string_lossy().to_lowercase()).unwrap_or_default();
        if !ext.is_empty() && RUNNABLE.contains(&format!(" {ext} ")) {
            return Err("Por seguridad no abro programas ni scripts como si fueran archivos.".into());
        }
        (self.open)(path.as_os_str())?;
        Ok(format!("He abierto {}.", base(&path)))
    }

    pub fn create_folder(&self, name: &str, parent: Option<&str>) -> Res {
        if name.is_empty() || name.contains(['<', '>', ':', '"', '/', '\\', '|', '?', '*']) || name.ends_with(['.', ' ']) || reserved(name) || hidden(name) {
            return Err(format!("«{name}» no es un nombre de carpeta válido."));
        }
        let parent = parent.unwrap_or("escritorio");
        let dir = match self.known(parent) {
            Some(p) => self.inside(p)?,
            None => self.locate(parent, true)?,
        };
        let path = dir.join(name);
        match fs::create_dir(&path) {
            Ok(()) => Ok(format!("He creado la carpeta {name} en {}.\n{}", base(&dir), path.display())),
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => Err(format!("Ya existe «{name}» en {}.", base(&dir))),
            Err(e) => Err(format!("No he podido crear la carpeta: {e}")),
        }
    }

    pub fn to_trash(&self, name: &str) -> Res {
        let path = self.locate(name, false)?;
        // Nor what has one inside, as OneDrive has the desktop of many people.
        if self.roots().iter().any(|root| root.starts_with(&path)) {
            return Err("No borro carpetas principales del usuario.".into());
        }
        (self.trash)(&path)?;
        if path.exists() {
            return Err("El archivo sigue en su sitio: el sistema no lo ha movido.".into());
        }
        Ok(format!("He enviado {} a la papelera.", base(&path)))
    }
}

/// Those that depend on what each Linux has installed.
pub const NAMES: &[&str] = &["calculadora", "ajustes", "bloc de notas", "paint", "administrador de tareas", "recortes"];
/// Authorised programs. The names are the ones in shared/host.ts.
#[cfg(not(windows))]
pub fn program(name: &str) -> Option<String> {
    let first = |programs: &[&str]| {
        let mut programs = programs.to_vec();
        // The ones of KDE go first in each list.
        if !std::env::var("XDG_CURRENT_DESKTOP").is_ok_and(|d| d.to_uppercase().contains("KDE")) {
            programs.rotate_left(1);
        }
        programs.iter().find_map(|p| crate::process::which(p)).map(|p| p.to_string_lossy().into_owned())
    };
    match name {
        "calculadora" => first(&["kcalc", "gnome-calculator", "mate-calc", "galculator", "qalculate-gtk"]),
        "explorador" => std::env::home_dir().map(|d| d.to_string_lossy().into_owned()),
        "ajustes" => first(&["systemsettings", "gnome-control-center", "cinnamon-settings", "xfce4-settings-manager", "mate-control-center", "cosmic-settings"]),
        "navegador" => Some("https://duckduckgo.com".into()),
        "correo" => mail(),
        "gmail" => Some("https://mail.google.com".into()),
        "outlook" => Some("https://outlook.live.com/mail/".into()),
        "bloc de notas" => first(&["kwrite", "gnome-text-editor", "gedit", "xed", "mousepad", "pluma", "featherpad", "cosmic-edit", "kate"]),
        "paint" => first(&["kolourpaint", "drawing", "pinta", "mtpaint", "krita", "gimp"]),
        "administrador de tareas" => first(&["plasma-systemmonitor", "gnome-system-monitor", "resources", "mate-system-monitor", "xfce4-taskmanager", "ksysguard"]),
        "recortes" => first(&["spectacle", "gnome-screenshot", "xfce4-screenshooter", "mate-screenshot", "flameshot", "ksnip"]),
        _ => None,
    }
}
#[cfg(windows)]
pub fn program(name: &str) -> Option<String> {
    let system = |exe: &str| format!("{}\\System32\\{exe}", std::env::var("SystemRoot").unwrap_or("C:\\Windows".into()));
    Some(match name {
        "calculadora" => system("calc.exe"),
        "explorador" => format!("{}\\explorer.exe", std::env::var("SystemRoot").unwrap_or("C:\\Windows".into())),
        "ajustes" => "ms-settings:".into(),
        "navegador" => "https://duckduckgo.com".into(),
        "correo" => mail()?,
        "gmail" => "https://mail.google.com".into(),
        "outlook" => "https://outlook.live.com/mail/".into(),
        "bloc de notas" => system("notepad.exe"),
        "paint" if Path::new(&system("mspaint.exe")).exists() => system("mspaint.exe"),
        "paint" => "ms-paint:".into(),
        "administrador de tareas" => system("taskmgr.exe"),
        "recortes" => "ms-screenclip:".into(),
        _ => return None,
    })
}

/// The program that Windows uses for mail, if it is not just the browser.
#[cfg(windows)]
fn mail() -> Option<String> {
    use windows::{Win32::UI::Shell::{ASSOCF_NONE, ASSOCSTR, ASSOCSTR_APPID, ASSOCSTR_EXECUTABLE, AssocQueryStringW}, core::{PCWSTR, PWSTR, w}};
    let ask = |what: ASSOCSTR| {
        let mut text = [0u16; 600];
        let mut len = text.len() as u32;
        let found = unsafe { AssocQueryStringW(ASSOCF_NONE, what, w!("mailto"), PCWSTR::null(), Some(PWSTR(text.as_mut_ptr())), &mut len) };
        found.is_ok().then(|| String::from_utf16_lossy(&text[..(len as usize).saturating_sub(1)])).filter(|t| !t.is_empty())
    };
    // The ones from the Store have no file to open, only a name with «!».
    if let Some(id) = ask(ASSOCSTR_APPID).filter(|id| id.contains('!')) {
        return Some(format!("shell:AppsFolder\\{id}"));
    }
    ask(ASSOCSTR_EXECUTABLE).filter(|exe| {
        let name = base(Path::new(exe)).to_lowercase();
        // OpenWith is what Windows answers when there is none.
        Path::new(exe).is_file() && !["openwith", "chrome", "msedge", "firefox", "brave", "opera", "vivaldi", "iexplore", "winebrowser"].iter().any(|b| name.starts_with(b))
    })
}
#[cfg(not(windows))]
fn mail() -> Option<String> {
    let out = crate::process::command(&crate::process::which("xdg-mime")?).args(["query", "default", "x-scheme-handler/mailto"]).output().ok()?;
    let id = String::from_utf8_lossy(&out.stdout).trim().to_string();
    if !id.ends_with(".desktop") || ["chrom", "firefox", "brave", "opera", "vivaldi", "edge", "epiphany", "falkon"].iter().any(|b| id.to_lowercase().contains(b)) {
        return None;
    }
    entries().into_iter().find(|(name, file)| *name == id && file.is_file()).map(|(_, file)| file.to_string_lossy().into_owned())
}

/// The programs of the menu, by the name others call them, in which the folders they are in are joined with «-». The user's own go first, and win.
#[cfg(not(windows))]
pub fn entries() -> Vec<(String, PathBuf)> {
    fn walk(dir: &Path, before: &str, all: &mut Vec<(String, PathBuf)>) {
        for entry in fs::read_dir(dir).into_iter().flatten().flatten() {
            let name = format!("{before}{}", entry.file_name().to_string_lossy());
            if entry.file_type().is_ok_and(|t| t.is_dir()) {
                walk(&entry.path(), &format!("{name}-"), all);
            } else if name.ends_with(".desktop") {
                all.push((name, entry.path()));
            }
        }
    }
    let own = std::env::var_os("XDG_DATA_HOME").filter(|d| !d.is_empty()).map(PathBuf::from).or_else(|| Some(std::env::home_dir()?.join(".local/share")));
    let shared = std::env::var_os("XDG_DATA_DIRS").filter(|d| !d.is_empty()).unwrap_or("/usr/local/share:/usr/share".into());
    let mut all = vec![];
    for dir in own.into_iter().chain(std::env::split_paths(&shared)) {
        walk(&dir.join("applications"), "", &mut all);
    }
    all
}

#[cfg(windows)]
pub fn shell_open(target: &OsStr) -> Res<()> {
    use windows::{
        Win32::{System::Com::{COINIT_APARTMENTTHREADED, CoInitializeEx}, UI::{Shell::ShellExecuteW, WindowsAndMessaging::SW_SHOWNORMAL}},
        core::{HSTRING, w},
    };
    // Shell extensions expect COM. An error only means this thread already had it.
    let _ = unsafe { CoInitializeEx(None, COINIT_APARTMENTTHREADED) };
    let code = unsafe { ShellExecuteW(None, w!("open"), &HSTRING::from(target), None, None, SW_SHOWNORMAL) }.0 as usize;
    if code > 32 { Ok(()) } else { Err(format!("Windows no ha podido abrirlo (error {code}).")) }
}
#[cfg(not(windows))]
pub fn shell_open(target: &OsStr) -> Res<()> {
    hand_over("xdg-open", &[target])
}
/// These only pass it on to the right program, so they end at once, and say whether they found one.
#[cfg(not(windows))]
fn hand_over(program: &str, args: &[&OsStr]) -> Res<()> {
    let failed = |e: String| format!("No se ha podido abrir: {e}");
    let file = crate::process::which(program).ok_or_else(|| format!("Falta el programa {program} en este ordenador."))?;
    let mut child = quiet(crate::process::command(&file).args(args)).spawn().map_err(|e| failed(e.to_string()))?;
    let start = Instant::now();
    while start.elapsed() < Duration::from_secs(3) {
        match child.try_wait().map_err(|e| failed(e.to_string()))? {
            Some(status) if status.success() => return Ok(()),
            Some(status) => return Err(failed(format!("{program}, {status}"))),
            None => std::thread::sleep(Duration::from_millis(50)),
        }
    }
    // Without a desktop it knows, xdg-open stays as long as the program does.
    std::thread::spawn(move || child.wait());
    Ok(())
}
#[cfg(not(windows))]
fn quiet(c: &mut std::process::Command) -> &mut std::process::Command {
    use std::process::Stdio;
    c.stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null())
}

/// An authorised program. What is not one, like a page or a folder, is opened with its own.
#[cfg(windows)]
pub fn launch(target: &OsStr) -> Res<()> {
    shell_open(target)
}
#[cfg(not(windows))]
pub fn launch(target: &OsStr) -> Res<()> {
    let file = PathBuf::from(target);
    if file.extension().is_some_and(|e| e == "desktop") {
        return hand_over("gio", &["launch".as_ref(), target]);
    }
    if !crate::process::runs(&file) {
        return shell_open(target);
    }
    let mut child = quiet(&mut crate::process::command(&file)).spawn().map_err(|e| format!("No se ha podido abrir: {e}"))?;
    std::thread::spawn(move || child.wait()); // or it would stay in the list of processes once closed
    Ok(())
}

pub fn shell_trash(path: &Path) -> Res<()> {
    trash::delete(path).map_err(|e| format!("No se ha podido enviar a la papelera: {e}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn home() -> (tempfile::TempDir, Desktop) {
        let dir = tempfile::tempdir().unwrap();
        let root = dunce::canonicalize(dir.path()).unwrap();
        let mut folders = BTreeMap::from([("inicio", root.clone())]);
        for (key, name) in [("escritorio", "Desktop"), ("documentos", "Documents"), ("descargas", "Downloads")] {
            fs::create_dir(root.join(name)).unwrap();
            folders.insert(key, root.join(name));
        }
        (dir, Desktop { folders, open: |_| Ok(()), trash: |p| fs::remove_file(p).map_err(|e| e.to_string()) })
    }
    fn put(d: &Desktop, path: &str) -> String {
        let file = d.folders["inicio"].join(path);
        fs::create_dir_all(file.parent().unwrap()).unwrap();
        fs::write(&file, "x").unwrap();
        file.to_string_lossy().into_owned()
    }

    #[test]
    fn busca_sin_acentos_y_no_entra_en_carpetas_ocultas() {
        let (_dir, d) = home();
        for f in ["Documents/Trabajo Año 2026.docx", "Documents/a/b/trabajo.txt", "AppData/trabajo.log", ".ssh/trabajo"] {
            put(&d, f);
        }
        assert_eq!(d.search("trabajo").unwrap().0.len(), 2);
        assert_eq!(d.search("ano trabajo").unwrap().0.len(), 1);
    }
    #[test]
    fn abre_un_archivo_unico_y_pregunta_si_hay_varios() {
        let (_dir, d) = home();
        put(&d, "Documents/informe.pdf");
        assert_eq!(d.open_file("informe").unwrap(), "He abierto informe.pdf.");
        put(&d, "Downloads/informe.txt");
        assert!(d.open_file("informe").unwrap_err().contains("Dime cuál"));
    }
    #[test]
    fn no_contacta_con_servidores_ajenos() {
        let (_dir, d) = home();
        for path in [r"\\servidor\compartida\informe.pdf", "//servidor/compartida/informe.pdf"] {
            assert!(d.inside(Path::new(path)).unwrap_err().contains("fuera de tus carpetas"), "{path}");
        }
    }
    #[test]
    fn ve_una_copia_por_muy_dentro_que_este() {
        let (_dir, d) = home();
        put(&d, "Documents/informe.pdf");
        put(&d, "Documents/1/2/3/4/5/6/7/8/9/10/informe.pdf");
        assert!(d.open_file("informe").unwrap_err().contains("Dime cuál"));
    }
    #[test]
    fn no_da_por_unico_lo_que_encuentra_a_medias() {
        let (_dir, d) = home();
        put(&d, "Downloads/foto.txt");
        assert!(d.open_file("foto").is_ok());
        for i in 0..60 {
            put(&d, &format!("Documents/foto {i}.txt"));
        }
        let e = d.open_file("foto").unwrap_err();
        assert!(e.contains("ruta completa") && e.contains("foto.txt"), "{e}");
    }
    #[test]
    fn no_abre_programas_como_archivos() {
        let (_dir, d) = home();
        for f in ["juego.exe", "virus.PS1", "a.lnk", "b.bat", "c.js", "d.wsb", "e.msixbundle", "f.xll"] {
            let path = put(&d, &format!("Downloads/{f}"));
            assert!(d.open_file(&path).unwrap_err().contains("seguridad"), "{f}");
        }
    }
    #[test]
    fn no_sale_de_las_carpetas_del_usuario() {
        let (_dir, d) = home();
        let outside = tempfile::tempdir().unwrap();
        let secret = outside.path().join("secreto.txt");
        fs::write(&secret, "x").unwrap();
        let secret = secret.to_string_lossy().into_owned();
        assert!(d.open_file(&secret).unwrap_err().contains("fuera"));
        assert!(d.to_trash(&secret).unwrap_err().contains("fuera"));
        assert!(d.open_file(&put(&d, ".ssh/id_rsa")).unwrap_err().contains("fuera"));
        let up = d.folders["documentos"].join("../../..");
        assert!(d.open_file(&up.to_string_lossy()).is_err());
        #[cfg(unix)]
        {
            let link = d.folders["documentos"].join("enlace");
            std::os::unix::fs::symlink(outside.path(), &link).unwrap();
            assert!(d.open_file(&link.join("secreto.txt").to_string_lossy()).unwrap_err().contains("fuera"));
        }
    }
    #[test]
    fn crea_carpetas_y_rechaza_nombres_peligrosos() {
        let (_dir, d) = home();
        assert!(d.create_folder("Proyectos", None).unwrap().contains("Proyectos"));
        assert!(d.folders["escritorio"].join("Proyectos").is_dir());
        assert!(d.create_folder("Proyectos", None).unwrap_err().contains("Ya existe"));
        d.create_folder("Diseño", Some("documentos")).unwrap();
        assert!(d.folders["documentos"].join("Diseño").is_dir());
        for bad in ["../fuera", "a/b", "CON", "nul.txt", "x:", "fin.", ".oculta", "COM1", ""] {
            assert!(d.create_folder(bad, None).unwrap_err().contains("válido"), "{bad}");
        }
    }
    #[test]
    fn envia_a_la_papelera_pero_nunca_las_carpetas_principales() {
        let (_dir, mut d) = home();
        let old = put(&d, "Documents/viejo.txt");
        d.to_trash(&old).unwrap();
        assert!(!Path::new(&old).exists());
        assert!(d.to_trash(&d.folders["documentos"].to_string_lossy()).unwrap_err().contains("principales"));
        let cloud = d.folders["inicio"].join("OneDrive");
        fs::create_dir_all(cloud.join("Escritorio")).unwrap();
        d.folders.insert("escritorio", cloud.join("Escritorio"));
        assert!(d.to_trash(&cloud.to_string_lossy()).unwrap_err().contains("principales"));
        assert!(cloud.exists());
    }
    #[cfg(unix)]
    #[test]
    fn ejecuta_un_programa_pero_no_un_documento() {
        use std::os::unix::fs::PermissionsExt;
        let dir = tempfile::tempdir().unwrap();
        let (file, trace) = (dir.path().join("programa"), dir.path().join("rastro"));
        fs::write(&file, format!("#!/bin/sh\ntouch '{}'\n", trace.display())).unwrap();
        let _ = shell_open(file.as_os_str()); // nor when opened as a file, whatever its permissions
        fs::set_permissions(&file, PermissionsExt::from_mode(0o755)).unwrap();
        assert!(!trace.exists());
        launch(file.as_os_str()).unwrap();
        assert!((0..50).any(|_| trace.exists() || { std::thread::sleep(Duration::from_millis(50)); false }));
    }
    #[test]
    fn solo_conoce_programas_autorizados() {
        #[cfg(windows)]
        assert!(program("calculadora").unwrap().ends_with("calc.exe"));
        assert_eq!(program("gmail").unwrap(), "https://mail.google.com");
        assert!(program("cmd.exe").is_none());
    }
}
