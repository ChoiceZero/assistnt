//! Terminal agents: Claude Code, Codex, Hermes, OpenClaw and the rest.
use crate::{desktop::Res, process::{Output, Stop, command, plain, run, tail, which}};
use serde::Serialize;
use std::{fs, path::Path, time::Duration};

struct Agent {
    id: &'static str,
    label: &'static str,
    bin: &'static str,
    /// Arguments for one unattended run: reading only, and with permission to change files.
    read: &'static [&'static str],
    edit: &'static [&'static str],
    /// The task travels as the value of the last argument instead of standard input.
    as_arg: bool,
    /// The agent applies its own permission settings and ignores the switch.
    own_permissions: bool,
    url: &'static str,
    /// Read-only questions, as fixed argument lists.
    info: &'static [(&'static str, &'static [&'static str])],
    /// Its own commands for plugins and skills. The name goes last. None of these flags skips a check of the agent
    /// that JARVIS has not already made by asking: what still needs an answer fails and says so.
    extend: &'static [(&'static str, &'static [&'static str])],
}

const NONE: Agent = Agent { id: "", label: "", bin: "", read: &[], edit: &[], as_arg: false, own_permissions: false, url: "", info: &[], extend: &[] };
const AGENTS: &[Agent] = &[
    Agent { id: "claude", label: "Claude Code", bin: "claude", url: "https://code.claude.com",
        read: &["-p", "--permission-mode", "plan"], edit: &["-p", "--permission-mode", "acceptEdits"],
        extend: &[("plugin listar", &["plugin", "list"]), ("plugin instalar", &["plugin", "install"]), ("plugin activar", &["plugin", "enable"]),
            ("plugin desactivar", &["plugin", "disable"]), ("plugin quitar", &["plugin", "uninstall"]), ("plugin origen", &["plugin", "marketplace", "add"])], ..NONE },
    Agent { id: "codex", label: "Codex", bin: "codex", url: "https://github.com/openai/codex",
        read: &["exec", "--skip-git-repo-check", "--color", "never", "--sandbox", "read-only", "-"],
        edit: &["exec", "--skip-git-repo-check", "--color", "never", "--sandbox", "workspace-write", "-"],
        extend: &[("plugin listar", &["plugin", "list"]), ("plugin instalar", &["plugin", "add"]), ("plugin quitar", &["plugin", "remove"]),
            ("plugin origen", &["plugin", "marketplace", "add"])], ..NONE },
    Agent { id: "opencode", label: "OpenCode", bin: "opencode", url: "https://opencode.ai",
        read: &["run", "--agent", "plan"], edit: &["run"],
        extend: &[("plugin listar", &["plugin", "list"]), ("plugin instalar", &["plugin", "add"]), ("plugin quitar", &["plugin", "remove"])], ..NONE },
    Agent { id: "gemini", label: "Gemini CLI", bin: "gemini", url: "https://github.com/google-gemini/gemini-cli",
        read: &["--skip-trust", "--approval-mode", "plan"], edit: &["--skip-trust", "--approval-mode", "auto_edit"],
        extend: &[("plugin listar", &["extensions", "list"]), ("plugin instalar", &["extensions", "install", "--consent", "--skip-settings"]), ("plugin activar", &["extensions", "enable"]),
            ("plugin desactivar", &["extensions", "disable"]), ("plugin quitar", &["extensions", "uninstall"]),
            ("habilidad listar", &["skills", "list"]), ("habilidad instalar", &["skills", "install", "--consent"]), ("habilidad activar", &["skills", "enable"]),
            ("habilidad desactivar", &["skills", "disable"]), ("habilidad quitar", &["skills", "uninstall"])], ..NONE },
    Agent { id: "copilot", label: "GitHub Copilot CLI", bin: "copilot", url: "https://github.com/github/copilot-cli",
        // Denials win over whatever the user has allowed for good.
        read: &["-s", "--no-ask-user", "--deny-tool=write", "--deny-tool=shell"], edit: &["-s", "--no-ask-user", "--allow-tool=write"],
        extend: &[("plugin listar", &["plugin", "list"]), ("plugin instalar", &["plugin", "install"]), ("plugin activar", &["plugin", "enable"]),
            ("plugin desactivar", &["plugin", "disable"]), ("plugin quitar", &["plugin", "uninstall"]), ("plugin origen", &["plugin", "marketplace", "add"]),
            ("habilidad listar", &["skill", "list"]), ("habilidad instalar", &["skill", "add"]), ("habilidad activar", &["skill", "enable"]),
            ("habilidad desactivar", &["skill", "disable"]), ("habilidad quitar", &["skill", "remove"])], ..NONE },
    Agent { id: "aider", label: "Aider", bin: "aider", url: "https://aider.chat", as_arg: true,
        read: &["--yes", "--no-git", "--no-pretty", "--dry-run", "--message"], edit: &["--yes", "--no-git", "--no-pretty", "--message"], ..NONE },
    Agent { id: "grok", label: "Grok CLI", bin: "grok", url: "https://docs.grok.com/build", as_arg: true,
        read: &["--deny", "Edit", "--deny", "Bash", "--deny", "MCPTool", "-p"], edit: &["--always-approve", "-p"], ..NONE },
    Agent { id: "hermes", label: "Hermes Agent", bin: "hermes", url: "https://github.com/NousResearch/hermes-agent", as_arg: true,
        read: &["-z"], edit: &["-z"], own_permissions: true,
        info: &[("estado", &["status"]), ("habilidades", &["skills", "list"]), ("programadas", &["cron", "list"]), ("destinos", &["send", "--list"])],
        extend: &[("plugin listar", &["plugins", "list"]), ("plugin buscar", &["plugins", "search"]), ("plugin instalar", &["plugins", "install", "--no-enable"]), ("plugin activar", &["plugins", "enable"]),
            ("plugin desactivar", &["plugins", "disable"]), ("plugin quitar", &["plugins", "remove"]),
            ("habilidad listar", &["skills", "list"]), ("habilidad buscar", &["skills", "search"]), ("habilidad instalar", &["skills", "install", "--yes"]), ("habilidad quitar", &["skills", "uninstall", "--yes"])] },
    Agent { id: "openclaw", label: "OpenClaw (Moltbot)", bin: "openclaw", url: "https://openclaw.ai",
        read: &["agent", "--session-key", "jarvis", "--message-file", "-"], edit: &["agent", "--session-key", "jarvis", "--message-file", "-"],
        own_permissions: true,
        info: &[("estado", &["health"]), ("habilidades", &["skills", "list", "--eligible"]), ("programadas", &["cron", "list"])],
        extend: &[("plugin listar", &["plugins", "list"]), ("plugin buscar", &["plugins", "search"]), ("plugin instalar", &["plugins", "install"]), ("plugin activar", &["plugins", "enable"]),
            ("plugin desactivar", &["plugins", "disable"]), ("plugin quitar", &["plugins", "uninstall", "--force"]),
            ("habilidad listar", &["skills", "list"]), ("habilidad buscar", &["skills", "search"]), ("habilidad instalar", &["skills", "install"])], ..NONE },
    // Each task is a thread in its own application, where the user can follow it.
    Agent { id: "t3", label: "T3 Code", bin: "t3", url: "https://t3.codes",
        read: &["thread", "start", ".", "-", "--wait"], edit: &["thread", "start", ".", "-", "--wait"], own_permissions: true, ..NONE },
];

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentInfo { pub id: &'static str, label: &'static str, pub installed: bool, own_permissions: bool, info: Vec<&'static str>, extend: Vec<&'static str>, url: &'static str }

pub fn list() -> Vec<AgentInfo> {
    AGENTS.iter().map(|a| AgentInfo {
        id: a.id, label: a.label, installed: which(a.bin).is_some(), own_permissions: a.own_permissions,
        info: a.info.iter().map(|(name, _)| *name).collect(), extend: a.extend.iter().map(|(name, _)| *name).collect(), url: a.url,
    }).collect()
}

fn find(id: &str) -> Res<&'static Agent> {
    AGENTS.iter().find(|a| a.id == id).ok_or_else(|| format!("No conozco el agente «{id}»."))
}

/// A task must not be read as an option, nor as one of the orders of Aider, where `/` and `!` run commands even in read mode. And a .cmd launcher (npm on Windows) cannot take line breaks.
fn argument(text: &str, batch: bool) -> String {
    let text = if text.starts_with(['-', '/', '!']) { format!(" {text}") } else { text.into() };
    if batch { text.replace(['\r', '\n'], " ") } else { text }
}

fn launch(a: &Agent, args: &[&str], texts: &[&str], input: &str, folder: &Path, limit: Duration, stop: &Stop) -> Res<Output> {
    let file = which(a.bin).ok_or_else(|| format!("{} no está instalado. Más información en {}", a.label, a.url))?;
    fs::create_dir_all(folder).map_err(|e| format!("No puedo usar la carpeta {}: {e}", folder.display()))?;
    let batch = file.extension().is_some_and(|e| e != "exe");
    let mut c = command(&file);
    // The standard library quotes for cmd.exe itself when the program is a .cmd file.
    c.args(args).args(texts.iter().map(|t| argument(t, batch && cfg!(windows)))).current_dir(folder);
    run(a.label, c, input, limit, stop)
}
fn exec(a: &Agent, args: &[&str], texts: &[&str], input: &str, folder: &Path, limit: Duration, stop: &Stop) -> Res {
    answer(a, &launch(a, args, texts, input, folder, limit, stop)?)
}
fn answer(a: &Agent, r: &Output) -> Res {
    let out = plain(&r.out);
    if r.code != 0 && r.err.contains("No running T3 Code server") {
        return Err("T3 Code no está abierto. Ábrelo y vuelve a intentarlo.".into());
    }
    if r.code != 0 {
        return Err(format!("{} ha terminado con error {}.\n{}", a.label, r.code, tail(if r.err.is_empty() { &out } else { &r.err }, 1500)));
    }
    Ok(if out.is_empty() { format!("{} ha terminado sin devolver texto.", a.label) } else { tail(&out, 200_000).into() })
}

const LIMIT: Duration = Duration::from_secs(15 * 60);

pub fn task(id: &str, text: &str, edit: bool, folder: &Path, stop: &Stop) -> Res {
    let a = find(id)?;
    let args = if edit { a.edit } else { a.read };
    if id == "t3" {
        return t3_start(a, args, text, folder, LIMIT, stop);
    }
    if a.as_arg { exec(a, args, &[text], "", folder, LIMIT, stop) } else { exec(a, args, &[], text, folder, LIMIT, stop) }
}

const NO_PROJECT: &str = "No T3 Code project";
const T3_LIMIT: Duration = Duration::from_secs(60);

/// T3 Code only works in the folders it has as projects, so the agents' one is added the first time.
fn t3_start(a: &Agent, args: &[&str], text: &str, folder: &Path, limit: Duration, stop: &Stop) -> Res {
    let mut r = launch(a, args, &[], text, folder, limit, stop)?;
    if r.code != 0 && r.err.contains(NO_PROJECT) {
        exec(a, &["project", "add", "."], &[], "", folder, T3_LIMIT, stop)?;
        r = launch(a, args, &[], text, folder, limit, stop)?;
    }
    if r.code == 2 {
        return Err("T3 Code espera tu respuesta en ese hilo. Lo tienes en el panel Hilos.".into());
    }
    if r.code != 0 && r.err.contains("no default model") {
        return Err("T3 Code no sabe qué modelo usar. Elige uno por defecto en sus ajustes, en el apartado Threads, y vuelve a intentarlo.".into());
    }
    answer(a, &r)
}

/// The threads T3 Code has in the agents' folder. The answers are the T3Thread and Turn of shared/types.ts.
pub fn t3(function: &str, thread: Option<&str>, message: &str, folder: &Path, stop: &Stop) -> Res {
    let a = find("t3")?;
    let id = || thread.filter(|t| !t.starts_with('-') && t.len() < 200 && t.chars().all(|c| c.is_ascii_alphanumeric() || ":._-".contains(c))).ok_or("Dato no válido.");
    let json = |args: &[&str]| -> Res<serde_json::Value> {
        let r = launch(a, args, &[], "", folder, T3_LIMIT, stop)?;
        if r.code != 0 && r.err.contains(NO_PROJECT) {
            return Ok(serde_json::json!([])); // nothing there yet
        }
        answer(a, &r)?;
        serde_json::from_slice(&r.out).map_err(|_| "No entiendo lo que ha respondido T3 Code. Puede que necesite actualizarse.".into())
    };
    match function {
        "t3_list" => {
            let all = json(&["thread", "list", "--json"])?;
            let threads: Vec<_> = all.as_array().into_iter().flatten().filter(|t| t["settled"] != true).take(50).map(|t| serde_json::json!({
                "id": t["threadId"], "title": t["title"], "status": t["status"], "waiting": t["waitingForInput"] == true, "at": t["updatedAt"], "link": t["link"],
            })).collect();
            Ok(serde_json::json!(threads).to_string())
        }
        "t3_show" => {
            let all = json(&["thread", "show", id()?, "--messages", "30", "--json"])?;
            let turns: Vec<_> = all["messages"].as_array().into_iter().flatten().filter_map(|m| {
                let text = m["text"].as_str().filter(|t| !t.is_empty())?;
                Some(serde_json::json!({ "role": if m["role"] == "user" { "user" } else { "assistant" }, "content": tail(text, 8000) }))
            }).collect();
            Ok(serde_json::json!(turns).to_string())
        }
        "t3_send" => exec(a, &["thread", "send", id()?, "-"], &[], message, folder, T3_LIMIT, stop).map(|_| "Mensaje enviado a T3 Code.".into()),
        "t3_start" => t3_start(a, &["thread", "start", ".", "-"], message, folder, T3_LIMIT, stop).map(|_| "Hilo empezado en T3 Code.".into()),
        _ => Err(format!("La función «{function}» no existe.")),
    }
}

pub fn info(id: &str, what: &str, folder: &Path, stop: &Stop) -> Res {
    let a = find(id)?;
    let (_, args) = a.info.iter().find(|(name, _)| *name == what).ok_or_else(|| format!("{} no ofrece «{what}».", a.label))?;
    exec(a, args, &[], "", folder, Duration::from_secs(60), stop)
}

/// Plugins and skills, through the agent's own commands. `kind` and `action` are the words of the tables above.
pub fn extend(id: &str, kind: &str, action: &str, name: Option<&str>, folder: &Path, stop: &Stop) -> Res {
    let a = find(id)?;
    let what = format!("{kind} {action}");
    let (_, args) = a.extend.iter().find(|(name, _)| *name == what).ok_or_else(|| format!("{} no ofrece «{what}».", a.label))?;
    let texts = match (action, name) {
        ("listar", _) => vec![],
        (_, None) => return Err(format!("Falta «{}».", "name")),
        ("buscar", Some(words)) => vec![words],
        // Nothing that could be read as an option, nor a folder of this computer.
        (_, Some(name)) if name.starts_with(|c: char| c.is_ascii_alphanumeric() || c == '@') && name.len() <= 200 && name.chars().all(|c| c.is_ascii_alphanumeric() || "@/:._+#-".contains(c)) => vec![name],
        _ => return Err("Ese nombre no vale. Usa el del plugin, «plugin@origen», «usuario/repositorio» o su dirección.".into()),
    };
    let r = launch(a, args, &texts, "", folder, Duration::from_secs(5 * 60), stop)?;
    let said = answer(a, &r)?;
    // Some say everything, also what went wrong, where errors go.
    Ok(if plain(&r.out).is_empty() && !r.err.is_empty() { tail(&r.err, 1500).into() } else { said })
}

pub fn send(id: &str, channel: &str, target: Option<&str>, message: &str, folder: &Path, stop: &Stop) -> Res {
    if channel.is_empty() || !channel.chars().all(|c| c.is_ascii_alphanumeric() || c == '_' || (c == '-' && !channel.starts_with('-'))) {
        return Err("El canal no es válido.".into());
    }
    let a = find(id)?;
    let limit = Duration::from_secs(120);
    match (id, target) {
        ("hermes", _) => {
            let to = target.map_or(channel.to_string(), |t| format!("{channel}:{t}"));
            exec(a, &["send", "--to"], &[&to], message, folder, limit, stop)?
        }
        ("openclaw", Some(target)) => {
            // `--name=value` keeps each text inside its own option.
            let file = which(a.bin).ok_or_else(|| format!("{} no está instalado. Más información en {}", a.label, a.url))?;
            // A .cmd launcher cannot take line breaks, and the text the user approved must not change on the way.
            if cfg!(windows) && file.extension().is_some_and(|e| e != "exe") && format!("{target}{message}").contains(['\r', '\n']) {
                return Err("OpenClaw no admite mensajes de varias líneas en Windows. Escríbelo en una sola.".into());
            }
            exec(a, &["message", "send", "--channel", channel, &format!("--target={target}"), &format!("--message={message}")], &[], "", folder, limit, stop)?
        }
        ("openclaw", None) => return Err("OpenClaw necesita un destinatario.".into()),
        _ => return Err(format!("{} no envía mensajes.", a.label)),
    };
    Ok(format!("Mensaje enviado por {channel}."))
}

#[cfg(test)]
pub mod tests {
    use super::*;
    use std::{path::PathBuf, sync::{LazyLock, Mutex}};

    /// Fake programs, through a .cmd launcher on Windows as npm does, that report what they received.
    pub static BIN: LazyLock<PathBuf> = LazyLock::new(|| {
        let dir = tempfile::tempdir().unwrap().keep();
        let path = std::env::join_paths(std::iter::once(dir.clone()).chain(std::env::split_paths(&std::env::var_os("PATH").unwrap()))).unwrap();
        // SAFETY: set once, before any test here reads it.
        unsafe { std::env::set_var("PATH", path) };
        dir
    });
    /// A program cannot be written while another test starts one: the new process briefly holds the file open.
    pub static ONE_AT_A_TIME: Mutex<()> = Mutex::new(());
    pub fn fake(name: &str, script: &str) {
        let js = BIN.join(format!("{name}.cjs"));
        fs::write(&js, script).unwrap();
        #[cfg(windows)]
        fs::write(BIN.join(format!("{name}.cmd")), format!("@ECHO off\r\nnode \"%~dp0\\{name}.cjs\" %*\r\n")).unwrap();
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let file = BIN.join(name);
            fs::write(&file, format!("#!/bin/sh\nexec node '{}' \"$@\"\n", js.display())).unwrap();
            fs::set_permissions(&file, fs::Permissions::from_mode(0o755)).unwrap();
        }
    }
    const ECHO: &str = "let i='';process.stdin.on('data',d=>i+=d).on('end',()=>console.log(JSON.stringify({args:process.argv.slice(2),stdin:i})))";

    #[test]
    fn tareas_consultas_mensajes_y_fallos() {
        let _guard = ONE_AT_A_TIME.lock();
        let (work, stop) = (tempfile::tempdir().unwrap(), Stop::default());
        let dir = work.path();
        let json = |r: Res| serde_json::from_str::<serde_json::Value>(&r.unwrap()).unwrap();
        let evil = "hola \"&echo HACKED>hacked.txt&\" %PATH% $(touch x) `id`\nsegunda línea ñ";

        fake("codex", ECHO);
        let r = json(task("codex", evil, false, dir, &stop));
        assert_eq!(r["stdin"], evil);
        assert!(r["args"].to_string().contains("read-only"));
        assert!(json(task("codex", "x", true, dir, &stop))["args"].to_string().contains("workspace-write"));

        for (id, denial) in [("copilot", "--deny-tool=write"), ("grok", "Edit")] {
            fake(id, ECHO);
            assert!(json(task(id, "x", false, dir, &stop))["args"].to_string().contains(denial));
            assert!(!json(task(id, "x", true, dir, &stop))["args"].to_string().contains(denial));
        }

        fake("hermes", ECHO);
        let r = json(task("hermes", evil, false, dir, &stop));
        assert_eq!(r["args"].as_array().unwrap().len(), 2);
        assert!(r["args"][1].as_str().unwrap().contains("segunda línea ñ") && r["args"][1].as_str().unwrap().contains("%PATH%"));
        assert!(!dir.join("hacked.txt").exists() && !dir.join("x").exists());
        assert_eq!(json(task("hermes", "--yolo", false, dir, &stop))["args"][1], " --yolo");

        fake("aider", ECHO);
        for order in ["!touch x", "/run touch x"] {
            assert_eq!(json(task("aider", order, false, dir, &stop))["args"].as_array().unwrap().last().unwrap(), &format!(" {order}"));
        }

        fake("openclaw", ECHO);
        assert_eq!(json(info("openclaw", "estado", dir, &stop))["args"][0], "health");
        assert!(info("openclaw", "destinos", dir, &stop).unwrap_err().contains("no ofrece"));
        let extend = |id: &str, kind: &str, action: &str, name: Option<&str>| extend(id, kind, action, name, dir, &stop);
        assert_eq!(json(extend("openclaw", "plugin", "quitar", Some("@ana/x")))["args"], serde_json::json!(["plugins", "uninstall", "--force", "@ana/x"]));
        assert_eq!(json(extend("openclaw", "habilidad", "buscar", Some("--x y")))["args"][2], " --x y");
        assert_eq!(json(extend("codex", "plugin", "listar", Some("sobra")))["args"], serde_json::json!(["plugin", "list"]));
        assert!(extend("codex", "habilidad", "instalar", Some("x")).unwrap_err().contains("no ofrece"));
        for bad in ["--force", "a b", "a;b", "a&calc", "a%PATH%", "../x", ""] {
            assert!(extend("codex", "plugin", "instalar", Some(bad)).unwrap_err().contains("no vale"), "{bad}");
        }
        assert!(extend("codex", "plugin", "instalar", None).unwrap_err().contains("Falta"));
        assert_eq!(send("openclaw", "telegram", Some("@ana"), "--hola", dir, &stop).unwrap(), "Mensaje enviado por telegram.");
        assert_eq!(send("openclaw", "telegram", Some("@ana"), "dos\nlíneas", dir, &stop).is_err(), cfg!(windows));
        assert!(send("hermes", "telegram", None, "hola", dir, &stop).is_ok());
        for bad in ["a b;", "", "--x"] {
            assert!(send("hermes", bad, None, "x", dir, &stop).unwrap_err().contains("canal"));
        }

        // Knows no project until it is added, asks when told to, and says what it has received.
        fake("t3", r#"const fs=require('fs'),a=process.argv.slice(2),what=a.slice(0,2).join(' ');let i='';
            if(what=='project add'){fs.writeFileSync('proyecto',a[2]);return}
            if(what!='thread send'&&what!='thread show'&&!fs.existsSync('proyecto')){console.error("No T3 Code project matches '.'. Pass a project id or a path inside a project.");process.exit(1)}
            if(what=='thread list')console.log(JSON.stringify([{threadId:'mcp:a1',title:'Uno',status:'running',waitingForInput:false,settled:false,updatedAt:'x',link:'l'},{threadId:'b',settled:true}]));
            else if(what=='thread show')console.log(JSON.stringify({thread:{},messages:[{role:'user',text:'hola'},{role:'assistant',text:''},{role:'assistant',text:a[2]}],error:null}));
            else process.stdin.on('data',d=>i+=d).on('end',()=>{if(i=='pregunta')process.exit(2);if(i=='cerrado'){console.error('No running T3 Code server uses /x. Start T3 Code, then retry.');process.exit(1)}if(i=='modelo'){console.error('Pass modelSelection: the project has no default model.');process.exit(1)}fs.writeFileSync('recibido',JSON.stringify([a,i]));console.log('Hecho')})"#);
        let t3 = |what: &str, thread: Option<&str>, message: &str| t3(what, thread, message, dir, &stop);
        assert_eq!(t3("t3_list", None, "").unwrap(), "[]");
        assert_eq!(t3("t3_start", None, evil).unwrap(), "Hilo empezado en T3 Code.");
        assert_eq!(serde_json::from_str::<serde_json::Value>(&fs::read_to_string(dir.join("recibido")).unwrap()).unwrap(), serde_json::json!([["thread", "start", ".", "-"], evil]));
        let r = json(t3("t3_list", None, ""));
        assert_eq!((r.as_array().unwrap().len(), &r[0]["id"], &r[0]["waiting"]), (1, &"mcp:a1".into(), &false.into()));
        assert_eq!(json(t3("t3_show", Some("mcp:a1"), "")), serde_json::json!([{ "role": "user", "content": "hola" }, { "role": "assistant", "content": "mcp:a1" }]));
        assert_eq!(t3("t3_send", Some("mcp:a1"), "sigue").unwrap(), "Mensaje enviado a T3 Code.");
        for bad in [None, Some("--fresh"), Some("a b"), Some("a&calc")] {
            assert!(t3("t3_send", bad, "x").is_err());
        }
        assert_eq!(task("t3", "haz algo", false, dir, &stop).unwrap(), "Hecho");
        assert!(task("t3", "pregunta", false, dir, &stop).unwrap_err().contains("espera tu respuesta"));
        assert!(t3("t3_start", None, "cerrado").unwrap_err().contains("no está abierto"));
        assert!(t3("t3_start", None, "modelo").unwrap_err().contains("qué modelo usar"));

        fake("codex", "console.error('sin sesión');process.exit(3)");
        let e = task("codex", "x", false, dir, &stop).unwrap_err();
        assert!(e.contains("error 3") && e.contains("sin sesión"), "{e}");
        assert!(task("nadie", "x", false, dir, &stop).unwrap_err().contains("No conozco"));

        fake("codex", "setInterval(()=>{},1000)");
        std::thread::scope(|s| {
            let job = s.spawn(|| task("codex", "x", false, dir, &stop));
            std::thread::sleep(Duration::from_millis(500));
            stop.all();
            assert!(job.join().unwrap().unwrap_err().contains("cancelada"));
        });
        assert!(exec(find("codex").unwrap(), &[], &[], "", dir, Duration::from_millis(300), &stop).unwrap_err().contains("tiempo máximo"));
    }
}
