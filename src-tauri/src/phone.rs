//! An Android phone over adb. The model works with the names on the screen, not with pixels.
use crate::{desktop::Res, process::{Stop, command, plain, run, tail, which}, text::fold};
use base64::{Engine, prelude::BASE64_STANDARD};
use serde::Serialize;
use std::time::Duration;

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct Element { label: String, x: i32, y: i32 }
#[derive(Serialize)]
pub struct Screen { pub elements: Vec<Element>, image: String }

fn adb(args: &[&str], stop: &Stop) -> Res<Vec<u8>> {
    let file = which("adb").ok_or("Falta adb. Instala las «platform-tools» de Android en el ordenador.")?;
    let mut c = command(&file);
    c.args(args);
    let r = run("adb", c, "", Duration::from_secs(20), stop)?;
    if r.code == 0 { Ok(r.out) } else { Err(format!("El teléfono ha fallado: {}", tail(if r.err.is_empty() { "sin detalles" } else { &r.err }, 400))) }
}

/// adb joins everything into one line for the phone's own shell, so text is quoted for that shell.
fn quote(text: &str) -> String {
    format!("'{}'", text.replace('\'', r"'\''"))
}

fn connected(stop: &Stop) -> Res<()> {
    let list = plain(&adb(&["devices"], stop)?);
    let states: Vec<_> = list.lines().skip(1).filter_map(|l| l.split_whitespace().nth(1)).collect();
    match states.as_slice() {
        ["device"] => Ok(()),
        [] => Err("No hay ningún teléfono conectado. Conéctalo por USB y activa la depuración USB en las opciones de desarrollador.".into()),
        ["unauthorized"] => Err("El teléfono espera tu permiso. Acepta la depuración USB en su pantalla.".into()),
        [_] => Err("El teléfono no responde. Desconéctalo y vuelve a conectarlo.".into()),
        _ => Err("Hay varios teléfonos conectados. Deja solo uno.".into()),
    }
}

fn attribute(node: &str, name: &str) -> String {
    let value = node.split_once(&format!(" {name}=\"")).and_then(|(_, rest)| rest.split_once('"')).map_or("", |(v, _)| v);
    value.replace("&#10;", " ").replace("&quot;", "\"").replace("&apos;", "'").replace("&lt;", "<").replace("&gt;", ">").replace("&amp;", "&").trim().to_string()
}
/// What uiautomator says is on the screen: everything with a name, and where its centre is.
fn parse(xml: &str) -> Vec<Element> {
    let mut found: Vec<Element> = Vec::new();
    for node in xml.split("<node").skip(1) {
        let node = node.split_once('>').map_or(node, |(n, _)| n);
        let label = Some(attribute(node, "text")).filter(|t| !t.is_empty()).unwrap_or_else(|| attribute(node, "content-desc"));
        let edges: Vec<i32> = attribute(node, "bounds").split(['[', ']', ',']).filter_map(|n| n.parse().ok()).collect();
        if let (false, [left, top, right, bottom]) = (label.is_empty(), edges.as_slice()) {
            let e = Element { label: label.chars().take(120).collect(), x: (left + right) / 2, y: (top + bottom) / 2 };
            if right > left && bottom > top && !found.contains(&e) {
                found.push(e);
            }
        }
    }
    found
}
fn elements(stop: &Stop) -> Res<Vec<Element>> {
    let xml = adb(&["exec-out", "uiautomator", "dump", "/dev/tty"], stop)?;
    Ok(parse(&String::from_utf8_lossy(&xml)))
}

pub fn look(stop: &Stop) -> Res<Screen> {
    connected(stop)?;
    let image = BASE64_STANDARD.encode(adb(&["exec-out", "screencap", "-p"], stop)?);
    Ok(Screen { elements: elements(stop)?, image })
}

/// One exact match, or one partial match. Anything else is a question for the user.
pub fn pick<T: Clone>(all: &[T], name: impl Fn(&T) -> String, wanted: &str, missing: &str) -> Res<T> {
    let wanted = fold(wanted);
    let with = |test: &dyn Fn(&str) -> bool| all.iter().filter(|e| test(&fold(&name(e)))).cloned().collect::<Vec<_>>();
    let exact = with(&|n| n == wanted);
    let hits = if exact.is_empty() { with(&|n| n.contains(&wanted)) } else { exact };
    match hits.as_slice() {
        [one] => Ok(one.clone()),
        [] => Err(missing.into()),
        many => Err(format!("Hay varias coincidencias con «{wanted}»: {}. Dime cuál.", many.iter().take(5).map(&name).collect::<Vec<_>>().join(", "))),
    }
}

pub fn act(action: &str, target: &str, stop: &Stop) -> Res {
    connected(stop)?;
    let missing = format!("No encuentro «{target}» en el teléfono.");
    let shell = |line: String| adb(&["shell", &line], stop);
    match action {
        "tocar" => {
            let e = pick(&elements(stop)?, |e| e.label.clone(), target, &missing)?;
            shell(format!("input tap {} {}", e.x, e.y))?;
            Ok(format!("He tocado «{}» en el teléfono.", e.label))
        }
        // Only the phone panel uses this one: the user clicks on the picture.
        "punto" => {
            let point = target.split_once(' ').and_then(|(x, y)| Some((x.parse::<u16>().ok()?, y.parse::<u16>().ok()?))).ok_or("Punto no válido.")?;
            shell(format!("input tap {} {}", point.0, point.1)).map(|_| "Hecho.".into())
        }
        "escribir" => {
            if target.is_empty() || !target.chars().all(|c| c == ' ' || c.is_ascii_graphic()) {
                return Err("Android solo admite por este medio texto sin acentos, eñes ni emojis.".into());
            }
            // Android reads «%s» as a space and has no way to write it, so the two letters go separately.
            let parts: Vec<_> = target.replace("%s", "%\0s").split('\0').map(|p| format!("input text {}", quote(&p.replace(' ', "%s")))).collect();
            shell(parts.join(" && "))?;
            Ok("He escrito el texto en el teléfono.".into())
        }
        "deslizar arriba" | "deslizar abajo" | "deslizar izquierda" | "deslizar derecha" => {
            let size = plain(&shell("wm size".into())?);
            let (w, h) = size.lines().last().and_then(|l| l.rsplit_once(' ')).and_then(|(_, s)| s.split_once('x'))
                .and_then(|(w, h)| Some((w.parse::<i32>().ok()?, h.parse::<i32>().ok()?))).ok_or("No sé el tamaño de la pantalla del teléfono.")?;
            let (near, far) = (|n: i32| n / 4, |n: i32| n * 3 / 4);
            let (x1, y1, x2, y2) = match action {
                "deslizar arriba" => (w / 2, far(h), w / 2, near(h)),
                "deslizar abajo" => (w / 2, near(h), w / 2, far(h)),
                "deslizar izquierda" => (far(w), h / 2, near(w), h / 2),
                _ => (near(w), h / 2, far(w), h / 2),
            };
            shell(format!("input swipe {x1} {y1} {x2} {y2} 250"))?;
            Ok("He deslizado la pantalla del teléfono.".into())
        }
        "atras" => shell("input keyevent KEYCODE_BACK".into()).map(|_| "He vuelto atrás en el teléfono.".into()),
        "inicio" => shell("input keyevent KEYCODE_HOME".into()).map(|_| "He ido a la pantalla de inicio del teléfono.".into()),
        "abrir" => {
            let list = plain(&shell("cmd package query-activities --brief -a android.intent.action.MAIN -c android.intent.category.LAUNCHER".into())?);
            let mut apps: Vec<String> = list.lines().filter_map(|l| l.trim().split_once('/').map(|(package, _)| package.to_string())).collect();
            apps.sort();
            apps.dedup();
            // "whatsapp" is the last part of com.whatsapp.
            let package = pick(&apps, |p| p.rsplit('.').next().unwrap_or(p).to_string(), target, &missing).or_else(|_| pick(&apps, |p| p.clone(), target, &missing))?;
            shell(format!("monkey -p {} -c android.intent.category.LAUNCHER 1", quote(&package)))?;
            Ok(format!("He abierto {package} en el teléfono."))
        }
        _ => Err("No conozco esa acción del teléfono.".into()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::agents::tests::{BIN, ONE_AT_A_TIME, fake};

    #[test]
    fn mira_y_toca_por_nombre() {
        let _guard = ONE_AT_A_TIME.lock();
        let log = BIN.join("adb.log");
        fake("adb", &format!(r#"const a=process.argv.slice(2),l=a.at(-1);
require('fs').appendFileSync({log:?}, l+'\n');
if(a[0]==='devices')console.log('List of devices attached\nABC\tdevice\n');
else if(l==='-p')process.stdout.write(Buffer.from([137,80,78,71]));
else if(l==='/dev/tty')console.log(`<?xml version='1.0'?><hierarchy><node text="" bounds="[0,0][100,200]"><node text="Enviar" content-desc="" bounds="[10,20][30,40]" /><node text="" content-desc="Atr&amp;ás" bounds="[0,0][20,10]" /></node></hierarchy>UI hierchary dumped`);
else if(l==='wm size')console.log('Physical size: 1080x2400');
else if(l.startsWith('cmd package'))console.log('com.whatsapp/.Main\ncom.google.android.youtube/.Home\ncom.google.android.apps.youtube.music/.Home');"#));
        let stop = Stop::default();
        let screen = look(&stop).unwrap();
        assert_eq!(screen.elements, [Element { label: "Enviar".into(), x: 20, y: 30 }, Element { label: "Atr&ás".into(), x: 10, y: 5 }]);
        assert_eq!(screen.image, "iVBORw==");
        assert_eq!(act("tocar", "enviar", &stop).unwrap(), "He tocado «Enviar» en el teléfono.");
        assert!(act("tocar", "pagar", &stop).unwrap_err().contains("No encuentro"));
        act("punto", "5 6", &stop).unwrap();
        assert!(act("punto", "5 6;id", &stop).is_err());
        act("deslizar arriba", "", &stop).unwrap();
        act("abrir", "WhatsApp", &stop).unwrap();
        assert_eq!(act("abrir", "youtube", &stop).unwrap(), "He abierto com.google.android.youtube en el teléfono.");
        act("escribir", "it's; rm -rf /", &stop).unwrap();
        act("escribir", "a %s", &stop).unwrap();
        assert!(act("escribir", "año", &stop).unwrap_err().contains("acentos"));
        let sent = std::fs::read_to_string(&log).unwrap();
        for line in ["input tap 20 30", "input tap 5 6", "input swipe 540 1800 540 600 250", "monkey -p 'com.whatsapp' -c android.intent.category.LAUNCHER 1", r"input text 'it'\''s;%srm%s-rf%s/'", "input text 'a%s%' && input text 's'"] {
            assert!(sent.lines().any(|l| l == line), "{line}\n{sent}");
        }
    }
}
