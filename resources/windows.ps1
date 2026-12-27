# Fixed script: the action and title arrive as environment variables and are only ever compared, never evaluated.
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false
Add-Type @'
using System;
using System.Collections.Generic;
using System.Globalization;
using System.Runtime.InteropServices;
using System.Text;

public class Win { public IntPtr H; public string Title; public string App; public uint Pid; }

public static class Desk {
  delegate bool Cb(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumWindows(Cb c, IntPtr l);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] static extern IntPtr GetWindow(IntPtr h, uint c);
  [DllImport("user32.dll")] static extern int GetWindowLong(IntPtr h, int i);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint p);
  [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h, int a, out int v, int s);
  [DllImport("user32.dll")] public static extern bool IsWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] public static extern bool IsZoomed(IntPtr h);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int c);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern void SwitchToThisWindow(IntPtr h, bool alt);
  [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr h, uint m, IntPtr w, IntPtr l);

  // Top to bottom, only what the user would see in Alt+Tab.
  public static List<Win> All() {
    var list = new List<Win>();
    EnumWindows((h, l) => {
      if (!IsWindowVisible(h) || GetWindow(h, 4) != IntPtr.Zero || (GetWindowLong(h, -20) & 0x80) != 0) return true;
      int cloaked = 0;
      DwmGetWindowAttribute(h, 14, out cloaked, 4);
      var s = new StringBuilder(300);
      GetWindowText(h, s, 300);
      if (cloaked != 0 || s.Length == 0 || s.ToString() == "Program Manager") return true;
      uint pid; GetWindowThreadProcessId(h, out pid);
      string app = "";
      try { app = System.Diagnostics.Process.GetProcessById((int)pid).ProcessName; } catch { }
      list.Add(new Win { H = h, Title = s.ToString(), App = app, Pid = pid });
      return true;
    }, IntPtr.Zero);
    return list;
  }
  public static bool Has(string text, string q) {
    return CultureInfo.InvariantCulture.CompareInfo.IndexOf(text, q, CompareOptions.IgnoreCase | CompareOptions.IgnoreNonSpace) >= 0;
  }
}
'@

$action = $env:JARVIS_ACTION
$query = $env:JARVIS_TITLE
$all = [Desk]::All()
function Finish($ok, $title) { @{ ok = $ok; title = $title } | ConvertTo-Json -Compress; exit }

if ($action -eq 'list') {
  ConvertTo-Json -Compress @{ ok = $true; windows = @($all | Where-Object { $_.Pid -ne $env:JARVIS_PID } | ForEach-Object { "$($_.Title) ($($_.App))" }) }
  exit
}

if ($query -match '^#(\d+)$') { $w = $all | Where-Object { $_.H -eq [IntPtr][long]$Matches[1] } | Select-Object -First 1 }
elseif ($query) { $w = $all | Where-Object { [Desk]::Has($_.Title, $query) -or [Desk]::Has($_.App, $query) } | Select-Object -First 1 }
else {
  # "The window" is the one in front, never JARVIS itself, which may have just taken the focus.
  $open = @($all | Where-Object { $_.Pid -ne $env:JARVIS_PID -and -not [Desk]::IsIconic($_.H) })
  $front = [Desk]::GetForegroundWindow()
  $w = if ($action -eq 'switch' -and $open.Count -gt 1 -and $open[0].H -eq $front) { $open[1] } else { $open | Select-Object -First 1 }
}
if (-not $w) { Finish $false '' }

switch ($action) {
  'find' { ConvertTo-Json -Compress @{ ok = $true; title = $w.Title; id = "#$($w.H)" }; exit }
  'minimize' { [void][Desk]::ShowWindow($w.H, 6); Start-Sleep -Milliseconds 150; Finish ([Desk]::IsIconic($w.H)) $w.Title }
  'maximize' { [void][Desk]::ShowWindow($w.H, 3); Start-Sleep -Milliseconds 150; Finish ([Desk]::IsZoomed($w.H)) $w.Title }
  'switch' {
    if ([Desk]::IsIconic($w.H)) { [void][Desk]::ShowWindow($w.H, 9) }
    [Desk]::SwitchToThisWindow($w.H, $true)
    Start-Sleep -Milliseconds 200
    Finish ([Desk]::GetForegroundWindow() -eq $w.H) $w.Title
  }
  'close' {
    [void][Desk]::PostMessage($w.H, 0x10, [IntPtr]::Zero, [IntPtr]::Zero)
    for ($i = 0; $i -lt 20 -and [Desk]::IsWindow($w.H); $i++) { Start-Sleep -Milliseconds 100 }
    Finish (-not [Desk]::IsWindow($w.H)) $w.Title
  }
}
