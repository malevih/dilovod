<#
dilovod.exe (relay/panel) on a real Windows: no console, the panel's window is seen, arguments, errors, a task.
Run: powershell -NoProfile -File deploy/tests/launcher.windows.ps1 <path to dilovod.exe>
#>
param([Parameter(Mandatory)][string]$Exe)
$ErrorActionPreference = 'Stop'; Set-StrictMode -Version 2
$failed = 0
function Check([string]$Name, [bool]$Ok) {
    if ($Ok) { Write-Output "ok   $Name" } else { Write-Output "FAIL $Name"; $script:failed++ }
}
function Invoke-Exe([string]$Folder, [string]$Arguments) {
    <# Exit code, or 'hangs' after a minute #>
    $p = [Diagnostics.Process]::Start((New-Object Diagnostics.ProcessStartInfo((Join-Path $Folder 'dilovod.exe'), $Arguments) -Property @{ UseShellExecute = $false }))
    if (-not $p.WaitForExit(60000)) { $p.Kill(); return 'hangs' }
    return $p.ExitCode
}
$base = Join-Path ([IO.Path]::GetTempPath()) "Діловод тест $(Get-Random)"
$fake = Join-Path $base 'a'; $alone = Join-Path $base 'b'; $real = Join-Path $base 'c'; $data = Join-Path $base 'data'
New-Item -ItemType Directory -Force $fake, $alone, $real, $data | Out-Null
foreach ($d in $fake, $alone, $real) { Copy-Item $Exe (Join-Path $d 'dilovod.exe') }
$utf8 = New-Object Text.UTF8Encoding($true)
$pointer = Join-Path $env:ProgramData 'dilovod\data.txt'
try {
    # a stand-in for the panel: says what it sees of itself
    [IO.File]::WriteAllText((Join-Path $fake 'start.ps1'), @'
param([switch]$Status, [string]$CleanupFrom = '')
if ($Status) { throw 'broken on purpose' }
Add-Type -AssemblyName System.Windows.Forms
Add-Type -Namespace W -Name U -MemberDefinition '[DllImport("kernel32.dll")] public static extern IntPtr GetConsoleWindow(); [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);'
$form = New-Object System.Windows.Forms.Form
$t = New-Object System.Windows.Forms.Timer; $t.Interval = 1500
$script:seen = $false
$t.Add_Tick({ $script:seen = [W.U]::IsWindowVisible($form.Handle); $form.Close() })
$form.Add_Shown({ $t.Start() })
[void]$form.ShowDialog()
@{ console = [W.U]::IsWindowVisible([W.U]::GetConsoleWindow()); form = $script:seen; from = $CleanupFrom; dir = (Get-Location).Path } | ConvertTo-Json | Set-Content -Encoding UTF8 (Join-Path $PSScriptRoot 'seen.json')
'@, $utf8)
    $code = Invoke-Exe $fake '-CleanupFrom "C:\Мої файли\dilovod 1"'
    Check "runs (exit $code)" ($code -eq 0)
    $seen = Get-Content -Raw -Encoding UTF8 (Join-Path $fake 'seen.json') | ConvertFrom-Json
    Check 'no console window' (-not $seen.console)
    Check 'the window of the panel is seen' $seen.form
    Check 'a path with spaces and Cyrillic arrives whole' ($seen.from -eq 'C:\Мої файли\dilovod 1')
    Check 'works from its own folder' ($seen.dir -eq $fake)
    Check 'a task that fails: code 1, no dialog waiting for nobody' ((Invoke-Exe $fake '-Status') -eq 1)

    # opened from inside the zip: no start.ps1 next to it
    $p = Start-Process (Join-Path $alone 'dilovod.exe') -PassThru
    $title = ''
    for ($i = 0; $i -lt 40 -and -not $title; $i++) { Start-Sleep -Milliseconds 250; $p.Refresh(); $title = $p.MainWindowTitle }
    Check 'alone: says to unpack the archive' ($title -eq 'Діловод' -and -not $p.HasExited)
    $p.Kill()

    # the real start.ps1, what the task «dilovod status» does
    Copy-Item (Join-Path $PSScriptRoot '../start.ps1') $real
    [void](New-Item -ItemType Directory -Force (Split-Path $pointer))
    [IO.File]::WriteAllText($pointer, $data, (New-Object Text.UTF8Encoding($false)))
    Check 'the real start.ps1 -Status' ((Invoke-Exe $real '-Status') -eq 0)
    Check '... wrote status.json' (Test-Path -LiteralPath (Join-Path $data 'status\status.json'))
} finally {
    Remove-Item -LiteralPath $pointer -Force -ErrorAction SilentlyContinue
    Remove-Item -Recurse -Force -LiteralPath $base -ErrorAction SilentlyContinue
}
Write-Output "failed: $failed"
if ($failed) { exit 1 }
