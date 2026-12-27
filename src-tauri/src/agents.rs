//! Terminal agents: Claude Code, Codex, Hermes, OpenClaw and the rest.
use crate::{desktop::Res, process::{Stop, command, plain, run, tail, which}};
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
}

const NONE: Agent = Agent { id: "", label: "", bin: "", read: &[], edit: &[], as_arg: false, own_permissions: false, url: "", info: &[] };
const AGENTS: &[Agent] = &[
    Agent { id: "claude", label: "Claude Code", bin: "claude", url: "https://code.claude.com",
        read: &["-p", "--permission-mode", "plan"], edit: &["-p", "--permission-mode", "acceptEdits"], ..NONE },
    Agent { id: "codex", label: "Codex", bin: "codex", url: "https://github.com/openai/codex",
        read: &["exec", "--skip-git-repo-check", "--color", "never", "--sandbox", "read-only", "-"],
        edit: &["exec", "--skip-git-repo-check", "--color", "never", "--sandbox", "workspace-write", "-"], ..NONE },
    Agent { id: "opencode", label: "OpenCode", bin: "opencode", url: "https://opencode.ai",
        read: &["run", "--agent", "plan"], edit: &["run"], ..NONE },
    Agent { id: "gemini", label: "Gemini CLI", bin: "gemini", url: "https://github.com/google-gemini/gemini-cli",
        read: &["--skip-trust", "--approval-mode", "plan"], edit: &["--skip-trust", "--approval-mode", "auto_edit"], ..NONE },
    Agent { id: "copilot", label: "GitHub Copilot CLI", bin: "copilot", url: "https://github.com/github/copilot-cli",
        // Denials win over whatever the user has allowed for good.
        read: &["-s", "--no-ask-user", "--deny-tool=write", "--deny-tool=shell"], edit: &["-s", "--no-ask-user", "--allow-tool=write"], ..NONE },
    Agent { id: "aider", label: "Aider", bin: "aider", url: "https://aider.chat", as_arg: true,
        read: &["--yes", "--no-git", "--no-pretty", "--dry-run", "--message"], edit: &["--yes", "--no-git", "--no-pretty", "--message"], ..NONE },
    Agent { id: "grok", label: "Grok CLI", bin: "grok", url: "https://docs.grok.com/build", as_arg: true,
        read: &["--deny", "Edit", "--deny", "Bash", "--deny", "MCPTool", "-p"], edit: &["--always-approve", "-p"], ..NONE },
    Agent { id: "hermes", label: "Hermes Agent", bin: "hermes", url: "https://github.com/NousResearch/hermes-agent", as_arg: true,
        read: &["-z"], edit: &["-z"], own_permissions: true,
        info: &[("estado", &["status"]), ("habilidades", &["skills", "list"]), ("programadas", &["cron", "list"]), ("destinos", &["send", "--list"])] },
    Agent { id: "openclaw", label: "OpenClaw (Moltbot)", bin: "openclaw", url: "https://openclaw.ai",
        read: &["agent", "--session-key", "jarvis", "--message-file", "-"], edit: &["agent", "--session-key", "jarvis", "--message-file", "-"],
        own_permissions: true,
        info: &[("estado", &["health"]), ("habilidades", &["skills", "list", "--eligible"]), ("programadas", &["cron", "list"])], ..NONE },
];

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentInfo { pub id: &'static str, label: &'static str, pub installed: bool, own_permissions: bool, info: Vec<&'static str>, url: &'static str }

pub fn list() -> Vec<AgentInfo> {
    AGENTS.iter().map(|a| AgentInfo {
        id: a.id, label: a.label, installed: which(a.bin).is_some(), own_permissions: a.own_permissions,
        info: a.info.iter().map(|(name, _)| *name).collect(), url: a.url,
    }).collect()
}

fn find(id: &str) -> Res<&'static Agent> {
    AGENTS.iter().find(|a| a.id == id).ok_or_else(|| format!("No conozco el agente «{id}»."))
}

/// A task must not be read as an option, and a .cmd launcher (npm on Windows) cannot take line breaks.
fn argument(text: &str, batch: bool) -> String {
    let text = if text.starts_with('-') { format!(" {text}") } else { text.into() };
    if batch { text.replace(['\r', '\n'], " ") } else { text }
}

fn exec(a: &Agent, args: &[&str], texts: &[&str], input: &str, folder: &Path, limit: Duration, stop: &Stop) -> Res {
    let file = which(a.bin).ok_or_else(|| format!("{} no está instalado. Más información en {}", a.label, a.url))?;
    fs::create_dir_all(folder).map_err(|e| format!("No puedo usar la carpeta {}: {e}", folder.display()))?;
    let batch = file.extension().is_some_and(|e| e != "exe");
    let mut c = command(&file);
    // The standard library quotes for cmd.exe itself when the program is a .cmd file.
    c.args(args).args(texts.iter().map(|t| argument(t, batch && cfg!(windows)))).current_dir(folder);
    let r = run(a.label, c, input, limit, stop)?;
    let out = plain(&r.out);
    if r.code != 0 {
        return Err(format!("{} ha terminado con error {}.\n{}", a.label, r.code, tail(if r.err.is_empty() { &out } else { &r.err }, 1500)));
    }
    Ok(if out.is_empty() { format!("{} ha terminado sin devolver texto.", a.label) } else { tail(&out, 200_000).into() })
}

const LIMIT: Duration = Duration::from_secs(15 * 60);

pub fn task(id: &str, text: &str, edit: bool, folder: &Path, stop: &Stop) -> Res {
    let a = find(id)?;
    let args = if edit { a.edit } else { a.read };
    if a.as_arg { exec(a, args, &[text], "", folder, LIMIT, stop) } else { exec(a, args, &[], text, folder, LIMIT, stop) }
}

pub fn info(id: &str, what: &str, folder: &Path, stop: &Stop) -> Res {
    let a = find(id)?;
    let (_, args) = a.info.iter().find(|(name, _)| *name == what).ok_or_else(|| format!("{} no ofrece «{what}».", a.label))?;
    exec(a, args, &[], "", folder, Duration::from_secs(60), stop)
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

        fake("openclaw", ECHO);
        assert_eq!(json(info("openclaw", "estado", dir, &stop))["args"][0], "health");
        assert!(info("openclaw", "destinos", dir, &stop).unwrap_err().contains("no ofrece"));
        assert_eq!(send("openclaw", "telegram", Some("@ana"), "--hola", dir, &stop).unwrap(), "Mensaje enviado por telegram.");
        assert_eq!(send("openclaw", "telegram", Some("@ana"), "dos\nlíneas", dir, &stop).is_err(), cfg!(windows));
        assert!(send("hermes", "telegram", None, "hola", dir, &stop).is_ok());
        for bad in ["a b;", "", "--x"] {
            assert!(send("hermes", bad, None, "x", dir, &stop).unwrap_err().contains("canal"));
        }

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
