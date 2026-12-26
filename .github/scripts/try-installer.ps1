# Install the setup EXE for this account, start the app twice and check that its window opens, stays open
# and comes back where it was left. For a throwaway machine: it closes the app by force.
param(
    [Parameter(Mandatory)] [string] $Setup,
    [string] $Picture
)
$ErrorActionPreference = 'Stop'

Add-Type -AssemblyName System.Drawing
Add-Type -Namespace Try -Name Window -MemberDefinition @'
[StructLayout(LayoutKind.Sequential)] public struct Rect { public int Left, Top, Right, Bottom; }
[DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr window, out Rect rect);
[DllImport("user32.dll")] public static extern bool MoveWindow(IntPtr window, int x, int y, int width, int height, bool repaint);
[DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr window);
[DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
'@
[void][Try.Window]::SetProcessDPIAware()

function Start-App {
    $app = Start-Process $exe -PassThru
    foreach ($try in 1..60) {
        Start-Sleep 1
        $app.Refresh()
        if ($app.HasExited) { throw "The app ended with code $($app.ExitCode)" }
        if ($app.MainWindowHandle -ne 0) { break }
    }
    if ($app.MainWindowHandle -eq 0) { throw 'No window after 60 seconds' }
    # Time for the page to load and for a late crash.
    Start-Sleep 10
    $app.Refresh()
    if ($app.HasExited) { throw "The app ended with code $($app.ExitCode)" }
    if ($app.MainWindowTitle -notlike 'Stage Floor*') { throw "The window is called '$($app.MainWindowTitle)'" }
    $app
}

function Get-Place ($App) {
    $r = [Try.Window+Rect]::new()
    if (-not [Try.Window]::GetWindowRect($App.MainWindowHandle, [ref]$r)) { throw 'The window has no position' }
    "$($r.Left),$($r.Top) $($r.Right - $r.Left)x$($r.Bottom - $r.Top)"
}

function Stop-App ($App) {
    # The app stays in the tray when its window closes, so end it with everything it started.
    & taskkill.exe /PID $App.Id /T /F | Out-Null
    $App.WaitForExit(10000) | Out-Null
    Start-Sleep 2
}

$installer = Start-Process (Resolve-Path $Setup) -ArgumentList '/S' -Wait -PassThru
if ($installer.ExitCode) { throw "The installer ended with code $($installer.ExitCode)" }
$exe = Join-Path $env:LOCALAPPDATA 'Stage-Floor\stage-floor.exe'
if (-not (Test-Path $exe)) { throw "The installer did not put the app at $exe" }

$app = Start-App
"First start: $(Get-Place $app)"
$hive = foreach ($try in 1..20) {
    try { Invoke-RestMethod 'http://127.0.0.1:3774/api/hive/health' -TimeoutSec 5; break } catch { Start-Sleep 1 }
}
# On a first start the app may wait for a choice before it starts Hive, so this is only reported.
if ($hive.service -eq 'stagefloor-hive') { 'Hive answers' } else { 'Hive was not started' }

if ($Picture) {
    [void][Try.Window]::SetForegroundWindow($app.MainWindowHandle)
    Start-Sleep 1
    $r = [Try.Window+Rect]::new()
    [void][Try.Window]::GetWindowRect($app.MainWindowHandle, [ref]$r)
    $bitmap = [Drawing.Bitmap]::new($r.Right - $r.Left, $r.Bottom - $r.Top)
    $graphics = [Drawing.Graphics]::FromImage($bitmap)
    $graphics.CopyFromScreen($r.Left, $r.Top, 0, 0, $bitmap.Size)
    $graphics.Dispose()
    $bitmap.Save($Picture)
    $bitmap.Dispose()
}

[void][Try.Window]::MoveWindow($app.MainWindowHandle, 40, 30, 940, 660, $true)
Start-Sleep 5
$left = Get-Place $app
Stop-App $app

$app = Start-App
$found = Get-Place $app
Stop-App $app
"Left at $left, opened at $found"
if ($left -ne $found) { throw 'The window did not open where it was left' }
