use crate::desktop::Res;
use serde::Serialize;
use std::path::Path;
use sysinfo::{Disks, MINIMUM_CPU_UPDATE_INTERVAL, System};

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Info { os: String, host: String, cpu: String, cores: usize, cpu_load: u32, mem_total: u64, mem_free: u64, disk_total: u64, disk_free: u64, gpu: String, uptime: u64 }

#[cfg(windows)]
fn gpu() -> String {
    use windows::Win32::Graphics::Gdi::{DISPLAY_DEVICEW, EnumDisplayDevicesW};
    let mut names: Vec<String> = Vec::new();
    let mut d = DISPLAY_DEVICEW { cb: size_of::<DISPLAY_DEVICEW>() as u32, ..Default::default() };
    for i in 0.. {
        if !unsafe { EnumDisplayDevicesW(None, i, &mut d, 0) }.as_bool() {
            break;
        }
        let end = d.DeviceString.iter().position(|c| *c == 0).unwrap_or(0);
        let name = String::from_utf16_lossy(&d.DeviceString[..end]);
        if !name.is_empty() && !names.contains(&name) {
            names.push(name);
        }
    }
    if names.is_empty() { "no identificada".into() } else { names.join(", ") }
}
#[cfg(not(windows))]
fn gpu() -> String {
    let out = crate::process::which("lspci").and_then(|f| crate::process::command(&f).arg("-mm").output().ok()).map(|o| o.stdout).unwrap_or_default();
    Some(cards(&String::from_utf8_lossy(&out))).filter(|c| !c.is_empty()).unwrap_or("no identificada".into())
}
/// 00:02.0 "VGA compatible controller" "Intel Corporation" "UHD Graphics 630" …
#[cfg(not(windows))]
fn cards(list: &str) -> String {
    list.lines().filter_map(|line| {
        let parts: Vec<_> = line.split('"').collect();
        let kind = parts.get(1)?;
        ["VGA", "3D", "Display"].iter().any(|k| kind.starts_with(k)).then_some(format!("{} {}", parts.get(3)?, parts.get(5)?))
    }).collect::<Vec<_>>().join(", ")
}
#[cfg(all(test, not(windows)))]
#[test]
fn reconoce_las_tarjetas_graficas() {
    let list = "00:00.0 \"Host bridge\" \"Intel Corporation\" \"8th Gen\" -r07\n00:02.0 \"VGA compatible controller\" \"Intel Corporation\" \"UHD Graphics 630\" \"HP\"\n01:00.0 \"3D controller\" \"NVIDIA Corporation\" \"GP107M\" -ra1";
    assert_eq!(cards(list), "Intel Corporation UHD Graphics 630, NVIDIA Corporation GP107M");
}

pub fn info(home: &Path) -> Res<Info> {
    let failed = |e: sysinfo::Error| format!("No puedo leer los datos del sistema: {e}");
    let mut s = System::new().map_err(failed)?;
    s.refresh_memory();
    s.refresh_cpu_all();
    std::thread::sleep(MINIMUM_CPU_UPDATE_INTERVAL);
    s.refresh_cpu_all();
    let disks = Disks::new_with_refreshed_list().map_err(failed)?;
    // The disk with the user's folder: the longest mount point that contains it.
    let disk = disks.iter().filter(|d| home.starts_with(d.mount_point())).max_by_key(|d| d.mount_point().as_os_str().len());
    let unknown = || "desconocido".to_string();
    Ok(Info {
        os: System::long_os_version().unwrap_or_else(|_| unknown()), host: System::host_name().unwrap_or_else(|_| unknown()),
        cpu: s.cpus().first().map_or_else(unknown, |c| c.brand().trim().into()), cores: s.cpus().len(),
        cpu_load: s.global_cpu_usage().round() as u32, mem_total: s.total_memory(), mem_free: s.available_memory(),
        disk_total: disk.map_or(0, |d| d.total_space()), disk_free: disk.map_or(0, |d| d.available_space()),
        gpu: gpu(), uptime: System::uptime().unwrap_or(0),
    })
}
