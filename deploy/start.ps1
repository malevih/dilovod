#Requires -Version 5.1
<#
dilovod on the server: the setup wizard on the first run, the control panel afterwards.

Windows PowerShell 5.1 + WinForms, nothing to install. Started by start.cmd (docs/paths.md).
Two folders (1.2.2): the VERSION folder (this one, replaced whole on every update) and the
DATA folder (kept across versions, D:\dilovod-data by default, chosen in the wizard):
  version folder: compose.yaml, images\ (docker save files + version.txt), installers\, start.*
  data folder:    .env (version, database password, address, ports), templates\ (.docx + .toml,
                  mounted read-only into the API), logs\setup.log
The data folder's path is in C:\ProgramData\dilovod\data.txt. Without that file (1.2.1 and
older) everything is in the version folder, and the script offers to move it.
The file is saved as UTF-8 with BOM and CRLF: Windows PowerShell 5.1 needs both.

Everything this script creates or changes, on disk and in Docker, and what each button runs:
docs/paths.md, «What start.ps1 creates and changes». Nothing else is touched.
#>
param([switch]$Wizard, [switch]$DailyCopy, [switch]$Status, [string]$CleanupFrom = '')
# -Wizard: run the wizard again even when .env exists
# -DailyCopy: the scheduled daily copy (1.4.1, Windows Task Scheduler): no windows, setup.log only
# -Status: the scheduled status.json for «Адміністрування» → «Сервер» (1.7.0): no windows
# -CleanupFrom: the package folder this panel was started from, removed once it has closed (1.4.2)

Set-StrictMode -Version 2
$ErrorActionPreference = 'Stop'
$Root = $PSScriptRoot  # this folder: the program folder <data>\program (1.4.2), or a package just unpacked
$ImagesDir = Join-Path $Root 'images'
$InstallersDir = Join-Path $Root 'installers'
$DataPointer = Join-Path $env:ProgramData 'dilovod\data.txt'  # one line: the data folder

function Set-DataDir([string]$Path) {
    <# Every path below follows the data folder; until one is chosen it is the version folder #>
    $script:DataDir = $Path.TrimEnd([char]92)
    $script:EnvFile = Join-Path $script:DataDir '.env'
    $script:TemplatesDir = Join-Path $script:DataDir 'templates'
    $script:BackupsDir = Join-Path $script:DataDir 'backups'  # 1.2.5: dumps before updates, manual copies
    $script:AutoBackupsDir = Join-Path $script:BackupsDir 'auto'      # 1.4: made by dilovod (before updates; daily since 1.4.1)
    $script:ManualBackupsDir = Join-Path $script:BackupsDir 'manual'  # 1.4: «Зробити копію зараз»
    $script:SetupLog = Join-Path $script:DataDir 'logs\setup.log'  # every failed docker call and every error shown
}

function Get-ChosenDataDir {
    <# The data folder written in data.txt, or $null (not chosen yet, or 1.2.1 and older) #>
    if (-not (Test-Path $DataPointer)) { return $null }
    $line = (Get-Content -Path $DataPointer -Encoding UTF8 -TotalCount 1)
    if ($line -and $line.Trim()) { return $line.Trim() }
    return $null
}

Set-DataDir $Root
$chosen = Get-ChosenDataDir
if ($chosen) { Set-DataDir $chosen }

Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
[System.Windows.Forms.Application]::EnableVisualStyles()
try { [Console]::OutputEncoding = [System.Text.Encoding]::UTF8 } catch { }

# --- look ---------------------------------------------------------------------------------

$Font = New-Object System.Drawing.Font('Segoe UI', 10)
$FontBold = New-Object System.Drawing.Font('Segoe UI', 10, [System.Drawing.FontStyle]::Bold)
$FontTitle = New-Object System.Drawing.Font('Segoe UI', 15, [System.Drawing.FontStyle]::Bold)
$FontMono = New-Object System.Drawing.Font('Consolas', 10)
$Ink = [System.Drawing.Color]::FromArgb(23, 32, 51)
$Muted = [System.Drawing.Color]::FromArgb(91, 101, 119)
$Blue = [System.Drawing.Color]::FromArgb(47, 91, 234)
$Green = [System.Drawing.Color]::FromArgb(17, 107, 69)
$Red = [System.Drawing.Color]::FromArgb(180, 35, 24)
$Navy = [System.Drawing.Color]::FromArgb(20, 33, 61)
$Back = [System.Drawing.Color]::FromArgb(244, 246, 250)

function New-Label([string]$Text, [int]$X, [int]$Y, [int]$W = 560, [int]$H = 22, $FontArg = $Font, $Color = $Ink) {
    $l = New-Object System.Windows.Forms.Label
    $l.Text = $Text; $l.Location = New-Object System.Drawing.Point($X, $Y)
    $l.Size = New-Object System.Drawing.Size($W, $H); $l.Font = $FontArg; $l.ForeColor = $Color
    return $l
}

# --- Text that does not fit (06.11) ----------------------------------------------------------
# Heights are written in pixels, but Windows scaling (125 %, 150 %) makes the text bigger: a
# two-line hint becomes three and its end is cut. Before a window is shown every label measures
# its text and grows; whatever stands below it moves down by as much (Set-RowsApart).
$script:GrownFrom = @{}  # label -> its height as written, for the labels that grew

function Resize-Label($Label) {
    if (-not $Label.Text) { return }
    $flags = [System.Windows.Forms.TextFormatFlags]::WordBreak
    $size = New-Object System.Drawing.Size($Label.Width, 0)
    $need = [System.Windows.Forms.TextRenderer]::MeasureText($Label.Text, $Label.Font, $size, $flags).Height + 2
    if ($need -gt $Label.Height) {
        if (-not $script:GrownFrom.ContainsKey($Label)) { $script:GrownFrom[$Label] = $Label.Height }
        $Label.Height = $need
    }
}

function Set-RowsApart([object[]]$Controls, [hashtable]$GrownFrom, [int]$Gap = 6) {
    <# Moves controls down so nothing that grew covers what was under it. Only controls that
       stand under a grown one (their columns overlap) move, and keep their old spacing below it;
       a layout where nothing grew stays exactly as written. Works on anything with Left, Top,
       Width, Height (tests use plain objects). #>
    $items = @($Controls | Where-Object { $_ } | Sort-Object { $_.Top }, { $_.Left })
    $orig = @{}; $shift = @{}
    foreach ($c in $items) { $orig[$c] = $c.Top }
    foreach ($c in $items) {
        $move = 0
        foreach ($p in $items) {
            if ($orig[$p] -ge $orig[$c]) { continue }
            $columns = ($p.Left -lt $c.Left + $c.Width) -and ($c.Left -lt $p.Left + $p.Width)
            if (-not $columns) { continue }
            $move = [math]::Max($move, $shift[$p])
            if ($GrownFrom.ContainsKey($p)) {
                $wasBottom = $orig[$p] + $GrownFrom[$p]
                $space = [math]::Max($orig[$c] - $wasBottom, $Gap)
                $move = [math]::Max($move, ($p.Top + $p.Height + $space) - $orig[$c])
            }
        }
        $shift[$c] = $move
        $c.Top = $orig[$c] + $move
    }
}

function Update-PageLayout($Page) {
    <# A tab page or a form: labels grow to their text, the rest moves down, a scroll bar if needed #>
    foreach ($c in @($Page.Controls)) { if ($c -is [System.Windows.Forms.Label]) { Resize-Label $c } }
    Set-RowsApart @($Page.Controls) $script:GrownFrom
    if ($Page -is [System.Windows.Forms.ScrollableControl]) { $Page.AutoScroll = $true }
}

function New-Button([string]$Text, [int]$X, [int]$Y, [int]$W = 200, [switch]$Primary) {
    $b = New-Object System.Windows.Forms.Button
    $b.Text = $Text; $b.Location = New-Object System.Drawing.Point($X, $Y)
    $b.Size = New-Object System.Drawing.Size($W, 34); $b.Font = $Font
    $b.FlatStyle = 'Flat'; $b.Cursor = [System.Windows.Forms.Cursors]::Hand
    if ($Primary) {
        $b.BackColor = $Blue; $b.ForeColor = [System.Drawing.Color]::White; $b.FlatAppearance.BorderSize = 0
        $b.Add_EnabledChanged({
            param($sender)
            if ($sender.Enabled) { $sender.BackColor = $Blue; $sender.ForeColor = [System.Drawing.Color]::White }
            else { $sender.BackColor = [System.Drawing.Color]::FromArgb(228, 232, 239); $sender.ForeColor = $Muted }
        })
    } else {
        $b.BackColor = [System.Drawing.Color]::White; $b.FlatAppearance.BorderColor = [System.Drawing.Color]::FromArgb(208, 213, 221)
    }
    return $b
}

function New-TextBox([int]$X, [int]$Y, [int]$W = 300, [switch]$Password) {
    $t = New-Object System.Windows.Forms.TextBox
    $t.Location = New-Object System.Drawing.Point($X, $Y); $t.Size = New-Object System.Drawing.Size($W, 28)
    $t.Font = $Font
    if ($Password) { $t.UseSystemPasswordChar = $true }
    return $t
}

$IconFile = Join-Path $Root 'dilovod.ico'

function Set-AppIcon($Window) {
    if (Test-Path $IconFile) { $Window.Icon = New-Object System.Drawing.Icon($IconFile) }
}

function New-CopyField([string]$Text, [int]$X, [int]$Y, [int]$W, $Parent) {
    <# a read-only box you can select and copy from, plus «Копіювати» #>
    $t = New-Object System.Windows.Forms.TextBox
    $t.ReadOnly = $true; $t.Text = $Text; $t.Font = $FontMono; $t.ForeColor = $Blue
    $t.BackColor = [System.Drawing.Color]::White
    $t.Location = New-Object System.Drawing.Point($X, $Y); $t.Size = New-Object System.Drawing.Size($W, 28)
    $copy = New-Button 'Копіювати' ($X + $W + 8) ($Y - 3) 110
    $copy.Add_Click({ param($sender) [System.Windows.Forms.Clipboard]::SetText($t.Text); $sender.Text = 'Скопійовано' }.GetNewClosure())
    $Parent.Controls.Add($t); $Parent.Controls.Add($copy)
    return $t
}

function Show-Message([string]$Text, [string]$Kind = 'Information') {
    if ($Kind -ne 'Information') { Show-Error $Text; return }
    [void][System.Windows.Forms.MessageBox]::Show($Text, 'dilovod', 'OK', $Kind)
}

function Write-SetupLog([string]$Text) {
    try {
        $dir = Split-Path $SetupLog
        if (-not (Test-Path $dir)) { [void](New-Item -ItemType Directory -Force $dir) }
        $line = "[$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')] $Text`r`n"
        [System.IO.File]::AppendAllText($SetupLog, $line, (New-Object System.Text.UTF8Encoding($false)))
    } catch { }
}

function Show-Error([string]$Text, [string]$Title = 'Щось пішло не так') {
    <# The error in a box that can be copied, also written to logs\setup.log #>
    Write-SetupLog "ПОМИЛКА: $Title`r`n$Text"
    $f = New-Object System.Windows.Forms.Form
    $f.Text = "dilovod — $Title"; $f.Size = New-Object System.Drawing.Size(720, 480)
    $f.StartPosition = 'CenterScreen'; $f.FormBorderStyle = 'Sizable'; $f.MinimizeBox = $false
    $f.BackColor = [System.Drawing.Color]::White; $f.Font = $Font
    if (Test-Path $IconFile) { $f.Icon = New-Object System.Drawing.Icon($IconFile) }
    $head = New-Label $Title 20 16 660 26 $FontBold $Red; $head.Anchor = 'Top,Left,Right'
    $hint = New-Label 'Скопіюйте текст і передайте адміністратору або розробнику. Він також збережений у logs\setup.log.' 20 44 660 22 $Font $Muted
    $box = New-Object System.Windows.Forms.TextBox
    $box.Multiline = $true; $box.ReadOnly = $true; $box.ScrollBars = 'Both'; $box.WordWrap = $false
    $box.Font = $FontMono; $box.BackColor = $Back; $box.Text = ($Text -replace "(?<!`r)`n", "`r`n")
    $box.Location = New-Object System.Drawing.Point(20, 74); $box.Size = New-Object System.Drawing.Size(664, 300)
    $box.Anchor = 'Top,Bottom,Left,Right'
    $copy = New-Button 'Копіювати' 20 390 140 -Primary; $copy.Anchor = 'Bottom,Left'
    $openLog = New-Button 'Відкрити журнал' 170 390 170; $openLog.Anchor = 'Bottom,Left'
    $close = New-Button 'Закрити' 564 390 120; $close.Anchor = 'Bottom,Right'
    $copy.Add_Click({ [System.Windows.Forms.Clipboard]::SetText($box.Text); $copy.Text = 'Скопійовано' })
    $openLog.Add_Click({ if (Test-Path $SetupLog) { Start-Process notepad.exe $SetupLog } })
    $close.Add_Click({ $f.Close() })
    $f.Controls.AddRange(@($head, $hint, $box, $copy, $openLog, $close))
    [void]$f.ShowDialog()
}

# --- running docker without freezing the window ---------------------------------------------

function Find-Docker {
    $cmd = Get-Command docker.exe -ErrorAction SilentlyContinue
    if ($cmd) { return $cmd.Source }
    $known = Join-Path $env:ProgramFiles 'Docker\Docker\resources\bin\docker.exe'
    if (Test-Path $known) { return $known }
    return $null
}

function ConvertTo-Arg([string]$Value) {
    if ($Value -match '[\s"]') { return '"' + ($Value -replace '"', '\"') + '"' }
    return $Value
}

function Invoke-Tool {
    <# Runs a program, keeps the window alive meanwhile; returns Code and Text (stdout+stderr). #>
    param([string]$Exe, [string[]]$Arguments, [string]$InputText = $null, [int]$TimeoutSec = 900, [hashtable]$Environment = @{})
    $psi = New-Object System.Diagnostics.ProcessStartInfo
    $psi.FileName = $Exe
    $psi.Arguments = ($Arguments | ForEach-Object { ConvertTo-Arg $_ }) -join ' '
    $psi.WorkingDirectory = $Root
    foreach ($k in $Environment.Keys) { $psi.EnvironmentVariables[$k] = [string]$Environment[$k] }
    $psi.UseShellExecute = $false
    $psi.CreateNoWindow = $true
    $psi.RedirectStandardOutput = $true
    $psi.RedirectStandardError = $true
    $psi.RedirectStandardInput = ($null -ne $InputText)
    $psi.StandardOutputEncoding = [System.Text.Encoding]::UTF8
    $psi.StandardErrorEncoding = [System.Text.Encoding]::UTF8
    if ($null -ne $InputText) {
        # .NET opens stdin with the console's input encoding; with Windows' «UTF-8 for worldwide
        # language support» that is UTF-8 WITH a byte-order mark, written before the password.
        try { [Console]::InputEncoding = New-Object System.Text.UTF8Encoding($false) } catch { }
    }
    $p = [System.Diagnostics.Process]::Start($psi)
    $out = $p.StandardOutput.ReadToEndAsync()
    $err = $p.StandardError.ReadToEndAsync()
    if ($null -ne $InputText) {
        # a password goes through stdin as UTF-8 bytes: never on the command line, never on screen
        $bytes = [System.Text.Encoding]::UTF8.GetBytes($InputText + "`n")
        $p.StandardInput.BaseStream.Write($bytes, 0, $bytes.Length)
        $p.StandardInput.Close()
    }
    $watch = [System.Diagnostics.Stopwatch]::StartNew()
    while (-not $p.HasExited) {
        [System.Windows.Forms.Application]::DoEvents()
        Start-Sleep -Milliseconds 80
        if ($watch.Elapsed.TotalSeconds -gt $TimeoutSec) { $p.Kill(); break }
    }
    $p.WaitForExit()
    $text = ($out.Result + "`n" + $err.Result).Trim()
    if ($p.ExitCode -ne 0) {
        $tail = $text
        if ($tail.Length -gt 4000) { $tail = $tail.Substring($tail.Length - 4000) }
        Write-SetupLog "$([System.IO.Path]::GetFileName($Exe)) $($psi.Arguments) -> код $($p.ExitCode)`r`n$tail"
    }
    return [pscustomobject]@{ Code = $p.ExitCode; Text = $text }
}

function Invoke-Docker([string[]]$Arguments, [string]$InputText = $null, [int]$TimeoutSec = 900, [hashtable]$Environment = @{}) {
    $docker = Find-Docker
    if (-not $docker) { return [pscustomobject]@{ Code = 127; Text = 'docker.exe не знайдено' } }
    return Invoke-Tool -Exe $docker -Arguments $Arguments -InputText $InputText -TimeoutSec $TimeoutSec -Environment $Environment
}

function Invoke-Compose([string[]]$Arguments, [string]$InputText = $null, [int]$TimeoutSec = 900) {
    <# .env and templates come from the data folder: --env-file, and TEMPLATES_DIR for the
       templates mount in compose.yaml (forward slashes: compose reads D:/x as a Windows path) #>
    $all = @('compose', '--project-directory', $Root, '-f', (Join-Path $Root 'compose.yaml'))
    if (Test-Path $EnvFile) { $all += @('--env-file', $EnvFile) }
    $all += $Arguments
    $templates = $TemplatesDir -replace '\\', '/'
    $status = (Get-StatusDir) -replace '\\', '/'  # 1.7.0: status.json, read-only in the API
    return Invoke-Docker -Arguments $all -InputText $InputText -TimeoutSec $TimeoutSec -Environment @{ TEMPLATES_DIR = $templates; STATUS_DIR = $status }
}

function Get-DockerState {
    <# 'missing' | 'stopped' | 'running' #>
    if (-not (Find-Docker)) { return 'missing' }
    $r = Invoke-Docker -Arguments @('version', '--format', '{{.Server.Version}}') -TimeoutSec 20
    if ($r.Code -eq 0) { return 'running' }
    return 'stopped'
}

# --- settings (.env) ------------------------------------------------------------------------

function Read-Settings {
    $s = [ordered]@{}
    if (Test-Path $EnvFile) {
        foreach ($line in Get-Content -Path $EnvFile -Encoding UTF8) {
            if ($line -match '^\s*([A-Z_]+)\s*=\s*(.*)$') { $s[$Matches[1]] = $Matches[2] }
        }
    }
    return $s
}

function Write-Settings($Settings) {
    $lines = @('# Created by the dilovod setup wizard. Keep it: the database password is only here.')
    foreach ($k in $Settings.Keys) { $lines += "$k=$($Settings[$k])" }
    [System.IO.File]::WriteAllLines($EnvFile, $lines, (New-Object System.Text.UTF8Encoding($false)))
}

function Get-PackageVersion {
    $file = Join-Path $ImagesDir 'version.txt'
    if (Test-Path $file) { return (Get-Content -Path $file -TotalCount 1).Trim() }
    return $null
}

function New-Password {
    $chars = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789'
    $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
    $bytes = New-Object byte[] 32
    $rng.GetBytes($bytes)
    return -join ($bytes | ForEach-Object { $chars[$_ % $chars.Length] })
}

function Get-Addresses {
    $ips = @()
    try {
        $ips = Get-NetIPAddress -AddressFamily IPv4 -ErrorAction Stop |
            Where-Object { $_.IPAddress -notlike '127.*' -and $_.IPAddress -notlike '169.254.*' -and $_.InterfaceAlias -notmatch 'vEthernet|WSL|Loopback|Docker' } |
            Select-Object -ExpandProperty IPAddress
    } catch { }
    return @($ips) + @($env:COMPUTERNAME.ToLower())
}

function Test-PortFree([int]$Port) {
    try {
        $busy = Get-NetTCPConnection -State Listen -LocalPort $Port -ErrorAction Stop
        return -not $busy
    } catch {
        return $true  # no listener found
    }
}

function Get-PortOwner([int]$Port) {
    <# Name of the program listening on the port, for the message («зайнятий програмою …») #>
    try {
        $c = Get-NetTCPConnection -State Listen -LocalPort $Port -ErrorAction Stop | Select-Object -First 1
        return (Get-Process -Id $c.OwningProcess -ErrorAction Stop).ProcessName
    } catch {
        return ''
    }
}

function Get-OurPorts {
    <# Ports dilovod already uses (1.2.2): those of the running web container, else the .env
       of the folder dilovod ran from. A port held by our own dilovod is not «taken»:
       without this an update from a new folder moved dilovod from 443 to 8443. #>
    $found = @{}
    $map = @{ '443' = 'HTTPS_PORT'; '80' = 'HTTP_PORT'; '8080' = 'CERT_PORT' }
    $r = Invoke-Docker -Arguments @('ps', '--filter', 'label=com.docker.compose.project=dilovod', '--filter', 'label=com.docker.compose.service=web', '--format', '{{.Ports}}') -TimeoutSec 30
    if ($r.Code -eq 0) {
        # 1.6.3: Caddy is published on 127.0.0.1 (the relay's inner ports): those are not the
        # public ones, which then come from the .env below
        foreach ($m in [regex]::Matches([string]$r.Text, '(?<!127\.0\.0\.1):(\d+)->(\d+)/tcp')) {
            $key = $map[$m.Groups[2].Value]
            if ($key) { $found[$key] = [int]$m.Groups[1].Value }
        }
    }
    if ($found.Count -gt 0) { return $found }
    $other = Get-OtherFolder
    if ($other) {
        $otherEnv = Join-Path $other '.env'
        if (Test-Path $otherEnv) {
            foreach ($line in Get-Content -Path $otherEnv -Encoding UTF8) {
                if ($line -match '^\s*(HTTPS_PORT|HTTP_PORT|CERT_PORT)\s*=\s*(\d+)\s*$') { $found[$Matches[1]] = [int]$Matches[2] }
            }
        }
    }
    return $found
}

function Get-PrimaryAddress($Settings) {
    <# SITE_ADDRESS is «main, other, …»: the main one goes in links and shortcuts #>
    return (([string]$Settings['SITE_ADDRESS']) -split ',')[0].Trim()
}

function Set-Addresses($Settings, [string]$Primary) {
    <# dilovod answers on the chosen address and on every other name and IP of this
       computer (one certificate each from the same root), so colleagues may type either #>
    $all = @($Primary) + @(Get-Addresses | Where-Object { $_ -and $_ -ne $Primary })
    $Settings['SITE_ADDRESS'] = ($all | Select-Object -Unique) -join ', '
    $Settings['DEFAULT_SNI'] = Get-DefaultSni $Settings
    $Settings['HTTPS_SUFFIX'] = ''
    if ($Settings['HTTPS_PORT'] -and $Settings['HTTPS_PORT'] -ne '443') { $Settings['HTTPS_SUFFIX'] = ':' + $Settings['HTTPS_PORT'] }
    $Settings['PUBLIC_URL'] = Get-PublicUrl $Settings
}

function Get-DefaultSni($Settings) {
    <# Browsers send no server name for an IP, so Caddy needs one to pick a certificate:
       the main address if it is an IP, else the first IP in the list #>
    $list = @((([string]$Settings['SITE_ADDRESS']) -split ',') | ForEach-Object { $_.Trim() } | Where-Object { $_ })
    $ips = @($list | Where-Object { $_ -match '^\d{1,3}(\.\d{1,3}){3}$' })
    if ($ips.Count) { return $ips[0] }
    if ($list.Count) { return $list[0] }
    return 'localhost'
}

function Get-PublicUrl($Settings) {
    $url = 'https://' + (Get-PrimaryAddress $Settings)
    if ($Settings['HTTPS_PORT'] -and $Settings['HTTPS_PORT'] -ne '443') { $url += ':' + $Settings['HTTPS_PORT'] }
    return $url
}

function Get-CertUrl($Settings) {
    $port = $Settings['CERT_PORT']
    if (-not $port) { $port = '8080' }
    return 'http://' + (Get-PrimaryAddress $Settings) + ':' + $port + '/cert'
}

function Test-NewerVersion([string]$Candidate, [string]$Installed) {
    <# «1.2.10» is newer than «1.2.9»: compare as versions, not as text #>
    if (-not $Candidate) { return $false }
    if (-not $Installed) { return $true }
    try { return ([version]$Candidate) -gt ([version]$Installed) } catch { return $Candidate -ne $Installed }
}

# --- the data folder (1.2.2) -----------------------------------------------------------------

function Get-DefaultDataDir {
    <# D:\dilovod-data on a server with a local D:, else C:\dilovod-data #>
    try {
        $d = New-Object System.IO.DriveInfo('D')
        if ($d.IsReady -and $d.DriveType -eq 'Fixed') { return 'D:\dilovod-data' }
    } catch { }
    return 'C:\dilovod-data'
}

function Test-DataDirProblem([string]$Path) {
    <# $null when the folder can hold dilovod's data (created if missing), else why not #>
    if (-not $Path -or $Path -notmatch '^[A-Za-z]:\\') { return 'Вкажіть папку на диску цього комп''ютера, наприклад D:\dilovod-data. Мережеві папки (\\сервер\…) Docker не підключає.' }
    $full = [System.IO.Path]::GetFullPath($Path).TrimEnd([char]92)
    $here = [System.IO.Path]::GetFullPath($Root).TrimEnd([char]92)
    if ($full -ieq $here -or $full.StartsWith($here + '\', [System.StringComparison]::OrdinalIgnoreCase)) {
        return 'Папка даних не може бути всередині папки версії: її замінюють при кожному оновленні.'
    }
    if ($full -match '^[A-Za-z]:$') { return 'Виберіть окрему папку, а не корінь диска.' }
    try {
        if (-not (Test-Path $full)) { [void](New-Item -ItemType Directory -Force $full) }
        $probe = Join-Path $full '.dilovod-write-test'
        [System.IO.File]::WriteAllText($probe, 'ok')
        Remove-Item $probe -Force
    } catch {
        return "Не вдалося створити папку або записати в неї: $($_.Exception.Message)"
    }
    return $null
}

function Save-DataDir([string]$Path) {
    <# Remembers the data folder for every version folder: C:\ProgramData\dilovod\data.txt #>
    $dir = Split-Path $DataPointer
    if (-not (Test-Path $dir)) { [void](New-Item -ItemType Directory -Force $dir) }
    [System.IO.File]::WriteAllText($DataPointer, $Path + "`r`n", (New-Object System.Text.UTF8Encoding($false)))
    Set-DataDir $Path
    foreach ($sub in @('templates', 'logs')) {
        $p = Join-Path $Path $sub
        if (-not (Test-Path $p)) { [void](New-Item -ItemType Directory -Force $p) }
    }
    Write-SetupLog "Папка даних: $Path"
}

function Get-DataFiles([string]$Folder) {
    <# What moves with the data: .env, templates\*, logs\* — relative path -> SHA-256 #>
    $list = @{}
    $items = @()
    $envPath = Join-Path $Folder '.env'
    if (Test-Path $envPath) { $items += Get-Item -LiteralPath $envPath -Force }
    foreach ($sub in @('templates', 'logs')) {
        $p = Join-Path $Folder $sub
        if (Test-Path $p) { $items += @(Get-ChildItem -LiteralPath $p -Recurse -File -Force) }
    }
    $base = $Folder.TrimEnd([char]92).Length + 1
    foreach ($i in $items) { $list[$i.FullName.Substring($base)] = (Get-FileHash -Algorithm SHA256 -LiteralPath $i.FullName).Hash }
    return $list
}

function Copy-DataFolder([string]$From, [string]$To) {
    <# Copies .env, templates\ and logs\ and checks every file arrived unchanged.
       The old folder is never deleted. Returns $null or the error text. #>
    if (Test-Path (Join-Path $To '.env')) { return "У папці $To уже є налаштування dilovod (.env). Виберіть порожню папку." }
    try {
        $before = Get-DataFiles $From
        foreach ($rel in $before.Keys) {
            $target = Join-Path $To $rel
            $dir = Split-Path $target
            if (-not (Test-Path $dir)) { [void](New-Item -ItemType Directory -Force $dir) }
            Copy-Item -LiteralPath (Join-Path $From $rel) -Destination $target -Force
        }
        $after = Get-DataFiles $To
        $bad = @($before.Keys | Where-Object { $after[$_] -ne $before[$_] })
        if ($bad.Count) { return "Скопійовано не все або з помилками:`n" + ($bad -join "`n") }
    } catch {
        return "Не вдалося скопіювати: $($_.Exception.Message)"
    }
    Write-SetupLog "Дані скопійовано: $From -> $To (файлів: $($before.Count))"
    return $null
}

function Show-ChooseDataDir([string]$Heading, [string]$Text, [string]$Default, [string]$OkText) {
    <# A path field with «Змінити…»; returns the chosen, checked folder or $null («Пізніше») #>
    $f = New-Object System.Windows.Forms.Form
    $f.Text = "dilovod — $Heading"; $f.Size = New-Object System.Drawing.Size(640, 330)
    $f.StartPosition = 'CenterScreen'; $f.FormBorderStyle = 'FixedDialog'; $f.MaximizeBox = $false; $f.MinimizeBox = $false
    $f.BackColor = [System.Drawing.Color]::White; $f.Font = $Font; $f.TopMost = $true
    Set-AppIcon $f
    $f.Controls.Add((New-Label $Heading 20 16 590 26 $FontBold))
    $f.Controls.Add((New-Label $Text 20 46 590 88 $Font $Muted))
    $box = New-TextBox 20 142 470; $box.Text = $Default
    $pick = New-Button 'Змінити…' 500 139 110
    $hint = New-Label '' 20 178 590 44 $Font $Red
    $ok = New-Button $OkText 330 236 280 -Primary
    $cancel = New-Button 'Пізніше' 200 236 120
    $f.Controls.AddRange(@($box, $pick, $hint, $ok, $cancel))
    $result = @{ Path = $null }
    $pick.Add_Click({
        $d = New-Object System.Windows.Forms.FolderBrowserDialog
        $d.Description = 'Папка даних dilovod'; $d.ShowNewFolderButton = $true
        if ($d.ShowDialog() -eq 'OK') { $box.Text = $d.SelectedPath }
    })
    $cancel.Add_Click({ $f.Close() })
    $ok.Add_Click({
        $problem = Test-DataDirProblem $box.Text.Trim()
        if ($problem) { $hint.Text = $problem; return }
        $result.Path = [System.IO.Path]::GetFullPath($box.Text.Trim()).TrimEnd([char]92); $f.Close()
    })
    [void]$f.ShowDialog()
    return $result.Path
}

function Move-DataTo([string]$From, [string]$To) {
    <# Copy, check, switch data.txt, restart dilovod on the new folder if it runs.
       Returns $null or the error text; the old folder stays as it was. #>
    $pr = New-Progress 'Перенесення даних' @('Копіюємо .env, шаблони і журнал', 'Перемикаємо dilovod на нову папку', 'Перезапускаємо dilovod')
    Step-Progress $pr 0 "$From → $To"
    $err = Copy-DataFolder $From $To
    if ($err) { Close-Progress $pr $false; return $err }
    Step-Progress $pr 1
    Save-DataDir $To
    $ps = Invoke-Compose -Arguments @('ps', '--status', 'running', '--format', '{{.Service}}')
    if ($ps.Code -eq 0 -and $ps.Text.Trim()) {
        Step-Progress $pr 2 'Програма тепер читає шаблони з нової папки, до 2 хвилин.'
        $err = Start-Procheck
    }
    Close-Progress $pr (-not $err)
    return $err
}

# --- what both the wizard and the panel do --------------------------------------------------

function New-Progress([string]$Title, [string[]]$Steps) {
    <# A small window with the steps of a long operation: ○ waiting, ▶ now, ✓ done, ✕ failed #>
    $f = New-Object System.Windows.Forms.Form
    $f.Text = "dilovod — $Title"; $f.Size = New-Object System.Drawing.Size(560, (190 + $Steps.Count * 30))
    $f.StartPosition = 'CenterScreen'; $f.FormBorderStyle = 'FixedDialog'; $f.ControlBox = $false
    $f.BackColor = [System.Drawing.Color]::White; $f.Font = $Font; $f.TopMost = $true
    if (Test-Path $IconFile) { $f.Icon = New-Object System.Drawing.Icon($IconFile) }
    $f.Controls.Add((New-Label $Title 20 16 500 28 $FontBold))
    $labels = @()
    for ($i = 0; $i -lt $Steps.Count; $i++) {
        $l = New-Label "○   $($i + 1). $($Steps[$i])" 20 (52 + $i * 30) 500 26 $Font $Muted
        $f.Controls.Add($l); $labels += $l
    }
    $bar = New-Object System.Windows.Forms.ProgressBar
    $bar.Location = New-Object System.Drawing.Point(20, (60 + $Steps.Count * 30)); $bar.Size = New-Object System.Drawing.Size(500, 18)
    $bar.Maximum = $Steps.Count; $bar.Style = 'Continuous'
    $detail = New-Label '' 20 (86 + $Steps.Count * 30) 500 44 $Font $Muted
    $f.Controls.AddRange(@($bar, $detail))
    $f.Show(); [System.Windows.Forms.Application]::DoEvents()
    return @{ Form = $f; Labels = $labels; Steps = $Steps; Bar = $bar; Detail = $detail }
}

function Step-Progress($P, [int]$Index, [string]$Detail = '') {
    for ($i = 0; $i -lt $P.Labels.Count; $i++) {
        if ($i -lt $Index) { $P.Labels[$i].Text = "✓   $($i + 1). $($P.Steps[$i])"; $P.Labels[$i].ForeColor = $Green; $P.Labels[$i].Font = $Font }
        elseif ($i -eq $Index) { $P.Labels[$i].Text = "▶   $($i + 1). $($P.Steps[$i])"; $P.Labels[$i].ForeColor = $Ink; $P.Labels[$i].Font = $FontBold }
    }
    $P.Bar.Value = [math]::Min($Index, $P.Bar.Maximum)
    $P.Detail.Text = $Detail
    [System.Windows.Forms.Application]::DoEvents()
}

function Close-Progress($P, [bool]$Ok = $true) {
    if ($Ok) { Step-Progress $P $P.Steps.Count 'Готово.' }
    else {
        for ($i = 0; $i -lt $P.Labels.Count; $i++) {
            if ($P.Labels[$i].Text.StartsWith('▶')) { $P.Labels[$i].Text = "✕   $($i + 1). $($P.Steps[$i])"; $P.Labels[$i].ForeColor = $Red }
        }
        [System.Windows.Forms.Application]::DoEvents()
    }
    Start-Sleep -Milliseconds 700
    $P.Form.Close(); $P.Form.Dispose()
}

function Import-Images($Status) {
    <# docker load every images\*.tar; returns $null or the error text #>
    $files = @(Get-ChildItem -Path $ImagesDir -Filter '*.tar' -ErrorAction SilentlyContinue)
    if (-not $files) { return "У папці images немає файлів .tar." }
    $i = 0
    foreach ($f in $files) {
        $i += 1
        $Status.Text = "Завантажуємо $($f.Name) ($i з $($files.Count), $([math]::Round($f.Length / 1MB)) МБ)…"
        $r = Invoke-Docker -Arguments @('load', '-i', $f.FullName) -TimeoutSec 1800
        if ($r.Code -ne 0) { return "$($f.Name): $($r.Text)" }
    }
    $Status.Text = "Образи завантажено: $($files.Count)."
    return $null
}

function Sync-DbPassword {
    <# .env is the truth for the database password. The database keeps the password it was
       created with, so a new folder or a lost .env meant «password authentication failed».
       Inside the db container psql over the local socket needs no password (trust), so the
       role simply gets the password from .env before the API starts. Sent through stdin. #>
    $pw = (Read-Settings)['POSTGRES_PASSWORD']
    if (-not $pw) { return $null }
    $r = Invoke-Compose -Arguments @('up', '-d', '--wait', '--wait-timeout', '120', 'db') -TimeoutSec 180
    if ($r.Code -ne 0) { return $r.Text }
    $sql = "ALTER USER dilovod WITH PASSWORD '" + ($pw -replace "'", "''") + "';"
    $r = Invoke-Compose -Arguments @('exec', '-T', 'db', 'psql', '-U', 'dilovod', '-d', 'dilovod', '-v', 'ON_ERROR_STOP=1', '-q') -InputText $sql -TimeoutSec 60
    if ($r.Code -ne 0) { return "Не вдалося узгодити пароль бази з .env:`n$($r.Text)" }
    return $null
}

function Start-Procheck {
    $seen = Test-TemplatesInDocker ''  # 1.4: Windows sees the templates, but does Docker?
    if (-not $seen.Ok) { return $seen.Text }
    $err = Sync-DbPassword
    if ($err) { return $err }
    $r = Invoke-Compose -Arguments @('up', '-d', '--wait', '--wait-timeout', '300', '--remove-orphans') -TimeoutSec 420
    if ($r.Code -eq 0) { return (Sync-Relay) }  # 1.6.3: without it dilovod answers on this computer only
    $logs = Invoke-Compose -Arguments @('logs', '--no-color', '--tail', '25', 'api')
    $hint = ''
    if ($logs.Text -match 'password authentication failed') {
        $hint = "Пароль бази в .env не збігається з паролем у самій базі. Натисніть «Запустити» ще раз: dilovod узгодить пароль сам. Якщо не допомогло — збережіть журнал для розробника.`n`n"
    }
    return $hint + $r.Text + "`n`nОстанні рядки журналу API:`n" + $logs.Text
}

# --- Backups (1.2.5, ADR-0022; two folders since 1.4, ADR-0028) -------------------------------
# <data>\backups\auto\before-<old>-to-<new>_<time>.dump  the database right before «Оновити до нової версії»
# <data>\backups\auto\daily-<time>\                      1.4.1: the daily copy, Mon-Fri, the same content as a manual one
# <data>\backups\manual\copy-<time>\                     «Зробити копію зараз»: db.dump, storage\, caddy-data\, templates\, .env
# Made by dilovod and made by hand live apart, so anyone opening the folder sees which is which.
# The time is part of every name, so the newest is found by name alone, whatever the file dates say.

$KeepUpdateDumps = 5   # dumps made before updates (auto\)
$KeepCopies = 5        # manual copies (manual\); 10 until 1.4 (Дмитрий, 06.11: 5 + 5)
$KeepDaily = 7         # daily copies (auto\daily-*), Mon-Fri: about a week and a half (Дмитрий, 08.11)
$DailyTaskName = 'dilovod daily copy'  # in Windows Task Scheduler, the root folder
$DailyAt = '19:00'     # after work; a missed run (server off) starts as soon as Windows is up again

function New-BackupName([string]$Kind, [datetime]$At, [string]$From = '', [string]$To = '') {
    $stamp = $At.ToString('yyyy-MM-dd_HH-mm-ss')
    if ($Kind -eq 'update') { return "before-$From-to-${To}_$stamp.dump" }
    if ($Kind -eq 'daily') { return "daily-$stamp" }
    return "copy-$stamp"
}

function Get-BackupStamp([string]$Name) {
    <# '2026-11-05_21-46-03' from any backup name, '' for a foreign file #>
    if ($Name -match '_?(\d{4}-\d\d-\d\d_\d\d-\d\d-\d\d)') { return $Matches[1] }
    return ''
}

function Get-Backups([string]$Kind) {
    <# Newest first. update: auto\before-*.dump files; daily: auto\daily-* folders; copy: manual\copy-* folders.
       Foreign files are ignored. #>
    if ($Kind -eq 'update') {
        if (-not (Test-Path -LiteralPath $AutoBackupsDir)) { return @() }
        $items = @(Get-ChildItem -LiteralPath $AutoBackupsDir -File -Filter 'before-*.dump')
    } elseif ($Kind -eq 'daily') {
        if (-not (Test-Path -LiteralPath $AutoBackupsDir)) { return @() }
        $items = @(Get-ChildItem -LiteralPath $AutoBackupsDir -Directory -Filter 'daily-*')
    } else {
        if (-not (Test-Path -LiteralPath $ManualBackupsDir)) { return @() }
        $items = @(Get-ChildItem -LiteralPath $ManualBackupsDir -Directory -Filter 'copy-*')
    }
    return @($items | Where-Object { Get-BackupStamp $_.Name } | Sort-Object { Get-BackupStamp $_.Name } -Descending)
}

function Select-BackupsToDelete($Backups, [int]$Keep) {
    <# Which backups go after a new one was made. $Backups: newest first (Get-Backups sorts them).
       Keeps the $Keep newest and never the newest one itself, even with $Keep of 0:
       that one was just made. Returns the rest (an empty array when nothing goes). #>
    $Keep = [math]::Max($Keep, 1)
    return @(@($Backups) | Where-Object { $_ } | Select-Object -Skip $Keep)
}

function Remove-OldBackups([string]$Kind, [int]$Keep) {
    foreach ($b in @(Select-BackupsToDelete (Get-Backups $Kind) $Keep)) {
        try { Remove-Item -LiteralPath $b.FullName -Recurse -Force; Write-SetupLog "Видалено стару копію: $($b.Name)" }
        catch { Write-SetupLog "Не вдалося видалити копію $($b.Name): $_" }
    }
}

function Get-BackupMoves($Items) {
    <# 1.4: copies made before 1.4 lie flat in backups\. Which go where: before-*.dump files ->
       auto, copy-* folders -> manual. $Items: Name + IsFolder. Anything else stays put. #>
    $moves = @()
    foreach ($i in @($Items | Where-Object { $_ })) {
        if (-not (Get-BackupStamp $i.Name)) { continue }
        if (-not $i.IsFolder -and $i.Name -like 'before-*.dump') { $moves += [pscustomobject]@{ Name = $i.Name; To = 'auto' } }
        elseif ($i.IsFolder -and $i.Name -like 'copy-*') { $moves += [pscustomobject]@{ Name = $i.Name; To = 'manual' } }
    }
    return $moves
}

function Move-OldBackups {
    <# Once, when the panel starts: the flat layout of 1.2.5–1.3 into auto\ and manual\. Logged. #>
    if (-not (Test-Path -LiteralPath $BackupsDir)) { return }
    $items = @(Get-ChildItem -LiteralPath $BackupsDir -Force | ForEach-Object { [pscustomobject]@{ Name = $_.Name; IsFolder = $_.PSIsContainer } })
    foreach ($m in @(Get-BackupMoves $items)) {
        $target = $AutoBackupsDir; if ($m.To -eq 'manual') { $target = $ManualBackupsDir }
        try {
            if (-not (Test-Path -LiteralPath $target)) { [void](New-Item -ItemType Directory -Force $target) }
            Move-Item -LiteralPath (Join-Path $BackupsDir $m.Name) -Destination (Join-Path $target $m.Name)
            Write-SetupLog "Копію перенесено в backups\$($m.To): $($m.Name)"
        } catch { Write-SetupLog "Не вдалося перенести копію $($m.Name) у backups\$($m.To): $_" }
    }
}

function ConvertFrom-BackupStamp([string]$Stamp) {
    <# '2026-11-05_21-46-03' -> datetime, $null for anything else #>
    try { return [datetime]::ParseExact($Stamp, 'yyyy-MM-dd_HH-mm-ss', [System.Globalization.CultureInfo]::InvariantCulture) }
    catch { return $null }
}

function Get-RestorePoints($Copies, $Dumps, $Dailies = @()) {
    <# What «Відновити з копії» offers, newest first: manual and daily copies (database + documents)
       and dumps before updates (database only). $Copies / $Dumps / $Dailies: newest-first items
       with Name, FullName (Get-Backups). Each point: Kind ('copy' for both kinds of folder copy,
       they hold the same), Path, Stamp, Label. #>
    $points = @()
    foreach ($c in @(@($Copies) + @($Dailies) | Where-Object { $_ })) {
        $stamp = Get-BackupStamp $c.Name; $at = ConvertFrom-BackupStamp $stamp
        if (-not $at) { continue }
        $what = 'ручна копія'; if ($c.Name -like 'daily-*') { $what = 'щоденна копія' }
        $points += [pscustomobject]@{ Kind = 'copy'; Path = $c.FullName; Stamp = $stamp
            Label = "$($at.ToString('dd.MM.yyyy, HH:mm')) — $what (база і документи)" }
    }
    foreach ($d in @($Dumps | Where-Object { $_ })) {
        $stamp = Get-BackupStamp $d.Name; $at = ConvertFrom-BackupStamp $stamp
        if (-not $at) { continue }
        $what = 'перед оновленням'
        if ($d.Name -match '^before-(.+)-to-(.+)_\d{4}-') { $what = "перед оновленням $($Matches[1]) → $($Matches[2])" }
        $points += [pscustomobject]@{ Kind = 'dump'; Path = $d.FullName; Stamp = $stamp
            Label = "$($at.ToString('dd.MM.yyyy, HH:mm')) — $what (лише база)" }
    }
    return @($points | Sort-Object Stamp -Descending)
}

function Save-DbDump([string]$Path) {
    <# pg_dump inside the db container, then `docker compose cp` out: a binary file through a
       PowerShell pipe would be re-encoded and broken. Returns $null or the error text. #>
    $r = Invoke-Compose -Arguments @('up', '-d', '--wait', '--wait-timeout', '120', 'db') -TimeoutSec 180
    if ($r.Code -ne 0) { return "База не запустилась:`n$($r.Text)" }
    $tmp = "/tmp/dilovod-backup-$([guid]::NewGuid().ToString('N')).dump"  # a daily and a manual copy may run at once
    $r = Invoke-Compose -Arguments @('exec', '-T', 'db', 'pg_dump', '-U', 'dilovod', '-d', 'dilovod', '-Fc', '-f', $tmp) -TimeoutSec 900
    if ($r.Code -ne 0) { return "pg_dump:`n$($r.Text)" }
    $r = Invoke-Compose -Arguments @('cp', "db:$tmp", $Path) -TimeoutSec 900
    [void](Invoke-Compose -Arguments @('exec', '-T', 'db', 'rm', '-f', $tmp))
    if ($r.Code -ne 0) { return "docker compose cp:`n$($r.Text)" }
    if (-not (Test-Path -LiteralPath $Path) -or (Get-Item -LiteralPath $Path).Length -lt 100) { return "Копія бази порожня: $Path" }
    return $null
}

function Restore-DbDump([string]$Path) {
    <# The whole database back to the dump. api and web are stopped first, so nobody writes
       meanwhile; one transaction: a failed restore leaves the database as it was. #>
    [void](Invoke-Compose -Arguments @('stop', 'api', 'web') -TimeoutSec 180)
    $r = Invoke-Compose -Arguments @('up', '-d', '--wait', '--wait-timeout', '120', 'db') -TimeoutSec 180
    if ($r.Code -ne 0) { return "База не запустилась:`n$($r.Text)" }
    $tmp = '/tmp/dilovod-restore.dump'
    $r = Invoke-Compose -Arguments @('cp', $Path, "db:$tmp") -TimeoutSec 900
    if ($r.Code -ne 0) { return "docker compose cp:`n$($r.Text)" }
    $r = Invoke-Compose -Arguments @('exec', '-T', 'db', 'pg_restore', '-U', 'dilovod', '-d', 'dilovod', '--clean', '--if-exists', '--no-owner', '--single-transaction', '--exit-on-error', $tmp) -TimeoutSec 1800
    [void](Invoke-Compose -Arguments @('exec', '-T', 'db', 'rm', '-f', $tmp))
    if ($r.Code -ne 0) { return "pg_restore:`n$($r.Text)" }
    return $null
}

function Restore-Storage([string]$Folder) {
    <# The documents back from a manual copy: the mirror of Save-Copy's `cp api:/data/storage`.
       A one-off api container (as root) mounts the copy read-only, empties the storage volume,
       copies everything in and gives it back to the program's user (uid 10001, backend/Dockerfile).
       api is stopped meanwhile (Restore-DbDump stops it). Returns $null or the error text. #>
    if (-not (Test-Path -LiteralPath $Folder)) { return "У копії немає папки документів: $Folder" }
    $from = ($Folder -replace '\\', '/') + ':/restore:ro'
    # Docker may see the copy's folder as empty (a BitLocker disk opened after Docker started):
    # then nothing is deleted - an empty copy must never wipe the documents.
    $script = 'if [ -z "$(ls -A /restore)" ]; then echo "Docker sees the copy folder as empty: nothing changed" >&2; exit 3; fi; find /data/storage -mindepth 1 -delete && cp -a /restore/. /data/storage/ && chown -R 10001 /data/storage'
    $r = Invoke-Compose -Arguments @('run', '--rm', '--no-deps', '--user', 'root', '-v', $from, '--entrypoint', 'sh', 'api', '-c', $script) -TimeoutSec 3600
    if ($r.Code -ne 0) { return "Документи (storage):`n$($r.Text)" }
    return $null
}

function Save-Copy($Status, [switch]$NoPrune, [string]$Kind = 'copy') {
    <# «Зробити копію зараз» ($Kind copy, manual\) and the daily copy ($Kind daily, auto\): everything
       needed to bring dilovod back on another machine. $Status: anything with .Text.
       Returns @{ Error; Path }. A copy that failed half way is deleted, never left looking whole.
       -NoPrune: old copies stay for now (a restore must not lose the copy it restores from). #>
    $parent = $ManualBackupsDir; $keep = $KeepCopies
    if ($Kind -eq 'daily') { $parent = $AutoBackupsDir; $keep = $KeepDaily }
    if (-not (Test-Path -LiteralPath $parent)) { [void](New-Item -ItemType Directory -Force $parent) }
    $dir = Join-Path $parent (New-BackupName $Kind (Get-Date))
    [void](New-Item -ItemType Directory -Force $dir)
    $err = $null
    $Status.Text = 'База даних…'
    $err = Save-DbDump (Join-Path $dir 'db.dump')
    if (-not $err) {
        $Status.Text = 'Завантажені документи…'
        $r = Invoke-Compose -Arguments @('cp', 'api:/data/storage', (Join-Path $dir 'storage')) -TimeoutSec 3600
        if ($r.Code -ne 0) { $err = "Документи (storage):`n$($r.Text)" }
    }
    if (-not $err) {
        $Status.Text = 'Сертифікат…'
        $r = Invoke-Compose -Arguments @('cp', 'web:/data', (Join-Path $dir 'caddy-data')) -TimeoutSec 300
        if ($r.Code -ne 0) { $err = "Сертифікат (caddy-data):`n$($r.Text)" }
    }
    if (-not $err) {
        $Status.Text = 'Шаблони і налаштування…'
        try {
            if (Test-Path -LiteralPath $TemplatesDir) { Copy-Item -LiteralPath $TemplatesDir -Destination (Join-Path $dir 'templates') -Recurse -Force }
            Copy-Item -LiteralPath $EnvFile -Destination (Join-Path $dir '.env') -Force
        } catch { $err = "Шаблони або .env: $_" }
    }
    if ($err) {
        Remove-Item -LiteralPath $dir -Recurse -Force -ErrorAction SilentlyContinue
        return @{ Error = $err; Path = $null }
    }
    if (-not $NoPrune) { Remove-OldBackups $Kind $keep }
    Write-Status  # 1.7.0: «Сервер» shows the new copy at once
    return @{ Error = $null; Path = $dir }
}

# --- The daily copy (1.4.1, ADR-0029) ------------------------------------------------------------
# Windows Task Scheduler runs `start.ps1 -DailyCopy` Mon-Fri at $DailyAt as the person who runs
# the panel (Docker Desktop lives in that session). No windows: the result goes to setup.log, and
# a failure also to auto\daily-error.txt, which the panel shows in red until a copy succeeds.

function Get-DailyErrorFile { return (Join-Path $AutoBackupsDir 'daily-error.txt') }

function Invoke-DailyCopy {
    if (-not (Test-Path $EnvFile)) { Write-SetupLog 'Щоденна копія: dilovod ще не встановлено, пропущено.'; return }
    # Never skipped, not even after a manual copy: each kind keeps its own queue (Дмитрий 11.11)
    $err = $null
    if ((Get-DockerState) -ne 'running') { $err = 'Docker не запущено.' }
    else {
        $ps = Invoke-Compose -Arguments @('ps', '--status', 'running', '--format', '{{.Service}}')
        $running = @($ps.Text -split "`r?`n" | Where-Object { $_ -in @('db', 'api', 'web') })
        if ($running.Count -ne 3) { $err = 'dilovod не запущено (працюють: ' + ($running -join ', ') + ').' }
    }
    if (-not $err) { $err = (Save-Copy ([pscustomobject]@{ Text = '' }) -Kind 'daily').Error }
    if ($err) {
        Write-SetupLog "Щоденну копію не зроблено: $err"
        try { [System.IO.File]::WriteAllText((Get-DailyErrorFile), "$(Get-Date -Format 'dd.MM.yyyy, HH:mm')`r`n$err", (New-Object System.Text.UTF8Encoding($false))) } catch { }
        return
    }
    Remove-Item -LiteralPath (Get-DailyErrorFile) -Force -ErrorAction SilentlyContinue
    Write-SetupLog 'Зроблено щоденну копію.'
}

function Get-DailyTaskArgs([string]$Folder) {
    <# What the task runs: start.ps1 of this version folder, hidden #>
    return "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$($Folder.TrimEnd([char]92))\start.ps1`" -DailyCopy"
}

function Sync-DailyTask {
    <# The task follows DAILY_COPY in .env (on unless 'off') and the version folder: every update
       brings a new folder, so each panel start points the task at this one. Returns $null or the
       error text; every change and error is logged. #>
    try {
        $task = Get-ScheduledTask -TaskName $DailyTaskName -ErrorAction SilentlyContinue
        if ((Read-Settings)['DAILY_COPY'] -eq 'off') {
            if ($task) { Unregister-ScheduledTask -TaskName $DailyTaskName -Confirm:$false; Write-SetupLog 'Щоденну копію вимкнено.' }
            return $null
        }
        $taskArgs = Get-DailyTaskArgs $Root
        if ($task -and @($task.Actions)[0].Arguments -eq $taskArgs) { return $null }
        $action = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument $taskArgs -WorkingDirectory $Root
        $trigger = New-ScheduledTaskTrigger -Weekly -DaysOfWeek Monday, Tuesday, Wednesday, Thursday, Friday -At $DailyAt
        $set = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Hours 2)
        $who = New-ScheduledTaskPrincipal -UserId ([Security.Principal.WindowsIdentity]::GetCurrent().Name) -LogonType Interactive -RunLevel Limited
        [void](Register-ScheduledTask -TaskName $DailyTaskName -Action $action -Trigger $trigger -Settings $set -Principal $who -Description 'dilovod: copy of the database and documents, Mon-Fri. Changed by the dilovod panel.' -Force)
        Write-SetupLog "Щоденну копію заплановано: пн–пт о $DailyAt, $Root"
        return $null
    } catch {
        Write-SetupLog "Не вдалося налаштувати щоденну копію: $_"
        return "$_"
    }
}

# --- status.json for «Адміністрування» → «Сервер» (1.7.0) ------------------------------------------
# The API runs in Docker and sees neither the copies in <data>\backups nor drive D:. The task
# «dilovod status» runs `start.ps1 -Status` every $StatusEvery minutes and overwrites one small
# file, <data>\status\status.json (mounted read-only into the API, compose.yaml): never appended
# to, so it never grows. A copy made by the panel or the daily task writes it at once too.

$StatusTaskName = 'dilovod status'
$StatusEvery = 10  # minutes

function Get-StatusDir { return (Join-Path $DataDir 'status') }

function ConvertTo-StatusTime($At) {
    <# Local time with its offset, e.g. 2026-11-14T03:00:00.0000000+02:00; $null stays $null #>
    if ($null -eq $At) { return $null }
    return ([DateTimeOffset]$At).ToString('o')
}

function Get-StatusData {
    <# What the «Сервер» tab shows of this computer: the newest copy of any kind, how many copies
       and how much they take, free space on the data folder's drive #>
    $all = @(@(Get-Backups 'copy') + @(Get-Backups 'daily') + @(Get-Backups 'update') | Where-Object { $_ })
    $newest = $all | Sort-Object { Get-BackupStamp $_.Name } -Descending | Select-Object -First 1
    $bytes = 0
    if (Test-Path -LiteralPath $BackupsDir) {
        $sum = (Get-ChildItem -LiteralPath $BackupsDir -Recurse -File -ErrorAction SilentlyContinue | Measure-Object -Property Length -Sum).Sum
        if ($sum) { $bytes = [int64]$sum }
    }
    $root = [System.IO.Path]::GetPathRoot($DataDir)
    $free = $null; $total = $null
    try { $drive = New-Object System.IO.DriveInfo($root); $free = [int64]$drive.AvailableFreeSpace; $total = [int64]$drive.TotalSize } catch { }
    $last = $null
    if ($newest) { $last = ConvertTo-StatusTime (ConvertFrom-BackupStamp (Get-BackupStamp $newest.Name)) }
    return [ordered]@{
        updated_at       = ConvertTo-StatusTime (Get-Date)
        last_backup_at   = $last
        backups          = $all.Count
        backups_bytes    = $bytes
        disk             = $root.TrimEnd([char]92)
        disk_free_bytes  = $free
        disk_total_bytes = $total
    }
}

function Write-Status {
    <# Overwrite status.json: a temporary file first, then a rename, so the API never reads half a file.
       Errors only go to setup.log: the tab then says the status is old. #>
    try {
        $dir = Get-StatusDir
        if (-not (Test-Path -LiteralPath $dir)) { [void](New-Item -ItemType Directory -Force $dir) }
        $json = (Get-StatusData) | ConvertTo-Json -Compress
        $tmp = Join-Path $dir 'status.json.tmp'
        [System.IO.File]::WriteAllText($tmp, $json, (New-Object System.Text.UTF8Encoding($false)))
        Move-Item -LiteralPath $tmp -Destination (Join-Path $dir 'status.json') -Force
    } catch { Write-SetupLog "Не вдалося записати status.json: $_" }
}

function Get-StatusTaskArgs([string]$Folder) {
    return "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$($Folder.TrimEnd([char]92))\start.ps1`" -Status"
}

function Sync-StatusTask {
    <# Like the daily copy: each panel start points the task at this version folder. Returns $null or the error text. #>
    try {
        $task = Get-ScheduledTask -TaskName $StatusTaskName -ErrorAction SilentlyContinue
        $taskArgs = Get-StatusTaskArgs $Root
        if ($task -and @($task.Actions)[0].Arguments -eq $taskArgs) { return $null }
        $action = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument $taskArgs -WorkingDirectory $Root
        $trigger = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(1) -RepetitionInterval (New-TimeSpan -Minutes $StatusEvery)
        $set = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Minutes 5)
        $who = New-ScheduledTaskPrincipal -UserId ([Security.Principal.WindowsIdentity]::GetCurrent().Name) -LogonType Interactive -RunLevel Limited
        [void](Register-ScheduledTask -TaskName $StatusTaskName -Action $action -Trigger $trigger -Settings $set -Principal $who -Description 'dilovod: status.json for the web «Сервер» tab (copies, disk). Changed by the dilovod panel.' -Force)
        Write-SetupLog "Стан для вкладки «Сервер» оновлюватиметься кожні $StatusEvery хв: $Root"
        return $null
    } catch {
        Write-SetupLog "Не вдалося налаштувати оновлення стану: $_"
        return "$_"
    }
}

# --- The relay (1.6.3, ADR-0035) --------------------------------------------------------------
# Docker Desktop hides the address of the computer that opened dilovod. dilovod-relay.exe takes
# the public ports (HTTPS_PORT, HTTP_PORT, CERT_PORT of .env) and passes every connection to Caddy,
# which Docker publishes on 127.0.0.1 only (compose.yaml: 18443, 18080, 18088), with the real
# address in a PROXY header in front. It runs from <data>\relay\, not from program\: a running
# .exe would stop the program folder from being swapped on update. The task «dilovod relay»
# starts it at logon (like Docker Desktop) and every minute again if it has stopped; a second
# copy is never started while one runs.

$RelayTaskName = 'dilovod relay'
$RelayExeName = 'dilovod-relay.exe'
$RelayProcess = 'dilovod-relay'
$RelayInner = @{ 'HTTPS_PORT' = 18443; 'HTTP_PORT' = 18080; 'CERT_PORT' = 18088 }  # compose.yaml, 127.0.0.1

function Get-RelayExe { return (Join-Path (Join-Path $DataDir 'relay') $RelayExeName) }

function Get-RelayArgs($Settings, [string]$LogFile) {
    <# Public port of .env -> the port Docker publishes on 127.0.0.1, for each of the three #>
    $defaults = @{ 'HTTPS_PORT' = '443'; 'HTTP_PORT' = '80'; 'CERT_PORT' = '8080' }
    $routes = foreach ($key in @('HTTPS_PORT', 'HTTP_PORT', 'CERT_PORT')) {
        $public = [string]$Settings[$key]
        if ($public -notmatch '^\d+$') { $public = $defaults[$key] }
        "-route :$public=127.0.0.1:$($RelayInner[$key])"
    }
    return (($routes -join ' ') + " -log `"$LogFile`"")
}

function Test-RelayRunning { return [bool](Get-Process -Name $RelayProcess -ErrorAction SilentlyContinue) }

function Stop-Relay {
    try { Stop-ScheduledTask -TaskName $RelayTaskName -ErrorAction SilentlyContinue } catch { }
    Get-Process -Name $RelayProcess -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
    for ($i = 0; $i -lt 20 -and (Test-RelayRunning); $i++) { Start-Sleep -Milliseconds 250 }
}

function Sync-Relay {
    <# The relay of this program folder in <data>\relay, its task, running. Called after every start
       of dilovod and when the panel opens. Returns $null or the error text; every change is logged. #>
    try {
        $src = Join-Path $Root $RelayExeName
        $exe = Get-RelayExe
        if (Test-Path -LiteralPath $src) {
            if (-not (Test-Path -LiteralPath $exe) -or (Get-FileHash -LiteralPath $src).Hash -ne (Get-FileHash -LiteralPath $exe).Hash) {
                Stop-Relay
                [void](New-Item -ItemType Directory -Force (Split-Path $exe))
                Copy-Item -LiteralPath $src -Destination $exe -Force
                Write-SetupLog "Перехідник адрес оновлено: $exe"
            }
        } elseif (-not (Test-Path -LiteralPath $exe)) {
            return "У папці програми немає $RelayExeName, тому dilovod відкривається лише на цьому сервері. Розпакуйте архів версії ще раз і запустіть start.cmd."
        }
        $relayArgs = Get-RelayArgs (Read-Settings) (Join-Path $DataDir 'logs\relay.log')
        $task = Get-ScheduledTask -TaskName $RelayTaskName -ErrorAction SilentlyContinue
        if (-not $task -or @($task.Actions)[0].Execute -ne $exe -or @($task.Actions)[0].Arguments -ne $relayArgs) {
            Stop-Relay
            $me = [Security.Principal.WindowsIdentity]::GetCurrent().Name
            $action = New-ScheduledTaskAction -Execute $exe -Argument $relayArgs -WorkingDirectory (Split-Path $exe)
            $atLogon = New-ScheduledTaskTrigger -AtLogOn -User $me
            # no duration: repeats for as long as the task exists; IgnoreNew keeps it to one copy
            $everyMinute = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(1) -RepetitionInterval (New-TimeSpan -Minutes 1)
            $set = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable -MultipleInstances IgnoreNew -ExecutionTimeLimit ([TimeSpan]::Zero)
            $who = New-ScheduledTaskPrincipal -UserId $me -LogonType Interactive -RunLevel Limited
            [void](Register-ScheduledTask -TaskName $RelayTaskName -Action $action -Trigger @($atLogon, $everyMinute) -Settings $set -Principal $who -Description 'dilovod: real addresses of the computers that open dilovod (relay in front of Docker). Changed by the dilovod panel.' -Force)
            Write-SetupLog "Перехідник адрес заплановано: $exe $relayArgs"
        }
        if (-not (Test-RelayRunning)) {
            Start-ScheduledTask -TaskName $RelayTaskName
            for ($i = 0; $i -lt 12 -and -not (Test-RelayRunning); $i++) { Start-Sleep -Milliseconds 250 }
        }
        return $null
    } catch {
        Write-SetupLog "Перехідник адрес не запущено: $_"
        return "Перехідник адрес не запущено, тому dilovod відкривається лише на цьому сервері.`n`n$_"
    }
}

function Get-FirewallScript([string]$Exe) {
    <# Run as administrator, once: every rule for the relay goes (a «Скасувати» in the Windows
       firewall window leaves a blocking one) and one rule lets it take connections. #>
    $quoted = "'" + ($Exe -replace "'", "''") + "'"
    return "Get-NetFirewallApplicationFilter -Program $quoted -ErrorAction SilentlyContinue | Get-NetFirewallRule | Remove-NetFirewallRule; " +
        "New-NetFirewallRule -DisplayName 'dilovod relay' -Direction Inbound -Action Allow -Program $quoted -Profile Any | Out-Null"
}

function Set-RelayFirewall {
    <# One question «Дозволити зміни?» per relay path; RELAY_FIREWALL in .env remembers it was done #>
    $exe = Get-RelayExe
    $s = Read-Settings
    if ($s['RELAY_FIREWALL'] -eq $exe -or -not (Test-Path -LiteralPath $exe)) { return }
    Show-Message "dilovod попросить дозволу адміністратора, щоб брандмауер Windows пропускав колег до перехідника адрес ($RelayExeName). Це один раз."
    try {
        $encoded = [Convert]::ToBase64String([System.Text.Encoding]::Unicode.GetBytes((Get-FirewallScript $exe)))
        $p = Start-Process powershell.exe -ArgumentList '-NoProfile', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-EncodedCommand', $encoded -Verb RunAs -Wait -PassThru
        if ($p.ExitCode -ne 0) { throw "код $($p.ExitCode)" }
        $s['RELAY_FIREWALL'] = $exe
        Write-Settings $s
        Write-SetupLog "Брандмауер: правило для $exe"
    } catch {
        Write-SetupLog "Брандмауер: правило для перехідника не додано: $_"
        Show-Message "Правило брандмауера не додано. Якщо колеги не відкривають dilovod, відкрийте панель ще раз і дозвольте зміни.`n`n$_" 'Warning'
    }
}

function Restore-FromBackup($Point, $Progress) {
    <# «Відновити з копії». First a copy of the current state (so this can be undone), then the
       database, and for a manual copy the documents too; then dilovod starts again. The program
       version stays as it is: a dump from an older version is brought up to date at start.
       Certificate, .env and templates are not touched. Returns $null or the error text. #>
    Write-SetupLog "Відновлення з копії: $($Point.Path)"
    Step-Progress $Progress 0 'Щоб це можна було скасувати.'
    $safety = Save-Copy $Progress.Detail -NoPrune
    if ($safety.Error) { return "Копію поточного стану не зроблено, нічого не змінено:`n`n$($safety.Error)" }
    Write-SetupLog "Копія стану перед відновленням: $($safety.Path)"
    Step-Progress $Progress 1 'dilovod зупинено на час відновлення.'
    $dump = $Point.Path
    if ($Point.Kind -eq 'copy') { $dump = Join-Path $Point.Path 'db.dump' }
    $err = Restore-DbDump $dump
    if (-not $err -and $Point.Kind -eq 'copy') {
        Step-Progress $Progress 2 'Документи з копії замість поточних.'
        $err = Restore-Storage (Join-Path $Point.Path 'storage')
    }
    Step-Progress $Progress 3 'До 2 хвилин.'
    $startErr = Start-Procheck  # also after a failure: dilovod must not stay stopped
    Remove-OldBackups 'copy' $KeepCopies
    if ($err) { return "$err`n`ndilovod запущено знову. Копія стану перед відновленням: $($safety.Path)" }
    if ($startErr) { return $startErr }
    Write-SetupLog "Відновлено з копії: $($Point.Path)"
    return $null
}

# --- Docker sees the templates? (1.4, ADR-0028) --------------------------------------------------
# Windows can see a folder that Docker Desktop sees empty: a BitLocker disk unlocked after Docker
# started (06.11). The API then finds no templates and does not start, after the update already
# changed the database. So before an update and before every start, look with Docker's own eyes.

$script:DockerBlind = $false  # the last check: Docker sees no templates (offer the restart)

function Measure-TemplateListing([string]$Listing) {
    <# `ls -1` of the templates folder -> how many .docx have their .toml next to them #>
    $names = @($Listing -split "`r?`n" | ForEach-Object { $_.Trim() } | Where-Object { $_ })
    $toml = @{}
    foreach ($n in $names) { if ($n -match '^(.+)\.toml$') { $toml[$Matches[1].ToLowerInvariant()] = $true } }
    $pairs = 0
    foreach ($n in $names) {
        if ($n -match '^(.+)\.docx$' -and -not $n.StartsWith('~$') -and $toml.ContainsKey($Matches[1].ToLowerInvariant())) { $pairs++ }
    }
    return $pairs
}

function Get-TemplatesBlindText {
    return "Docker не бачить шаблонів у $TemplatesDir.`n`nЯкщо диск відкрився (BitLocker) після запуску Docker — перезапустіть Docker Desktop. Шаблони в папці Windows бачить, але Docker дивиться на неї так, як вона була до відкриття диска."
}

function Test-TemplatesInDocker([string]$Version) {
    <# @{ Ok; Pairs; Text }. Ok is $false only when Docker clearly sees no template; when the check
       itself cannot run (no image yet, Docker hiccup) it is logged and the start goes on. #>
    $script:DockerBlind = $false
    if (-not $Version) { $Version = (Read-Settings)['DILOVOD_VERSION'] }
    $mount = ($TemplatesDir -replace '\\', '/') + ':/t:ro'
    $r = Invoke-Docker -Arguments @('run', '--rm', '-v', $mount, '--entrypoint', 'ls', "dilovod-api:$Version", '-1', '/t') -TimeoutSec 120
    if ($r.Code -ne 0) {
        Write-SetupLog "Перевірку шаблонів очима Docker пропущено (dilovod-api:$Version): $($r.Text)"
        return [pscustomobject]@{ Ok = $true; Pairs = -1; Text = '' }
    }
    $pairs = Measure-TemplateListing $r.Text
    if ($pairs -gt 0) { return [pscustomobject]@{ Ok = $true; Pairs = $pairs; Text = '' } }
    $script:DockerBlind = $true
    Write-SetupLog "Docker не бачить шаблонів у $TemplatesDir (dilovod-api:$Version)"
    return [pscustomobject]@{ Ok = $false; Pairs = 0; Text = (Get-TemplatesBlindText) }
}

# --- «Перезапустити Docker» (1.4, Дмитрий 06.11) ------------------------------------------------

function Find-DockerDesktop {
    <# Docker Desktop.exe: where the running one lives, else the usual install place #>
    try {
        $running = Get-Process -Name 'Docker Desktop' -ErrorAction SilentlyContinue | Select-Object -First 1
        if ($running -and $running.Path) { return $running.Path }
    } catch { }
    $docker = Find-Docker
    if ($docker) {
        $near = Join-Path (Split-Path (Split-Path (Split-Path $docker))) 'Docker Desktop.exe'  # ...\Docker\resources\bin\docker.exe
        if (Test-Path -LiteralPath $near) { return $near }
    }
    foreach ($base in @($env:ProgramFiles, ${env:ProgramW6432})) {
        if (-not $base) { continue }
        $p = Join-Path $base 'Docker\Docker\Docker Desktop.exe'
        if (Test-Path -LiteralPath $p) { return $p }
    }
    return $null
}

function Restart-DockerDesktop($Progress) {
    <# Quit Docker Desktop, `wsl --shutdown` (Docker's view of the disks is rebuilt), start it again,
       wait for `docker info` (every 5 s, up to 180 s). Returns $null or the error text. #>
    $exe = Find-DockerDesktop
    if (-not $exe) { return 'Docker Desktop не знайдено на цьому комп''ютері (Docker Desktop.exe). Запустіть його вручну.' }
    Write-SetupLog "Перезапуск Docker Desktop: $exe"
    Step-Progress $Progress 0 'Закриваємо Docker Desktop.'
    foreach ($name in @('Docker Desktop', 'com.docker.backend', 'com.docker.build', 'com.docker.dev-envs')) {
        try { Get-Process -Name $name -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue } catch { }
    }
    Step-Progress $Progress 1 'wsl --shutdown'
    $wsl = Join-Path $env:SystemRoot 'System32\wsl.exe'
    if (Test-Path -LiteralPath $wsl) {
        $r = Invoke-Tool -Exe $wsl -Arguments @('--shutdown') -TimeoutSec 120
        if ($r.Code -ne 0) { Write-SetupLog "wsl --shutdown: код $($r.Code) $($r.Text)" }
    } else { Write-SetupLog 'wsl.exe не знайдено: пропускаємо wsl --shutdown' }
    Step-Progress $Progress 2 'Запускаємо Docker Desktop і чекаємо, поки він відповість (до 3 хвилин).'
    try { Start-Process -FilePath $exe } catch { return "Docker Desktop не запустився: $_" }
    $watch = [System.Diagnostics.Stopwatch]::StartNew()
    while ($watch.Elapsed.TotalSeconds -lt 180) {
        for ($i = 0; $i -lt 50; $i++) { [System.Windows.Forms.Application]::DoEvents(); Start-Sleep -Milliseconds 100 }
        $r = Invoke-Docker -Arguments @('info', '--format', '{{.ServerVersion}}') -TimeoutSec 20
        if ($r.Code -eq 0) {
            Write-SetupLog "Docker Desktop знову працює за $([math]::Round($watch.Elapsed.TotalSeconds)) с"
            return $null
        }
        $Progress.Detail.Text = "Docker ще запускається… $([math]::Round($watch.Elapsed.TotalSeconds)) с"
    }
    return 'Docker Desktop не відповів за 3 хвилини. Відкрийте його вручну, дочекайтеся «Engine running» і натисніть «Запустити».'
}

function Invoke-DockerRestart([switch]$Ask) {
    <# The button and the offer after «Docker не бачить шаблонів»: confirm, restart, start dilovod.
       Returns $true when dilovod runs afterwards. #>
    $text = "Перезапустити Docker Desktop?`n`nПанель закриє Docker Desktop, виконає «wsl --shutdown» і запустить Docker знову, потім запустить dilovod. Займе 1–3 хвилини, сайт на цей час недоступний.`n`n«wsl --shutdown» зупиняє й інші системи WSL на цьому комп'ютері, якщо вони є. Дані dilovod (база, документи, шаблони) не зачіпаються."
    if ([System.Windows.Forms.MessageBox]::Show($text, 'dilovod', 'YesNo', 'Question') -ne 'Yes') { return $false }
    $pr = New-Progress 'Перезапуск Docker' @('Закриваємо Docker Desktop', 'wsl --shutdown', 'Запускаємо Docker Desktop', 'Запускаємо dilovod')
    $err = Restart-DockerDesktop $pr
    if (-not $err) { Step-Progress $pr 3 'До 2 хвилин.'; $err = Start-Procheck }
    Close-Progress $pr (-not $err)
    if ($err) { Show-Error $err 'Після перезапуску Docker dilovod не запустився'; return $false }
    Write-SetupLog 'Docker перезапущено, dilovod працює'
    Show-Message 'Docker перезапущено, dilovod працює.'
    return $true
}

function Show-StartError([string]$Err, [string]$Title) {
    <# A failed start or update; when Docker sees no templates, offer the restart right away #>
    if ($script:DockerBlind) {
        $text = "$Err`n`nПерезапустити Docker зараз?"
        if ([System.Windows.Forms.MessageBox]::Show($text, 'dilovod', 'YesNo', 'Warning') -eq 'Yes') { [void](Invoke-DockerRestart) }
        return
    }
    Show-Message ("${Title}:`n`n" + $Err) 'Warning'
}

function Get-FolderSizeMb([string]$Path) {
    $sum = (Get-ChildItem -LiteralPath $Path -Recurse -File -ErrorAction SilentlyContinue | Measure-Object Length -Sum).Sum
    if (-not $sum) { return 0 }
    return [math]::Round($sum / 1MB)
}

function Get-FreeGb([string]$Path) {
    <# Free space on the disk of $Path, whole GB; $null when the disk cannot be read #>
    try { return [math]::Floor((New-Object System.IO.DriveInfo ([System.IO.Path]::GetPathRoot($Path))).AvailableFreeSpace / 1GB) }
    catch { return $null }
}

function Format-DiskLine([string]$Label, $FreeGb, [int]$LowGb = 10) {
    <# One line for the «Стан» tab and whether it is too little #>
    if ($null -eq $FreeGb) { return @{ Text = "${Label}: не вдалося прочитати"; Low = $false } }
    $low = $FreeGb -lt $LowGb
    $text = "${Label}: вільно $FreeGb ГБ"
    if ($low) { $text += " — замало, звільніть місце (dilovod потрібно щонайменше $LowGb ГБ)" }
    return @{ Text = $text; Low = $low }
}

function Get-InstallProblems {
    <# Empty when .env, Docker, images and containers are all in place #>
    $problems = @()
    $state = Get-DockerState
    if ($state -eq 'missing') { return @('Docker Desktop не встановлений.') }
    if ($state -eq 'stopped') { return @('Docker Desktop не запущений.') }
    $images = Invoke-Compose -Arguments @('config', '--images')
    if ($images.Code -ne 0) { return @("Не вдалося прочитати compose.yaml / .env:`n$($images.Text)") }
    foreach ($image in ($images.Text -split "`r?`n" | Where-Object { $_ })) {
        $r = Invoke-Docker -Arguments @('image', 'inspect', '--format', '{{.Id}}', $image) -TimeoutSec 30
        if ($r.Code -ne 0) { $problems += "Немає образу $image у Docker." }
    }
    $ps = Invoke-Compose -Arguments @('ps', '-a', '--format', '{{.Service}}')
    $present = @($ps.Text -split "`r?`n")
    foreach ($service in @('db', 'api', 'web')) {
        if ($present -notcontains $service) { $problems += "Контейнер $service не створений." }
    }
    return $problems
}

function Get-Fingerprint {
    $tmp = Join-Path $env:TEMP 'dilovod-root.crt'
    $r = Invoke-Compose -Arguments @('cp', 'web:/data/caddy/pki/authorities/local/root.crt', $tmp)
    if ($r.Code -ne 0 -or -not (Test-Path $tmp)) { return '—' }
    $cert = New-Object System.Security.Cryptography.X509Certificates.X509Certificate2($tmp)
    $hash = [System.Security.Cryptography.SHA256]::Create().ComputeHash($cert.RawData)
    Remove-Item $tmp -ErrorAction SilentlyContinue
    return (($hash | ForEach-Object { $_.ToString('X2') }) -join ':')
}

function New-Shortcuts([string]$Folder, $Settings) {
    <# dilovod.url (the site) and «dilovod — панель керування.lnk», both with the icon #>
    $url = Get-PublicUrl $Settings
    $urlLines = @('[InternetShortcut]', "URL=$url")
    if (Test-Path $IconFile) { $urlLines += @("IconFile=$IconFile", 'IconIndex=0') }
    [System.IO.File]::WriteAllLines((Join-Path $Folder 'dilovod.url'), $urlLines)
    $shell = New-Object -ComObject WScript.Shell
    $lnk = $shell.CreateShortcut((Join-Path $Folder 'dilovod — панель керування.lnk'))
    $lnk.TargetPath = Join-Path $Root 'start.cmd'
    $lnk.WorkingDirectory = $Root
    $lnk.WindowStyle = 7  # minimized: the cmd window does not flash
    if (Test-Path $IconFile) { $lnk.IconLocation = "$IconFile,0" }
    $lnk.Save()
}

function New-DesktopShortcuts($Settings) {
    New-Shortcuts ([Environment]::GetFolderPath('Desktop')) $Settings
    New-Shortcuts $Root $Settings  # the same two in C:\dilovod: start.cmd itself cannot have an icon
}

# --- Templates from a folder (1.4.3, Дмитрий 11.11) -----------------------------------------------
# «Завантажити шаблони з папки…»: pick the folder on a flash drive, dilovod copies the pairs
# NN_name.docx + NN_name.toml into templates\. A .docx without its .toml is not copied (dilovod
# would not start); what it replaced is kept until the check passes, so a bad set can be undone.

function Get-TemplatePairs([string[]]$Names) {
    <# Names of files in a folder -> @{ Pairs (stems with both); NoToml; NoDocx } — case-insensitive #>
    $docx = @{}; $toml = @{}
    foreach ($n in @($Names | Where-Object { $_ })) {
        if ($n -match '^(.+)\.docx$') { $docx[$Matches[1].ToLowerInvariant()] = $Matches[1] }
        elseif ($n -match '^(.+)\.toml$') { $toml[$Matches[1].ToLowerInvariant()] = $Matches[1] }
    }
    $pairs = @($docx.Keys | Where-Object { $toml.ContainsKey($_) } | ForEach-Object { $docx[$_] } | Sort-Object)
    $noToml = @($docx.Keys | Where-Object { -not $toml.ContainsKey($_) } | ForEach-Object { "$($docx[$_]).docx" } | Sort-Object)
    $noDocx = @($toml.Keys | Where-Object { -not $docx.ContainsKey($_) } | ForEach-Object { "$($toml[$_]).toml" } | Sort-Object)
    return @{ Pairs = $pairs; NoToml = $noToml; NoDocx = $noDocx }
}

function Import-Templates([string]$From) {
    <# Copies the pairs from $From into templates\. Returns @{ Error; Copied; Skipped; Undo }:
       Undo — what to put back if the check fails (replaced files saved aside, new ones removed). #>
    $result = @{ Error = $null; Copied = @(); Skipped = @(); Undo = @() }
    $names = @(Get-ChildItem -LiteralPath $From -File -ErrorAction SilentlyContinue | ForEach-Object { $_.Name })
    $found = Get-TemplatePairs $names
    $result.Skipped = @($found.NoToml)
    if (-not $found.Pairs.Count) {
        $result.Error = "У папці $From немає пар «шаблон.docx + шаблон.toml»."
        if ($found.NoToml.Count) { $result.Error += " Без .toml: " + ($found.NoToml -join ', ') + '.' }
        return $result
    }
    if ((Resolve-Path -LiteralPath $From).Path.TrimEnd([char]92) -ieq $TemplatesDir.TrimEnd([char]92)) {
        $result.Error = 'Це і є папка templates: шаблони вже тут.'
        return $result
    }
    if (-not (Test-Path -LiteralPath $TemplatesDir)) { [void](New-Item -ItemType Directory -Force $TemplatesDir) }
    $aside = Join-Path $DataDir ("logs/templates-before-" + (Get-Date -Format 'yyyy-MM-dd_HH-mm-ss'))
    try {
        foreach ($stem in $found.Pairs) {
            foreach ($ext in @('.docx', '.toml')) {
                $name = (Get-ChildItem -LiteralPath $From -File | Where-Object { $_.Name -ieq "$stem$ext" } | Select-Object -First 1).Name
                $dest = Join-Path $TemplatesDir $name
                if (Test-Path -LiteralPath $dest) {
                    if (-not (Test-Path -LiteralPath $aside)) { [void](New-Item -ItemType Directory -Force $aside) }
                    Copy-Item -LiteralPath $dest -Destination (Join-Path $aside $name) -Force
                    $result.Undo += [pscustomobject]@{ Path = $dest; Saved = (Join-Path $aside $name) }
                } else {
                    $result.Undo += [pscustomobject]@{ Path = $dest; Saved = $null }
                }
                Copy-Item -LiteralPath (Join-Path $From $name) -Destination $dest -Force
                $result.Copied += $name
            }
        }
        Write-SetupLog "Шаблони з $From у ${TemplatesDir}: $($result.Copied -join ', ')$(if ($result.Skipped.Count) { '; без .toml, не скопійовано: ' + ($result.Skipped -join ', ') })"
    } catch {
        Undo-TemplateImport $result.Undo
        $result.Error = "Шаблони не скопійовано: $_"
        $result.Copied = @()
        Write-SetupLog $result.Error
    }
    return $result
}

function Undo-TemplateImport($Undo) {
    <# Puts templates\ back as it was before Import-Templates #>
    foreach ($u in @($Undo | Where-Object { $_ })) {
        try {
            if ($u.Saved) { Copy-Item -LiteralPath $u.Saved -Destination $u.Path -Force }
            else { Remove-Item -LiteralPath $u.Path -Force -ErrorAction SilentlyContinue }
        } catch { Write-SetupLog "Не вдалося повернути $($u.Path): $_" }
    }
}

function Select-TemplateFolder {
    <# The folder picker; $null when cancelled #>
    $dlg = New-Object System.Windows.Forms.FolderBrowserDialog
    $dlg.Description = 'Папка з шаблонами: файли .docx разом із їхніми .toml (наприклад, на флешці)'
    $dlg.ShowNewFolderButton = $false
    if ($dlg.ShowDialog() -eq 'OK') { return $dlg.SelectedPath }
    return $null
}

function Format-ImportResult($Result) {
    $text = "Скопійовано шаблонів: $([math]::Floor($Result.Copied.Count / 2))."
    if ($Result.Skipped.Count) { $text += "`n`nНе скопійовано — немає .toml: " + ($Result.Skipped -join ', ') + '. Без .toml dilovod не запуститься з таким шаблоном.' }
    return $text
}

function Test-Templates {
    <# @{ Ok; Text } — the same check the API does at start #>
    $r = Invoke-Compose -Arguments @('exec', '-T', 'api', 'python', '-m', 'dilovod', 'check-templates')
    return [pscustomobject]@{ Ok = ($r.Code -eq 0); Text = $r.Text }
}

# === the wizard ============================================================================

function Show-Wizard {
    $version = Get-PackageVersion
    $settings = Read-Settings
    $form = New-Object System.Windows.Forms.Form
    $form.Text = "dilovod $version — встановлення"
    $form.Size = New-Object System.Drawing.Size(900, 600)
    $form.StartPosition = 'CenterScreen'; $form.FormBorderStyle = 'FixedDialog'; $form.MaximizeBox = $false
    $form.BackColor = [System.Drawing.Color]::White; $form.Font = $Font
    Set-AppIcon $form

    $side = New-Object System.Windows.Forms.Panel
    $side.Dock = 'Left'; $side.Width = 230; $side.BackColor = $Navy
    $form.Controls.Add($side)
    $side.Controls.Add((New-Label 'dilovod' 24 24 180 30 $FontTitle ([System.Drawing.Color]::White)))
    $side.Controls.Add((New-Label 'майстер встановлення' 24 56 180 22 $Font ([System.Drawing.Color]::FromArgb(183, 196, 223))))

    $names = @('Перевірка Docker', 'Образи програми', 'Налаштування', 'Запуск', 'Перший адміністратор', 'Готово')
    $stepLabels = @()
    for ($i = 0; $i -lt $names.Count; $i++) {
        $l = New-Label "$($i + 1)   $($names[$i])" 24 (110 + $i * 40) 190 26 $Font ([System.Drawing.Color]::FromArgb(140, 154, 181))
        $side.Controls.Add($l); $stepLabels += $l
    }

    $content = New-Object System.Windows.Forms.Panel
    $content.Location = New-Object System.Drawing.Point(250, 20); $content.Size = New-Object System.Drawing.Size(620, 470)
    $form.Controls.Add($content)
    $back = New-Button 'Назад' 470 505 130
    $next = New-Button 'Далі' 610 505 250 -Primary
    $form.Controls.Add($back); $form.Controls.Add($next)

    $state = @{ Step = 0; Done = @($false, $false, $false, $false, $false, $false) }

    function Set-Ready([bool]$Ok) { $state.Done[$state.Step] = $Ok; $next.Enabled = $Ok }

    # --- step 1: Docker
    $p1 = New-Object System.Windows.Forms.Panel; $p1.Dock = 'Fill'
    $p1.Controls.Add((New-Label 'Перевірка Docker' 0 0 600 34 $FontTitle))
    $p1.Controls.Add((New-Label 'dilovod працює всередині Docker Desktop. Переконаймося, що він встановлений і запущений.' 0 44 600 44 $Font $Muted))
    $dockerStatus = New-Label '' 0 100 600 60 $FontBold
    $dockerAction = New-Button '' 0 170 260 -Primary
    $dockerAgain = New-Button 'Перевірити ще раз' 270 170 180
    $p1.Controls.AddRange(@($dockerStatus, $dockerAction, $dockerAgain))
    $checkDocker = {
        $dockerStatus.Text = 'Перевіряємо…'; $dockerStatus.ForeColor = $Ink; $dockerAction.Visible = $false
        $dockerAgain.Left = 0
        $s = Get-DockerState
        if ($s -eq 'running') {
            $dockerStatus.Text = '✓ Docker Desktop встановлений і запущений.'; $dockerStatus.ForeColor = $Green
            Set-Ready $true
        } elseif ($s -eq 'stopped') {
            $dockerStatus.Text = 'Docker Desktop встановлений, але не запущений.'; $dockerStatus.ForeColor = $Red
            $dockerAction.Text = 'Відкрити Docker Desktop'; $dockerAction.Visible = $true; $dockerAgain.Left = 270; Set-Ready $false
        } else {
            $dockerStatus.Text = "Docker Desktop не встановлений. Інсталятор — у папці installers."; $dockerStatus.ForeColor = $Red
            $dockerAction.Text = 'Встановити Docker Desktop'; $dockerAction.Visible = $true; $dockerAgain.Left = 270; Set-Ready $false
        }
    }
    $dockerAgain.Add_Click($checkDocker)
    $dockerAction.Add_Click({
        if ($dockerAction.Text -like 'Відкрити*') {
            $exe = Join-Path $env:ProgramFiles 'Docker\Docker\Docker Desktop.exe'
            if (Test-Path $exe) { Start-Process -FilePath $exe }
            $dockerStatus.Text = 'Запускаємо Docker Desktop, це до 2 хвилин…'; $dockerStatus.ForeColor = $Ink
            for ($t = 0; $t -lt 60; $t++) {
                for ($k = 0; $k -lt 25; $k++) { [System.Windows.Forms.Application]::DoEvents(); Start-Sleep -Milliseconds 80 }
                if ((Get-DockerState) -eq 'running') { break }
            }
            & $checkDocker
        } else {
            $installer = Get-ChildItem -Path $InstallersDir -Filter 'Docker Desktop Installer*.exe' -ErrorAction SilentlyContinue | Select-Object -First 1
            if (-not $installer) { Show-Message 'У папці installers немає «Docker Desktop Installer.exe».' 'Warning'; return }
            Start-Process -FilePath $installer.FullName -ArgumentList 'install', '--accept-license' -Verb RunAs -Wait
            Show-Message 'Після встановлення Docker Desktop може попросити перезавантажити комп''ютер. Потім запустіть start.cmd ще раз.'
            & $checkDocker
        }
    })

    # --- step 2: images
    $p2 = New-Object System.Windows.Forms.Panel; $p2.Dock = 'Fill'
    $p2.Controls.Add((New-Label 'Образи програми' 0 0 600 34 $FontTitle))
    $p2.Controls.Add((New-Label 'Завантажуємо образи з папки images. Інтернет не потрібен. Займе 1–3 хвилини.' 0 44 600 44 $Font $Muted))
    $loadButton = New-Button 'Завантажити образи' 0 100 220 -Primary
    $loadStatus = New-Label '' 0 150 600 80
    $p2.Controls.AddRange(@($loadButton, $loadStatus))
    $checkImages = {
        # the version's images already loaded (a repair run): nothing to do, loading again optional
        if ($state.Done[1]) { return }
        $pg = 'postgres:17-alpine'
        $m = Select-String -Path (Join-Path $Root 'compose.yaml') -Pattern 'image:\s*(postgres:\S+)' -ErrorAction SilentlyContinue | Select-Object -First 1
        if ($m) { $pg = $m.Matches[0].Groups[1].Value }
        $missing = @()
        foreach ($image in @("dilovod-api:$version", "dilovod-web:$version", $pg)) {
            $r = Invoke-Docker -Arguments @('image', 'inspect', '--format', '{{.Id}}', $image) -TimeoutSec 30
            if ($r.Code -ne 0) { $missing += $image }
        }
        if (-not $missing.Count) {
            $loadStatus.Text = "✓ Образи версії $version уже є в Docker — можна йти далі. Завантажити заново — лише якщо щось не працює."
            $loadStatus.ForeColor = $Green; $loadButton.Text = 'Завантажити заново'
            Set-Ready $true
        }
    }
    $loadButton.Add_Click({
        $loadButton.Enabled = $false; $next.Enabled = $false
        $err = Import-Images $loadStatus
        if ($err) {
            $loadStatus.Text = "Не вдалося: $err"; $loadStatus.ForeColor = $Red; $loadButton.Enabled = $true
        } else {
            $loadStatus.Text = "✓ " + $loadStatus.Text; $loadStatus.ForeColor = $Green; Set-Ready $true
        }
    })

    # --- step 3: settings
    $p3 = New-Object System.Windows.Forms.Panel; $p3.Dock = 'Fill'
    $p3.Controls.Add((New-Label 'Налаштування' 0 0 600 34 $FontTitle))
    $p3.Controls.Add((New-Label 'Папка даних: налаштування (.env), шаблони, журнал' 0 44 600 22 $FontBold))
    $dataBox = New-TextBox 0 70 360
    $dataPick = New-Button 'Змінити…' 370 67 110
    $dataOpen = New-Button 'Відкрити' 490 67 110
    $dataHint = New-Label '' 0 102 600 40 $Font $Muted
    $p3.Controls.AddRange(@($dataBox, $dataPick, $dataOpen, $dataHint))
    $p3.Controls.Add((New-Label 'За якою адресою колеги відкриватимуть dilovod' 0 150 600 22 $FontBold))
    $address = New-Object System.Windows.Forms.ComboBox
    $address.Location = New-Object System.Drawing.Point(0, 176); $address.Size = New-Object System.Drawing.Size(300, 28); $address.Font = $Font
    foreach ($a in Get-Addresses) { [void]$address.Items.Add($a) }
    if ($address.Items.Count) { $address.SelectedIndex = 0 }
    if ($settings['SITE_ADDRESS']) { $address.Text = Get-PrimaryAddress $settings }  # a repair run keeps the address
    $p3.Controls.Add($address)
    $p3.Controls.Add((New-Label 'IP-адреса сервера в мережі (DNS немає). Можна вписати свою.' 0 208 600 22 $Font $Muted))
    $portText = New-Label '' 0 240 600 50
    $p3.Controls.Add($portText)
    $tplText = New-Label '' 0 296 600 50
    $tplImport = New-Button 'Завантажити шаблони з папки…' 0 352 250 -Primary
    $tplOpen = New-Button 'Відкрити папку templates' 260 352 210
    $tplAgain = New-Button 'Перевірити' 480 352 120
    $p3.Controls.AddRange(@($tplText, $tplImport, $tplOpen, $tplAgain))
    $tplOpen.Add_Click({ if (-not (Test-Path $TemplatesDir)) { [void](New-Item -ItemType Directory -Force $TemplatesDir) }; Start-Process explorer.exe $TemplatesDir })
    $dataOpen.Add_Click({ if (Test-Path $DataDir) { Start-Process explorer.exe $DataDir } })
    # .env already there (a repair run, or 1.2.1 data left in place): that folder stays, it is
    # moved only from the panel — switching here would mean a new DB password and no templates
    $dataLocked = Test-Path $EnvFile
    if ($dataLocked -or (Get-ChosenDataDir)) { $dataBox.Text = $DataDir } else { $dataBox.Text = Get-DefaultDataDir }
    $dataBox.ReadOnly = $true; $dataPick.Visible = -not $dataLocked
    $useDataDir = {
        if ($dataLocked) {
            if (Get-ChosenDataDir) { $dataHint.Text = '✓ Папка вже використовується. Перенести на інший диск — у панелі, вкладка «Дані».'; $dataHint.ForeColor = $Green }
            else { $dataHint.Text = 'Дані поки в папці версії. Перенести в окрему папку — у панелі, вкладка «Дані».'; $dataHint.ForeColor = $Ink }
            return $true
        }
        # created on the spot and remembered in data.txt: the templates go straight there
        $problem = Test-DataDirProblem $dataBox.Text
        if ($problem) { $dataHint.Text = $problem; $dataHint.ForeColor = $Red; return $false }
        $path = [System.IO.Path]::GetFullPath($dataBox.Text).TrimEnd([char]92)
        if ($path -ne $DataDir -or -not (Get-ChosenDataDir)) { Save-DataDir $path }
        $dataHint.Text = '✓ Окремо від папки версії: при оновленні нічого не переносити. Пароль бази — у .env цієї папки, вводити його не треба.'
        $dataHint.ForeColor = $Green
        return $true
    }
    $dataPick.Add_Click({
        $d = New-Object System.Windows.Forms.FolderBrowserDialog
        $d.Description = 'Папка даних dilovod'; $d.ShowNewFolderButton = $true
        if ($d.ShowDialog() -eq 'OK') { $dataBox.Text = $d.SelectedPath; & $checkSettings }
    })
    $checkSettings = {
        if (-not (& $useDataDir)) { Set-Ready $false; return }
        $settings = Read-Settings  # the chosen folder may already hold .env (a new server, the same data)
        # The port is chosen once (1.2.2): this folder's .env (repair run), else the ports the
        # running dilovod already uses, else 443/80/8080 if free, else 8443/8081/8088.
        $ours = Get-OurPorts
        $chosen = @{}
        $kept = $false
        foreach ($p in @(@('HTTPS_PORT', 443, 8443), @('HTTP_PORT', 80, 8081), @('CERT_PORT', 8080, 8088))) {
            $key = $p[0]
            if ($settings[$key]) { $chosen[$key] = [int]$settings[$key]; $kept = $true }
            elseif ($ours[$key]) { $chosen[$key] = [int]$ours[$key]; $kept = $true }
            elseif ((Test-PortFree $p[1]) -or (Get-PortOwner $p[1]) -eq 'dilovod-relay') { $chosen[$key] = $p[1] }  # 1.6.3: our relay holds it
            else { $chosen[$key] = $p[2] }
        }
        $https = $chosen['HTTPS_PORT']; $http = $chosen['HTTP_PORT']; $certPort = $chosen['CERT_PORT']
        $state.Ports = @($https, $http, $certPort)
        if ($kept) {
            $suffix = ''
            if ($https -ne 443) { $suffix = " (адреса з «:$https»)" }
            $portText.Text = "dilovod уже працює на порту $https$suffix — адреса для колег не зміниться. Сторінка сертифіката — порт $certPort."; $portText.ForeColor = $Green
        } elseif ($https -eq 443) {
            $portText.Text = "Порт 443 вільний: адреса без двокрапки. Сторінка сертифіката — порт $certPort."; $portText.ForeColor = $Green
        } else {
            $owner = Get-PortOwner 443
            $who = 'іншою програмою'
            if ($owner) { $who = "програмою «$owner»" }
            $portText.Text = "Порт 443 зайнятий $who, тому dilovod буде на порту 8443 (адреса з «:8443»). Сторінка сертифіката — порт $certPort."; $portText.ForeColor = $Ink
        }
        $docx = @(Get-ChildItem -Path $TemplatesDir -Filter '*.docx' -ErrorAction SilentlyContinue)
        $toml = @(Get-ChildItem -Path $TemplatesDir -Filter '*.toml' -ErrorAction SilentlyContinue)
        if ($docx.Count -and $toml.Count) {
            $tplText.Text = "✓ У $($TemplatesDir): шаблонів $($docx.Count), налаштувань $($toml.Count). Повна перевірка — при запуску."; $tplText.ForeColor = $Green
            Set-Ready $true
        } else {
            $tplText.Text = "Шаблонів ще немає. «Завантажити шаблони з папки…» — виберіть папку на флешці з .docx разом із їхніми .toml; без них dilovod не запуститься."; $tplText.ForeColor = $Red
            Set-Ready $false
        }
    }
    $tplAgain.Add_Click($checkSettings)
    $tplImport.Add_Click({
        # 1.4.3: the templates straight from a flash drive (Дмитрий 11.11)
        $from = Select-TemplateFolder
        if (-not $from) { return }
        $res = Import-Templates $from
        if ($res.Error) { Show-Error $res.Error 'Шаблони не завантажено' }
        else { Show-Message (Format-ImportResult $res) }
        & $checkSettings
    })

    # --- step 4: start
    $p4 = New-Object System.Windows.Forms.Panel; $p4.Dock = 'Fill'
    $p4.Controls.Add((New-Label 'Запуск' 0 0 600 34 $FontTitle))
    $p4.Controls.Add((New-Label 'Запускаємо три частини dilovod (база, програма, веб-сервер) і чекаємо, поки кожна відповість.' 0 44 600 44 $Font $Muted))
    $startButton = New-Button 'Запустити' 0 100 200 -Primary
    $startStatus = New-Object System.Windows.Forms.TextBox
    $startStatus.Multiline = $true; $startStatus.ReadOnly = $true; $startStatus.ScrollBars = 'Vertical'
    $startStatus.Location = New-Object System.Drawing.Point(0, 150); $startStatus.Size = New-Object System.Drawing.Size(600, 300); $startStatus.Font = $FontMono
    $p4.Controls.AddRange(@($startButton, $startStatus))
    $startButton.Add_Click({
        $startButton.Enabled = $false
        $s = Read-Settings
        if (-not $s['POSTGRES_PASSWORD']) { $s['POSTGRES_PASSWORD'] = New-Password }
        $s['DILOVOD_VERSION'] = $version
        $s['HTTPS_PORT'] = [string]$state.Ports[0]; $s['HTTP_PORT'] = [string]$state.Ports[1]; $s['CERT_PORT'] = [string]$state.Ports[2]
        Set-Addresses $s $address.Text.Trim()
        Write-Settings $s
        $startStatus.Text = "Запускаємо… (до 5 хвилин при першому запуску)"
        $err = Start-Procheck
        if ($err) {
            $startStatus.Text = "Не вдалося запустити.`r`n`r`n" + ($err -replace "`n", "`r`n"); $startButton.Enabled = $true
        } else {
            $ps = Invoke-Compose -Arguments @('ps', '--format', 'table {{.Service}}\t{{.Status}}')
            $startStatus.Text = "✓ dilovod запущено.`r`n`r`n" + ($ps.Text -replace "`n", "`r`n"); Set-Ready $true
        }
    })

    # --- step 5: the first admin
    $p5 = New-Object System.Windows.Forms.Panel; $p5.Dock = 'Fill'
    $p5.Controls.Add((New-Label 'Перший адміністратор' 0 0 600 34 $FontTitle))
    $p5.Controls.Add((New-Label 'Під цим обліковим записом ви увійдете першим і створите інших користувачів на сторінці «Користувачі».' 0 44 600 44 $Font $Muted))
    $p5.Controls.Add((New-Label 'Логін' 0 100 300 22 $FontBold)); $login = New-TextBox 0 124 300; $login.Text = 'admin'
    $p5.Controls.Add((New-Label 'Пароль' 0 164 300 22 $FontBold)); $pw1 = New-TextBox 0 188 300 -Password
    $p5.Controls.Add((New-Label 'Пароль ще раз' 0 228 300 22 $FontBold)); $pw2 = New-TextBox 0 252 300 -Password
    $adminHint = New-Label 'Щонайменше 8 символів. Якщо забудете, у панелі є «Скинути пароль адміністратора».' 0 290 600 44 $Font $Muted
    $adminButton = New-Button 'Створити адміністратора' 0 340 240 -Primary
    $p5.Controls.AddRange(@($login, $pw1, $pw2, $adminHint, $adminButton))
    $setPassword = New-Button '' 250 340 300
    $setPassword.Visible = $false
    $p5.Controls.Add($setPassword)
    $setPassword.Add_Click({
        $setPassword.Enabled = $false
        $who = $login.Text.Trim()
        $r = Invoke-Compose -Arguments @('exec', '-T', 'api', 'python', '-m', 'dilovod', 'reset-password', $who) -InputText $pw1.Text
        $pw1.Text = ''; $pw2.Text = ''
        if ($r.Code -eq 0) {
            $adminHint.Text = "✓ $($r.Text) Входьте з новим паролем."; $adminHint.ForeColor = $Green; $setPassword.Visible = $false
        } else {
            $adminHint.Text = $r.Text; $adminHint.ForeColor = $Red; $setPassword.Enabled = $true
        }
    })
    $adminButton.Add_Click({
        if ($pw1.Text.Length -lt 8) { $adminHint.Text = 'Пароль закороткий: щонайменше 8 символів.'; $adminHint.ForeColor = $Red; return }
        if ($pw1.Text -ne $pw2.Text) { $adminHint.Text = 'Паролі не збігаються.'; $adminHint.ForeColor = $Red; return }
        $adminButton.Enabled = $false
        $r = Invoke-Compose -Arguments @('exec', '-T', 'api', 'python', '-m', 'dilovod', 'create-user', $login.Text.Trim(), '--admin') -InputText $pw1.Text
        if ($r.Code -eq 0) {
            $pw1.Text = ''; $pw2.Text = ''
            $adminHint.Text = "✓ $($r.Text)"; $adminHint.ForeColor = $Green; Set-Ready $true
        } elseif ($r.Text -match 'зайнятий') {
            # a repair run over an existing database: keep the old password, or set the typed one
            $who = $login.Text.Trim()
            $adminHint.Text = "Обліковий запис «$who» уже є. «Далі» — залишити його пароль, або задайте йому пароль, введений вище."
            $adminHint.ForeColor = $Ink; Set-Ready $true
            $setPassword.Text = "Задати цей пароль для «$who»"; $setPassword.Visible = $true; $setPassword.Enabled = $true
        } else {
            $adminHint.Text = $r.Text; $adminHint.ForeColor = $Red; $adminButton.Enabled = $true
        }
    })

    # --- step 6: done
    $p6 = New-Object System.Windows.Forms.Panel; $p6.Dock = 'Fill'
    $p6.Controls.Add((New-Label '✓ dilovod працює' 0 0 600 34 $FontTitle $Green))
    $p6.Controls.Add((New-Label 'Відкрийте його у браузері на будь-якому комп''ютері мережі.' 0 44 600 24 $Font $Muted))
    $p6.Controls.Add((New-Label '1. Сертифікат — один раз на кожному комп''ютері, і на цьому теж' 0 84 600 22 $FontBold))
    $p6.Controls.Add((New-Label 'Без нього браузер покаже «небезпечне з''єднання». Цю адресу розішліть колегам:' 0 108 600 22 $Font $Muted))
    $doneCert = New-CopyField '' 0 136 440 $p6
    $openCert = New-Button 'Відкрити сторінку сертифіката' 0 172 280 -Primary
    $p6.Controls.Add((New-Label '2. Адреса dilovod — після сертифіката перезапустіть браузер повністю' 0 226 600 22 $FontBold))
    $doneUrl = New-CopyField '' 0 254 440 $p6
    $openSite = New-Button 'Відкрити dilovod' 0 290 200
    $shortcut = New-Object System.Windows.Forms.CheckBox
    $shortcut.Text = 'Створити ярлики на робочому столі (dilovod і панель керування)'; $shortcut.Checked = $true
    $shortcut.Location = New-Object System.Drawing.Point(0, 350); $shortcut.Size = New-Object System.Drawing.Size(600, 26)
    $p6.Controls.AddRange(@($openCert, $openSite, $shortcut))
    $openCert.Add_Click({ Start-Process $doneCert.Text })
    $openSite.Add_Click({ Start-Process $doneUrl.Text })

    $pages = @($p1, $p2, $p3, $p4, $p5, $p6)
    $show = {
        $content.Controls.Clear(); $content.Controls.Add($pages[$state.Step])
        for ($i = 0; $i -lt $stepLabels.Count; $i++) {
            $mark = "$($i + 1)"
            if ($i -lt $state.Step -or $state.Step -eq $stepLabels.Count - 1) { $mark = '✓' }
            $stepLabels[$i].Text = "$mark   $($names[$i])"
            if ($i -eq $state.Step) { $stepLabels[$i].ForeColor = [System.Drawing.Color]::White; $stepLabels[$i].Font = $FontBold }
            else { $stepLabels[$i].ForeColor = [System.Drawing.Color]::FromArgb(140, 154, 181); $stepLabels[$i].Font = $Font }
        }
        $back.Enabled = $state.Step -gt 0
        $next.Text = 'Далі'
        $next.Enabled = $state.Done[$state.Step]
        if ($state.Step -eq 0) { & $checkDocker }
        if ($state.Step -eq 1) { & $checkImages }
        if ($state.Step -eq 2) { & $checkSettings }
        if ($state.Step -eq 5) {
            $state.Done[5] = $true
            $s = Read-Settings
            $doneUrl.Text = Get-PublicUrl $s; $doneCert.Text = Get-CertUrl $s
            $next.Text = 'Готово, відкрити панель'; $next.Enabled = $true
        }
    }
    for ($i = 0; $i -lt $stepLabels.Count; $i++) {
        $stepLabels[$i].Tag = $i; $stepLabels[$i].Cursor = [System.Windows.Forms.Cursors]::Hand
        $stepLabels[$i].Add_Click({ param($sender) $target = [int]$sender.Tag
            # forward only over steps that are done
            for ($j = 0; $j -lt $target; $j++) { if (-not $state.Done[$j]) { return } }
            $state.Step = $target; & $show })
    }
    $back.Add_Click({ $state.Step -= 1; & $show })
    $next.Add_Click({
        if ($state.Step -eq 5) {
            if ($shortcut.Checked) { try { New-DesktopShortcuts (Read-Settings) } catch { } }
            $state.Finished = $true; $form.Close(); return
        }
        $state.Step += 1; & $show
    })
    $state.Finished = $false
    foreach ($page in @($p1, $p2, $p3, $p4, $p5, $p6)) { Update-PageLayout $page }  # long hints under Windows scaling
    & $show
    [void]$form.ShowDialog()
    return $state.Finished
}

# === the control panel =====================================================================

function Show-Panel {
    $settings = Read-Settings
    $installed = $settings['DILOVOD_VERSION']
    $form = New-Object System.Windows.Forms.Form
    $form.Text = 'dilovod — панель керування'
    $form.Size = New-Object System.Drawing.Size(860, 650)
    $form.StartPosition = 'CenterScreen'; $form.FormBorderStyle = 'FixedDialog'; $form.MaximizeBox = $false
    $form.BackColor = $Back; $form.Font = $Font
    Set-AppIcon $form

    $y = 20
    $title = New-Label 'dilovod' 24 $y 300 34 $FontTitle; $form.Controls.Add($title)
    # 430 wide: it ends before the buttons at x 470 and does not cover them
    $stateLabel = New-Label '' 24 ($y + 38) 430 24 $FontBold; $form.Controls.Add($stateLabel)
    $openButton = New-Button 'Відкрити dilovod' 470 ($y + 6) 170 -Primary
    $toggleButton = New-Button '' 650 ($y + 6) 170
    $form.Controls.AddRange(@($openButton, $toggleButton))

    # Tabs (1.2.2; Копії since 1.2.5): Стан · Дані · Копії · Оновлення · Допомога. Everything here is about this machine;
    # what is about the program (users, audit, errors) is in the web «Адміністрування» (ADR-0020).
    $tabs = New-Object System.Windows.Forms.TabControl
    $tabs.Location = New-Object System.Drawing.Point(24, 100); $tabs.Size = New-Object System.Drawing.Size(796, 480)
    $tabs.Font = $Font; $tabs.Padding = New-Object System.Drawing.Point(16, 6)
    $form.Controls.Add($tabs)
    function New-Tab([string]$Name) {
        $t = New-Object System.Windows.Forms.TabPage
        $t.Text = $Name; $t.BackColor = [System.Drawing.Color]::White
        $tabs.TabPages.Add($t)
        return $t
    }
    $tState = New-Tab 'Стан'
    $tData = New-Tab 'Дані'
    $tCopies = New-Tab 'Копії'
    $tUpdate = New-Tab 'Оновлення'
    $tHelp = New-Tab 'Допомога'

    # --- Стан: address and certificate
    $tState.Controls.Add((New-Label 'Адреса для колег' 16 16 600 24 $FontBold))
    $url = Get-PublicUrl $settings; $cert = Get-CertUrl $settings
    $tState.Controls.Add((New-Label 'dilovod' 16 52 120 24 $Font $Muted))
    [void](New-CopyField $url 140 48 330 $tState)
    $changeAddress = New-Button 'Змінити' 598 45 90; $tState.Controls.Add($changeAddress)
    $changeAddress.Add_Click({
        if (Show-ChangeAddress $settings) { $script:NextScreen = 'panel'; $form.Close() }
    })
    $tState.Controls.Add((New-Label 'Сертифікат' 16 90 120 24 $Font $Muted))
    [void](New-CopyField $cert 140 86 330 $tState)
    $openCert = New-Button 'Відкрити' 598 83 90; $tState.Controls.Add($openCert)
    $openCert.Add_Click({ Start-Process $cert })
    $noteY = 128
    if ($settings['HTTPS_PORT'] -and $settings['HTTPS_PORT'] -ne '443') {
        $tState.Controls.Add((New-Label "Порт $($settings['HTTPS_PORT']): 443 на цьому сервері зайнятий іншою програмою." 16 $noteY 750 20 $Font $Muted))
        $noteY += 24
    }
    $others = @((([string]$settings['SITE_ADDRESS']) -split ',') | ForEach-Object { $_.Trim() } | Select-Object -Skip 1)
    if ($others.Count) { $alsoText = 'Також відкривається: ' + ($others -join ', ') }
    else { $alsoText = 'Лише за цією адресою. «Змінити» → «Зберегти» додасть ім''я комп''ютера і всі його IP.' }
    $alsoLabel = New-Label $alsoText 16 $noteY 750 20 $Font $Muted
    $alsoLabel.AutoEllipsis = $true
    $tState.Controls.Add($alsoLabel)
    $printLabel = New-Label 'Відбиток: …' 16 ($noteY + 30) 750 34 (New-Object System.Drawing.Font('Consolas', 8)) $Muted; $tState.Controls.Add($printLabel)
    $tState.Controls.Add((New-Label 'Сертифікат — один раз на кожному комп''ютері колег: відкрити сторінку сертифіката, запустити файл, перезапустити браузер. Відбиток допомагає переконатися, що це саме наш сертифікат.' 16 ($noteY + 76) 750 44 $Font $Muted))

    # 1.2.5: free space. Docker Desktop keeps the database and documents on C: (its disk image),
    # copies go to the data folder's disk: both matter, a full disk stops the database.
    $diskY = $noteY + 136
    $tState.Controls.Add((New-Label 'Місце на диску' 16 $diskY 600 24 $FontBold))
    $diskLines = @(Format-DiskLine "Диск $([System.IO.Path]::GetPathRoot($DataDir).TrimEnd([char]92)) (папка даних, копії)" (Get-FreeGb $DataDir))
    if ([System.IO.Path]::GetPathRoot($DataDir) -ine 'C:\') { $diskLines += Format-DiskLine 'Диск C: (Docker: база і документи)' (Get-FreeGb 'C:\') }
    $lineY = $diskY + 28
    foreach ($d in $diskLines) {
        $color = $Muted; if ($d.Low) { $color = $Red }
        $tState.Controls.Add((New-Label $d.Text 16 $lineY 750 22 $Font $color))
        $lineY += 24
    }

    # 1.6.3 (ADR-0035): the relay that keeps the colleagues' addresses; the line is set by $refresh
    $relayY = $lineY + 12
    $tState.Controls.Add((New-Label 'Перехідник адрес' 16 $relayY 600 24 $FontBold))
    $relayLabel = New-Label '' 16 ($relayY + 28) 560 22 $Font $Muted; $tState.Controls.Add($relayLabel)
    $relayRestart = New-Button 'Перезапустити' 598 ($relayY + 24) 140; $tState.Controls.Add($relayRestart)
    $relayRestart.Add_Click({
        $relayRestart.Enabled = $false
        Stop-Relay
        $err = Sync-Relay
        if ($err) { Show-StartError $err 'Перехідник не запущено' }
        & $refresh; $relayRestart.Enabled = $true
    })

    # --- Дані: the data folder and the templates in it
    $tData.Controls.Add((New-Label 'Папка даних' 16 16 600 24 $FontBold))
    [void](New-CopyField $DataDir 16 48 450 $tData)
    $dataOpen = New-Button 'Відкрити' 594 45 100; $tData.Controls.Add($dataOpen)
    $dataOpen.Add_Click({ Start-Process explorer.exe $DataDir })
    if (Get-ChosenDataDir) {
        $dataText = 'Тут .env (пароль бази, адреса, порти), шаблони і журнал установки. Її не замінюють при оновленні; папки старих версій можна видаляти. Базу і документи зберігає Docker.'
        $dataColor = $Muted
    } else {
        $dataText = 'Дані лежать у папці версії: при кожному оновленні їх довелося б переносити вручну. Натисніть «Перенести дані…» — один раз, далі dilovod сам знаходить папку.'
        $dataColor = $Red
    }
    $tData.Controls.Add((New-Label $dataText 16 84 750 44 $Font $dataColor))
    $moveButton = New-Button 'Перенести дані…' 16 132 200; $tData.Controls.Add($moveButton)
    $moveButton.Add_Click({
        $default = ''
        if (-not (Get-ChosenDataDir)) { $default = Get-DefaultDataDir }
        $text = "Скопіюємо .env, шаблони і журнал з $DataDir у нову папку, перевіримо кожен файл і перемкнемо dilovod. Стара папка залишиться як є — видаліть її самі, коли переконаєтеся, що все працює. База і документи (у Docker) не змінюються."
        $to = Show-ChooseDataDir 'Перенести дані' $text $default 'Перенести і перезапустити'
        if (-not $to) { return }
        if ($to -ieq $DataDir -or $to.StartsWith($DataDir + '\', [System.StringComparison]::OrdinalIgnoreCase)) { Show-Message 'Виберіть папку поза поточною папкою даних.' 'Warning'; return }
        $from = $DataDir
        $err = Move-DataTo $from $to
        if ($err) { Show-Error $err 'Дані не перенесено'; return }
        Show-Message "Готово: dilovod працює з папки $to.`n`nСтару папку $from можна видалити, коли переконаєтеся, що все працює."
        $script:NextScreen = 'panel'; $form.Close()
    })

    $tData.Controls.Add((New-Label 'Шаблони документів' 16 196 600 24 $FontBold))
    $tplStatus = New-Label '«Завантажити з папки…» — вибрати папку з новими .docx і .toml: dilovod скопіює їх і перевірить; не пройшли — повертаються попередні. Або покладіть файли в папку templates самі і натисніть «Оновити шаблони».' 16 226 750 44 $Font $Muted
    $tplImport = New-Button 'Завантажити з папки…' 16 276 220 -Primary
    $tplOpen = New-Button 'Відкрити папку шаблонів' 246 276 220
    $tplUpdate = New-Button 'Оновити шаблони' 476 276 180
    $tData.Controls.AddRange(@($tplStatus, $tplImport, $tplOpen, $tplUpdate))
    $script:TemplateUndo = @()  # 1.4.3: what to put back when imported templates fail the check
    $tplOpen.Add_Click({ if (-not (Test-Path $TemplatesDir)) { [void](New-Item -ItemType Directory -Force $TemplatesDir) }; Start-Process explorer.exe $TemplatesDir })
    $tplUpdate.Add_Click({
        $tplUpdate.Enabled = $false; $tplStatus.ForeColor = $Ink; $tplStatus.Text = 'Перевіряємо шаблони…'
        $pr = New-Progress 'Оновлення шаблонів' @('Перевіряємо шаблони', 'Перезапускаємо програму')
        Step-Progress $pr 0 'dilovod читає кожен .docx і .toml з папки templates.'
        $check = Test-Templates
        if ($check.Ok) { Step-Progress $pr 1 'Програма перечитує шаблони, до хвилини.' }
        if (-not $check.Ok) {
            Close-Progress $pr $false
            $tplStatus.ForeColor = $Red
            $back = ''
            if ($script:TemplateUndo.Count) {
                Undo-TemplateImport $script:TemplateUndo  # the imported set goes, the previous one is back
                Write-SetupLog 'Завантажені шаблони не пройшли перевірку: повернуто попередні'
                $back = "`n`nЗавантажені файли прибрано, у папці templates знову попередні шаблони."
            }
            $tplStatus.Text = 'Нові шаблони не прийнято, dilovod працює на попередніх. Подробиці — у вікні.'
            Show-Message ("Шаблони не пройшли перевірку:`n`n" + $check.Text + $back) 'Warning'
        } else {
            $tplStatus.Text = 'Шаблони в порядку. Перезапускаємо програму…'
            $r = Invoke-Compose -Arguments @('up', '-d', '--wait', '--force-recreate', 'api') -TimeoutSec 300
            Close-Progress $pr ($r.Code -eq 0)
            if ($r.Code -eq 0) {
                $count = ([regex]::Matches($check.Text, '(?m)^OK ')).Count
                $tplStatus.ForeColor = $Green; $tplStatus.Text = "✓ Шаблонів у роботі: $count. Оновлено $(Get-Date -Format 'dd.MM, HH:mm')."
            } else {
                $tplStatus.ForeColor = $Red; $tplStatus.Text = 'Програма не перезапустилась: ' + $r.Text
            }
        }
        $script:TemplateUndo = @()
        $tplUpdate.Enabled = $true
    })
    $tplImport.Add_Click({
        $from = Select-TemplateFolder
        if (-not $from) { return }
        $res = Import-Templates $from
        if ($res.Error) { Show-Error $res.Error 'Шаблони не завантажено'; return }
        if ($res.Skipped.Count) { Show-Message (Format-ImportResult $res) 'Warning' }
        $script:TemplateUndo = @($res.Undo)
        $tplUpdate.PerformClick()  # check them now, and put the previous ones back if they fail
    })

    # --- Копії (1.2.5; auto\ + manual\ and «Відновити з копії» since 1.4)
    $tCopies.Controls.Add((New-Label 'Резервні копії' 16 16 600 24 $FontBold))
    $tCopies.Controls.Add((New-Label "Копія — це база, завантажені документи, сертифікат, шаблони і .env. Ручні копії — у $ManualBackupsDir. Щоденні копії і копії бази перед оновленнями dilovod робить сам у $AutoBackupsDir." 16 46 750 44 $Font $Muted))
    $copyNow = New-Button 'Зробити копію зараз' 16 96 220 -Primary
    $copyOpen = New-Button 'Відкрити папку копій' 246 96 220
    $tCopies.Controls.AddRange(@($copyNow, $copyOpen))
    $copyStatus = New-Label '' 16 140 750 44
    $tCopies.Controls.Add($copyStatus)
    # 1.4.1: the daily copy, on by default; the switch is DAILY_COPY in .env, the task follows it
    $dailyBox = New-Object System.Windows.Forms.CheckBox
    $dailyBox.Text = "Щоденна копія: з понеділка по п'ятницю о $DailyAt"; $dailyBox.Font = $Font; $dailyBox.AutoSize = $true
    $dailyBox.Location = New-Object System.Drawing.Point(16, 188)
    $dailyBox.Checked = ((Read-Settings)['DAILY_COPY'] -ne 'off')
    $tCopies.Controls.Add($dailyBox)
    $tCopies.Controls.Add((New-Label "Зберігаються $KeepCopies останніх ручних, $KeepDaily щоденних і $KeepUpdateDumps копій перед оновленнями, старіші видаляються самі. Щоб пережити поломку сервера, переносьте копію на інший диск або флешку: у ній є .env з паролем бази." 16 218 750 44 $Font $Muted))

    $tCopies.Controls.Add((New-Label 'Відновити з копії' 16 272 600 24 $FontBold))
    $restoreList = New-Object System.Windows.Forms.ComboBox
    $restoreList.DropDownStyle = 'DropDownList'; $restoreList.Font = $Font
    $restoreList.Location = New-Object System.Drawing.Point(16, 304); $restoreList.Size = New-Object System.Drawing.Size(520, 30)
    $restoreButton = New-Button 'Відновити з копії' 548 302 220
    $tCopies.Controls.AddRange(@($restoreList, $restoreButton))
    $tCopies.Controls.Add((New-Label 'Усе, що внесли після вибраного моменту, пропаде. Спершу dilovod зробить копію поточного стану — відновлення можна скасувати, відновившись із неї. Ручна і щоденна копії повертають базу і документи, копія перед оновленням — лише базу. Версія програми, сертифікат, .env і шаблони не змінюються.' 16 344 750 66 $Font $Muted))
    $script:RestorePoints = @()
    $showCopies = {
        $last = @(Get-Backups 'copy') | Select-Object -First 1
        $lines = @()
        if ($last) { $lines += "Остання ручна копія: $($last.LastWriteTime.ToString('dd.MM.yyyy, HH:mm')), $(Get-FolderSizeMb $last.FullName) МБ. Копій перед оновленнями: $(@(Get-Backups 'update').Count)." }
        else { $lines += "Ручних копій ще немає. Копій перед оновленнями: $(@(Get-Backups 'update').Count)." }
        $copyStatus.ForeColor = $Ink
        $daily = @(Get-Backups 'daily') | Select-Object -First 1
        $dailyErr = $null
        try { if (Test-Path -LiteralPath (Get-DailyErrorFile)) { $dailyErr = ([System.IO.File]::ReadAllText((Get-DailyErrorFile)) -split "`r?`n")[0] } } catch { }
        if ($dailyErr) { $lines += "Щоденну копію $dailyErr не зроблено — причина в журналі встановлення (вкладка «Допомога»)."; $copyStatus.ForeColor = $Red }
        elseif ($daily) { $lines += "Остання щоденна копія: $($daily.LastWriteTime.ToString('dd.MM.yyyy, HH:mm')), $(Get-FolderSizeMb $daily.FullName) МБ." }
        else { $lines += 'Щоденних копій ще немає.' }
        $copyStatus.Text = $lines -join "`n"
        $script:RestorePoints = @(Get-RestorePoints (Get-Backups 'copy') (Get-Backups 'update') (Get-Backups 'daily'))
        $restoreList.Items.Clear()
        foreach ($p in $script:RestorePoints) { [void]$restoreList.Items.Add($p.Label) }
        if ($restoreList.Items.Count) { $restoreList.SelectedIndex = 0; $restoreButton.Enabled = $true }
        else { [void]$restoreList.Items.Add('Копій ще немає'); $restoreList.SelectedIndex = 0; $restoreButton.Enabled = $false }
    }
    & $showCopies
    $dailyBox.Add_CheckedChanged({
        $s = Read-Settings
        $s['DAILY_COPY'] = $(if ($dailyBox.Checked) { 'on' } else { 'off' })
        Write-Settings $s
        $err = Sync-DailyTask
        if ($err) { Show-Error "Не вдалося налаштувати щоденну копію в Планувальнику завдань Windows:`n`n$err" 'Щоденна копія' }
    })
    $copyOpen.Add_Click({ if (-not (Test-Path -LiteralPath $BackupsDir)) { [void](New-Item -ItemType Directory -Force $BackupsDir) }; Start-Process explorer.exe $BackupsDir })
    $copyNow.Add_Click({
        $copyNow.Enabled = $false
        $pr = New-Progress 'Резервна копія' @('Зберігаємо базу, документи, сертифікат, шаблони і .env')
        Step-Progress $pr 0 'dilovod працює далі, хвилину-дві.'
        $res = Save-Copy $pr.Detail
        Close-Progress $pr (-not $res.Error)
        if ($res.Error) { Show-Error $res.Error 'Копію не зроблено' }
        else { Write-SetupLog "Зроблено копію: $($res.Path)"; & $showCopies; Show-Message "Копію збережено:`n$($res.Path)" }
        $copyNow.Enabled = $true
    })
    $restoreButton.Add_Click({
        if ($restoreList.SelectedIndex -lt 0 -or $restoreList.SelectedIndex -ge $script:RestorePoints.Count) { return }
        $point = $script:RestorePoints[$restoreList.SelectedIndex]
        $what = 'базу і документи'; if ($point.Kind -eq 'dump') { $what = 'лише базу (документи залишаться поточні)' }
        $text = "Відновити dilovod з копії:`n$($point.Label)?`n`nПовернемо $what. Усе, що внесли після цього моменту (закупівлі, версії, замітки, позначки «не помилка», користувачі), пропаде.`n`nСпершу dilovod зробить копію поточного стану. Версія програми, сертифікат, .env і шаблони не змінюються. dilovod буде недоступний кілька хвилин."
        if ([System.Windows.Forms.MessageBox]::Show($text, 'dilovod', 'YesNo', 'Warning') -ne 'Yes') { return }
        $restoreButton.Enabled = $false
        $pr = New-Progress 'Відновлення з копії' @('Копія поточного стану', 'Повертаємо базу', 'Повертаємо документи', 'Запускаємо dilovod')
        $err = Restore-FromBackup $point $pr
        Close-Progress $pr (-not $err)
        if ($err) { Write-SetupLog "Відновлення не вдалося: $err"; Show-Error $err 'Відновлення не вдалося' }
        else { Show-Message "dilovod відновлено з копії:`n$($point.Label)" }
        & $showCopies; & $refresh
        $restoreButton.Enabled = $true
    })

    # --- Оновлення: program version
    $tUpdate.Controls.Add((New-Label 'Версія програми' 16 16 600 24 $FontBold))
    $package = Get-PackageVersion
    $versionText = "Встановлено: dilovod $installed."
    if (Test-NewerVersion $package $installed) { $versionText += " У цій папці версії — нова $package." }
    elseif ($package -and $package -ne $installed) { $versionText += " У папці програми — старіша ${package}: розпакуйте нову версію і запустіть її start.cmd." }
    else { $versionText += ' Нової версії в цій папці немає.' }
    $verLabel = New-Label $versionText 16 48 750 44
    $updateButton = New-Button 'Оновити до нової версії' 16 96 220 -Primary
    $updateButton.Enabled = [bool](Test-NewerVersion $package $installed)
    $tUpdate.Controls.AddRange(@($verLabel, $updateButton))
    # 1.2.5: back to the previous version with the database as it was right before the update
    $previous = $settings['PREVIOUS_VERSION']
    $rollbackDump = $null
    if ($previous) { $rollbackDump = @(Get-Backups 'update' | Where-Object { $_.Name -like "before-$previous-to-${installed}_*" }) | Select-Object -First 1 }
    $rollbackButton = New-Button 'Відкотити оновлення' 246 96 220
    $rollbackButton.Enabled = [bool]$rollbackDump
    $tUpdate.Controls.Add($rollbackButton)
    $rollbackButton.Add_Click({
        $when = $rollbackDump.LastWriteTime.ToString('dd.MM.yyyy, HH:mm')
        $text = "Повернути dilovod $previous і базу, якою вона була перед оновленням ($when)?`n`nУсе, що внесли після $when (закупівлі, версії, позначки «не помилка», користувачі), пропаде. Завантажені файли залишаться на диску, але dilovod їх не покаже.`n`nПеред відкатом dilovod зробить копію поточного стану."
        if ([System.Windows.Forms.MessageBox]::Show($text, 'dilovod', 'YesNo', 'Warning') -ne 'Yes') { return }
        $rollbackButton.Enabled = $false
        $pr = New-Progress "Відкат до $previous" @('Копія поточного стану', 'Повертаємо базу', 'Повертаємо версію і запускаємо')
        Step-Progress $pr 0
        $res = Save-Copy $pr.Detail
        $err = $res.Error
        if (-not $err) { Step-Progress $pr 1 'dilovod зупинено на час відкату.'; $err = Restore-DbDump $rollbackDump.FullName }
        if (-not $err) {
            Step-Progress $pr 2 'До 2 хвилин.'
            $s = Read-Settings
            $s['DILOVOD_VERSION'] = $previous; $s.Remove('PREVIOUS_VERSION'); Write-Settings $s
            $err = Start-Procheck
        }
        Close-Progress $pr (-not $err)
        if ($err) { Show-Error $err 'Відкат не вдався'; $rollbackButton.Enabled = $true }
        else {
            Write-SetupLog "Відкат $installed → $previous з копії $($rollbackDump.Name)"
            Show-Message "dilovod повернуто до версії $previous, база — на $when."
            $script:NextScreen = 'panel'; $form.Close()
        }
    })
    $tUpdate.Controls.Add((New-Label "Як оновлювати: розпакуйте нову версію будь-де і запустіть у ній start.cmd — dilovod сам перенесе її в $(Get-AppDir) і відкриє панель; натисніть «Оновити до нової версії». Розпакована папка потім видаляється сама. Перед оновленням dilovod збереже копію бази: «Відкотити оновлення» поверне попередню версію з цією базою." 16 140 750 44 $Font $Muted))
    $tUpdate.Controls.Add((New-Label 'Образи в Docker' 16 206 600 24 $FontBold))
    $reloadButton = New-Button 'Перезавантажити образи' 16 238 230
    $cleanButton = New-Button 'Прибрати старі версії' 256 238 230
    $tUpdate.Controls.AddRange(@($reloadButton, $cleanButton))
    $tUpdate.Controls.Add((New-Label 'Перезавантаження — якщо Docker пошкодив образи: видалить і завантажить знову з папки images (дані не зачіпає). Прибирання залишає поточну і попередню версії — для відкату.' 16 282 750 44 $Font $Muted))
    $cleanButton.Add_Click({
        $s = Read-Settings
        $keep = @($s['DILOVOD_VERSION'], $s['PREVIOUS_VERSION']) | Where-Object { $_ }
        $list = Invoke-Docker -Arguments @('image', 'ls', '--format', '{{.Repository}}:{{.Tag}}')
        $old = @($list.Text -split "`r?`n" | Where-Object { $_ -match '^dilovod-(api|web):(.+)$' -and $keep -notcontains $Matches[2] })
        if (-not $old.Count) { Show-Message "Старих версій немає. Залишено: $($keep -join ', ')."; return }
        $text = "Видалити з Docker старі образи?`n`n" + ($old -join "`n") + "`n`nЗалишаються: $($keep -join ', ') (поточна і попередня — для відкату). База і документи не зміняться."
        if ([System.Windows.Forms.MessageBox]::Show($text, 'dilovod', 'YesNo', 'Question') -ne 'Yes') { return }
        $pr = New-Progress 'Прибирання старих версій' @('Видаляємо старі образи', 'Прибираємо невикористані шари')
        Step-Progress $pr 0 ($old -join ', ')
        $r = Invoke-Docker -Arguments (@('rmi') + $old)
        Step-Progress $pr 1
        [void](Invoke-Docker -Arguments @('image', 'prune', '-f'))
        Close-Progress $pr ($r.Code -eq 0)
        if ($r.Code -ne 0) { Show-Error $r.Text 'Не всі образи видалено' } else { Write-SetupLog ("Видалено образи: " + ($old -join ', ')) }
    })

    # --- Допомога: when something went wrong
    $tHelp.Controls.Add((New-Label 'Журнал для розробника' 16 16 600 24 $FontBold))
    $saveLogs = New-Button 'Зберегти журнал для розробника' 16 48 280 -Primary
    $openSetupLog = New-Button 'Відкрити журнал установки' 306 48 250
    $tHelp.Controls.AddRange(@($saveLogs, $openSetupLog))
    $tHelp.Controls.Add((New-Label 'Zip на робочому столі: журнали контейнерів і програми, версії. Без документів і паролів. Помилки самої програми — у вебі: «Помилки програми».' 16 90 750 44 $Font $Muted))
    $openSetupLog.Add_Click({ if (Test-Path $SetupLog) { Start-Process notepad.exe $SetupLog } else { Show-Message 'Журнал установки порожній: помилок не було.' } })
    $tHelp.Controls.Add((New-Label 'Доступ і ремонт' 16 156 600 24 $FontBold))
    $resetButton = New-Button 'Скинути пароль адміністратора' 16 188 280
    $wizardButton = New-Button 'Майстер встановлення' 306 188 250
    $tHelp.Controls.AddRange(@($resetButton, $wizardButton))
    $tHelp.Controls.Add((New-Label 'Скидання пароля також розблоковує обліковий запис і пишеться в журнал аудиту. Майстер — щоб змінити порти або відремонтувати встановлення: налаштування, база і документи збережуться.' 16 230 750 44 $Font $Muted))
    # 1.4 (Дмитрий 06.11): Docker Desktop stuck, or it does not see the templates folder
    $tHelp.Controls.Add((New-Label 'Docker' 16 290 600 24 $FontBold))
    $dockerRestart = New-Button 'Перезапустити Docker' 16 322 280
    $tHelp.Controls.Add($dockerRestart)
    $tHelp.Controls.Add((New-Label 'Коли Docker завис або «не бачить» папку шаблонів (наприклад, диск відкрився після запуску Docker): панель закриє Docker Desktop, виконає wsl --shutdown, запустить Docker і dilovod знову. Дані не зачіпаються.' 16 364 750 44 $Font $Muted))
    $dockerRestart.Add_Click({ $dockerRestart.Enabled = $false; [void](Invoke-DockerRestart); & $refresh; $dockerRestart.Enabled = $true })
    $wizardButton.Add_Click({
        $answer = [System.Windows.Forms.MessageBox]::Show('Відкрити майстер встановлення? Налаштування, база і документи збережуться; можна змінити адресу і порти або відремонтувати встановлення.', 'dilovod', 'YesNo', 'Question')
        if ($answer -eq 'Yes') { $script:NextScreen = 'wizard'; $form.Close() }
    })

    $refresh = {
        $ps = Invoke-Compose -Arguments @('ps', '--status', 'running', '--format', '{{.Service}}')
        $running = @($ps.Text -split "`r?`n" | Where-Object { $_ -in @('db', 'api', 'web') })
        $relayOk = Test-RelayRunning
        if ($relayOk) { $relayLabel.Text = '● Працює: dilovod бачить IP-адреси комп''ютерів колег.'; $relayLabel.ForeColor = $Green }
        else { $relayLabel.Text = '● Зупинено: колеги не відкриють dilovod зі своїх комп''ютерів.'; $relayLabel.ForeColor = $Red }
        if ($running.Count -eq 3 -and -not $relayOk) {
            $stateLabel.Text = '● Працює лише на цьому сервері'; $stateLabel.ForeColor = $Red; $toggleButton.Text = 'Запустити'
        } elseif ($running.Count -eq 3) {
            $stateLabel.Text = '● Працює'; $stateLabel.ForeColor = $Green; $toggleButton.Text = 'Зупинити'
        } elseif ($running.Count -eq 0) {
            $stateLabel.Text = '● Зупинено'; $stateLabel.ForeColor = $Red; $toggleButton.Text = 'Запустити'
        } else {
            $stateLabel.Text = "● Працює частково: $($running -join ', ')"; $stateLabel.ForeColor = $Red; $toggleButton.Text = 'Запустити'
        }
    }
    $openButton.Add_Click({ Start-Process $url })
    $toggleButton.Add_Click({
        $toggleButton.Enabled = $false
        if ($toggleButton.Text -eq 'Зупинити') {
            $pr = New-Progress 'Зупинка dilovod' @('Зупиняємо базу, програму і веб-сервер')
            Step-Progress $pr 0 'Дані не зачіпаються.'
            $r = Invoke-Compose -Arguments @('stop')
            Close-Progress $pr ($r.Code -eq 0)
        } else {
            $pr = New-Progress 'Запуск dilovod' @('Запускаємо і чекаємо, поки все відповість')
            Step-Progress $pr 0 'До 2 хвилин.'
            $err = Start-Procheck
            Close-Progress $pr (-not $err)
            if ($err) { Show-StartError $err 'Не вдалося запустити' }
        }
        & $refresh; $toggleButton.Enabled = $true
    })
    $updateButton.Add_Click({
        $updateButton.Enabled = $false
        # 1.4: the new version stops without templates, after it has already changed the database.
        # Look with Docker's eyes first; nothing is changed when it sees none (BitLocker, 06.11).
        $seen = Test-TemplatesInDocker $installed
        if (-not $seen.Ok) {
            Write-SetupLog "Оновлення до $package не почато: Docker не бачить шаблонів"
            Show-StartError ("Оновлення не почато, нічого не змінено (dilovod працює на $installed).`n`n" + $seen.Text) 'Оновлення не почато'
            $updateButton.Enabled = $true; & $refresh; return
        }
        $pr = New-Progress "Оновлення до $package" @('Зберігаємо копію бази', 'Завантажуємо нові образи з папки images', 'Записуємо нову версію в .env', 'Запускаємо dilovod')
        Step-Progress $pr 0 'Для «Відкотити оновлення». Без копії оновлення не почнеться.'
        # 1.2.5: the new version migrates the database, so without this dump there is no way back
        if (-not (Test-Path -LiteralPath $AutoBackupsDir)) { [void](New-Item -ItemType Directory -Force $AutoBackupsDir) }
        $dump = Join-Path $AutoBackupsDir (New-BackupName 'update' (Get-Date) $installed $package)
        $err = Save-DbDump $dump
        if ($err) {
            Remove-Item -LiteralPath $dump -Force -ErrorAction SilentlyContinue
            $err = "Копію бази не збережено, оновлення не почато (dilovod працює на $installed):`n`n$err"
        } else {
            Write-SetupLog "Копія бази перед оновленням $installed -> ${package}: $dump"
            Remove-OldBackups 'update' $KeepUpdateDumps
            Step-Progress $pr 1
            $err = Import-Images $pr.Detail
        }
        if (-not $err) {
            Step-Progress $pr 2
            $s = Read-Settings
            if ($s['DILOVOD_VERSION'] -and $s['DILOVOD_VERSION'] -ne $package) { $s['PREVIOUS_VERSION'] = $s['DILOVOD_VERSION'] }
            $s['DILOVOD_VERSION'] = $package; Write-Settings $s
            Step-Progress $pr 3 'Нова версія оновлює базу при першому запуску, до 2 хвилин.'
            $err = Start-Procheck
        }
        Close-Progress $pr (-not $err)
        if ($err) { Show-StartError $err 'Оновлення не вдалося'; $updateButton.Enabled = $true }
        else {
            Write-SetupLog "Оновлено: $installed -> $package"
            Show-Message "dilovod оновлено до версії $package."
            $script:NextScreen = 'panel'; $form.Close()  # reopen: version, «Відкотити оновлення» and copies change
        }
        & $refresh
    })
    $saveLogs.Add_Click({ Save-DeveloperLogs; })
    $resetButton.Add_Click({ Show-ResetPassword })
    $reloadButton.Add_Click({
        $answer = [System.Windows.Forms.MessageBox]::Show('Зупинити dilovod, видалити образи з Docker і завантажити їх знову з папки images? База, документи і шаблони не зміняться.', 'dilovod', 'YesNo', 'Question')
        if ($answer -ne 'Yes') { return }
        $reloadButton.Enabled = $false
        $pr = New-Progress 'Перезавантаження образів' @('Зупиняємо dilovod', 'Видаляємо образи з Docker', 'Завантажуємо образи з папки images', 'Запускаємо dilovod')
        Step-Progress $pr 0 'База, документи і шаблони не зачіпаються.'
        [void](Invoke-Compose -Arguments @('down'))
        Step-Progress $pr 1
        $v = (Read-Settings)['DILOVOD_VERSION']
        [void](Invoke-Docker -Arguments @('rmi', '-f', "dilovod-api:$v", "dilovod-web:$v"))
        Step-Progress $pr 2
        $err = Import-Images $pr.Detail
        if (-not $err) { Step-Progress $pr 3 'До 2 хвилин.'; $err = Start-Procheck }
        Close-Progress $pr (-not $err)
        if ($err) { Show-Message ("Не вдалося:`n`n" + $err) 'Warning' } else { Show-Message 'Образи завантажено заново, dilovod працює.' }
        $reloadButton.Enabled = $true; & $refresh
    })

    $form.Add_Shown({
        # shortcuts made by an older version have no icon or an old address: renew them
        try {
            New-Shortcuts $Root $settings  # always in the folder
            if (Test-Path (Join-Path ([Environment]::GetFolderPath('Desktop')) 'dilovod.url')) {
                New-Shortcuts ([Environment]::GetFolderPath('Desktop')) $settings
            }
        } catch { Write-SetupLog "Ярлики: $_" }
        & $refresh
        if (-not (Find-Docker) -or (Get-DockerState) -ne 'running') {
            $stateLabel.Text = '● Docker Desktop не запущено — відкрийте його і натисніть «Запустити»'; $stateLabel.ForeColor = $Red
        }
        $printLabel.Text = "Відбиток сертифіката (SHA-256):`r`n" + (Get-Fingerprint)
        foreach ($page in $tabs.TabPages) { Update-PageLayout $page }  # after the texts above are in
    })
    [void]$form.ShowDialog()
}

function Save-DeveloperLogs {
    <# A zip on the desktop: container logs, dilovod.log files, versions. No .env, no documents. #>
    $stamp = Get-Date -Format 'yyyy-MM-dd_HHmm'
    $work = Join-Path $env:TEMP "dilovod-logs-$stamp"
    [void](New-Item -ItemType Directory -Force $work)
    $utf8 = New-Object System.Text.UTF8Encoding($false)
    $logs = Invoke-Compose -Arguments @('logs', '--no-color', '--timestamps', '--tail', '5000')
    [System.IO.File]::WriteAllText((Join-Path $work 'containers.txt'), $logs.Text, $utf8)
    $ps = Invoke-Compose -Arguments @('ps', '-a')
    $ver = Invoke-Docker -Arguments @('version')
    $info = "dilovod $((Read-Settings)['DILOVOD_VERSION'])`r`nimages\version.txt: $(Get-PackageVersion)`r`nпапка програми: $Root`r`nпапка даних: $DataDir (data.txt: $(Get-ChosenDataDir))`r`n`r`n$($ps.Text)`r`n`r`n$($ver.Text)"
    [System.IO.File]::WriteAllText((Join-Path $work 'status.txt'), $info, $utf8)
    [void](Invoke-Compose -Arguments @('cp', 'api:/data/logs', (Join-Path $work 'api-logs')))
    if (Test-Path $SetupLog) { Copy-Item $SetupLog (Join-Path $work 'setup.log') }
    $zip = Join-Path ([Environment]::GetFolderPath('Desktop')) "dilovod-zhurnal-$stamp.zip"
    Compress-Archive -Path (Join-Path $work '*') -DestinationPath $zip -Force
    Remove-Item -Recurse -Force $work
    Show-Message "Журнал збережено на робочому столі:`n$zip`n`nУ ньому немає документів і паролів. Передайте файл розробнику."
}

function Show-ChangeAddress($Settings) {
    <# New address for colleagues; Caddy makes a certificate for it from the same root, so
       nobody installs anything again. Returns $true when changed and web restarted. #>
    $f = New-Object System.Windows.Forms.Form
    $f.Text = 'Змінити адресу dilovod'; $f.Size = New-Object System.Drawing.Size(560, 330)
    $f.StartPosition = 'CenterParent'; $f.FormBorderStyle = 'FixedDialog'; $f.MaximizeBox = $false; $f.MinimizeBox = $false
    $f.BackColor = [System.Drawing.Color]::White; $f.Font = $Font
    Set-AppIcon $f
    $f.Controls.Add((New-Label 'Адреса, за якою колеги відкриватимуть dilovod' 20 16 500 22 $FontBold))
    $box = New-Object System.Windows.Forms.ComboBox
    $box.Location = New-Object System.Drawing.Point(20, 44); $box.Size = New-Object System.Drawing.Size(320, 28); $box.Font = $Font
    foreach ($a in Get-Addresses) { [void]$box.Items.Add($a) }
    $box.Text = Get-PrimaryAddress $Settings
    $f.Controls.Add($box)
    $f.Controls.Add((New-Label 'Ця адреса — головна: у посиланнях і ярликах. dilovod також відкривається за іменем комп''ютера і за кожною його IP-адресою. На комп''ютерах колег нічого перевстановлювати не треба: сертифікати видає той самий кореневий.' 20 82 510 84 $Font $Muted))
    $hint = New-Label '' 20 170 510 40 $Font $Red
    $ok = New-Button 'Зберегти і перезапустити' 290 226 240 -Primary
    $cancel = New-Button 'Скасувати' 160 226 120
    $f.Controls.AddRange(@($hint, $ok, $cancel))
    $result = @{ Changed = $false }
    $cancel.Add_Click({ $f.Close() })
    $ok.Add_Click({
        $new = $box.Text.Trim()
        if (-not $new -or $new -match '[\s/:]') { $hint.Text = 'Вкажіть IP-адресу або ім''я комп''ютера без https:// і без порту.'; return }
        $ok.Enabled = $false
        $s = Read-Settings
        $old = $s['SITE_ADDRESS']
        Set-Addresses $s $new
        if ($s['SITE_ADDRESS'] -eq $old -and $Settings['HTTPS_SUFFIX'] -eq $s['HTTPS_SUFFIX']) { $f.Close(); return }  # nothing new
        Write-Settings $s
        $new = $s['SITE_ADDRESS']
        Write-SetupLog "Адресу змінено: $old -> $new"
        $f.Hide()
        $pr = New-Progress 'Нова адреса' @('Перезапускаємо веб-сервер з новою адресою')
        Step-Progress $pr 0 "$old → $new"
        $r = Invoke-Compose -Arguments @('up', '-d', '--wait', '--force-recreate', 'web') -TimeoutSec 300
        Close-Progress $pr ($r.Code -eq 0)
        if ($r.Code -ne 0) { Show-Error $r.Text 'Веб-сервер не перезапустився' }
        $result.Changed = $true
        $f.Close()
    })
    [void]$f.ShowDialog()
    return $result.Changed
}

function Show-ResetPassword {
    $f = New-Object System.Windows.Forms.Form
    $f.Text = 'Скинути пароль адміністратора'; $f.Size = New-Object System.Drawing.Size(440, 330)
    $f.StartPosition = 'CenterParent'; $f.FormBorderStyle = 'FixedDialog'; $f.MaximizeBox = $false; $f.MinimizeBox = $false
    $f.BackColor = [System.Drawing.Color]::White; $f.Font = $Font
    Set-AppIcon $f
    $f.Controls.Add((New-Label 'Логін' 20 16 380 22 $FontBold)); $login = New-TextBox 20 40 380; $login.Text = 'admin'
    $f.Controls.Add((New-Label 'Новий пароль' 20 80 380 22 $FontBold)); $p1 = New-TextBox 20 104 380 -Password
    $f.Controls.Add((New-Label 'Ще раз' 20 144 380 22 $FontBold)); $p2 = New-TextBox 20 168 380 -Password
    $hint = New-Label 'Щонайменше 8 символів. Обліковий запис також буде розблоковано.' 20 204 380 40 $Font $Muted
    $ok = New-Button 'Задати пароль' 220 246 180 -Primary
    $f.Controls.AddRange(@($login, $p1, $p2, $hint, $ok))
    $ok.Add_Click({
        if ($p1.Text.Length -lt 8) { $hint.Text = 'Пароль закороткий: щонайменше 8 символів.'; $hint.ForeColor = $Red; return }
        if ($p1.Text -ne $p2.Text) { $hint.Text = 'Паролі не збігаються.'; $hint.ForeColor = $Red; return }
        $ok.Enabled = $false
        $r = Invoke-Compose -Arguments @('exec', '-T', 'api', 'python', '-m', 'dilovod', 'reset-password', $login.Text.Trim()) -InputText $p1.Text
        $p1.Text = ''; $p2.Text = ''
        if ($r.Code -eq 0) { Show-Message $r.Text; $f.Close() }
        else { $hint.Text = $r.Text; $hint.ForeColor = $Red; $ok.Enabled = $true }
    })
    [void]$f.ShowDialog()
}

# === start ===================================================================================

function Update-OldSettings {
    <# .env written by an older version: add what this version needs (DEFAULT_SNI) #>
    $s = Read-Settings
    if (-not $s['SITE_ADDRESS'] -or $s['DEFAULT_SNI']) { return }
    $s['DEFAULT_SNI'] = Get-DefaultSni $s
    if (-not $s['HTTPS_SUFFIX'] -and $s['HTTPS_PORT'] -and $s['HTTPS_PORT'] -ne '443') { $s['HTTPS_SUFFIX'] = ':' + $s['HTTPS_PORT'] }
    Write-Settings $s
    Write-SetupLog "Налаштування доповнено: DEFAULT_SNI=$($s['DEFAULT_SNI'])"
    if ((Get-DockerState) -eq 'running') {
        $pr = New-Progress 'Оновлення налаштувань' @('Перезапускаємо веб-сервер')
        Step-Progress $pr 0 'Вхід за IP-адресою: сертифікат для браузерів, що відкривають dilovod за IP.'
        $r = Invoke-Compose -Arguments @('up', '-d', '--wait', 'web') -TimeoutSec 300
        Close-Progress $pr ($r.Code -eq 0)
    }
}

function Show-PanelLoop {
    <# The panel closes itself to reopen with new settings or to hand over to the wizard #>
    Update-OldSettings
    Move-OldBackups  # 1.4: backups\ -> backups\auto, backups\manual
    Remove-OldFolders @($CleanupFrom, $script:OldRunFolder)  # 1.4.2: one program folder
    [void](Sync-DailyTask)  # 1.4.1: on by default; follows the new version folder after an update (logged)
    [void](Sync-StatusTask)  # 1.7.0: status.json for «Сервер», every $StatusEvery minutes
    Write-Status
    if ((Get-DockerState) -eq 'running') { [void](Sync-Relay) }  # 1.6.3; the panel shows a stopped one
    Set-RelayFirewall
    do {
        $script:NextScreen = ''
        Show-Panel
        if ($script:NextScreen -eq 'wizard') { [void](Show-Wizard); $script:NextScreen = 'panel' }
    } while ($script:NextScreen -eq 'panel')
}

# --- One program folder (1.4.2, ADR-0030) ---------------------------------------------------------
# dilovod runs from <data>\program, whatever folder a new version was unpacked to. start.cmd in a
# package folder copies the package there and opens the panel from there; the package folder and
# older version folders are then removed by the panel itself (Дмитрий 11.11). Rollback needs no
# folder: the previous images stay in Docker.

$ProgramFiles = @('start.cmd', 'start.ps1', 'compose.yaml', 'dilovod.ico', 'dilovod-relay.exe')  # plus images\ (installers\ are not kept); the relay since 1.6.3

function Get-AppDir {
    <# <data>\program, or $null before a data folder is chosen (the first run of the wizard) #>
    if (-not (Get-ChosenDataDir)) { return $null }
    return (Join-Path $DataDir 'program')
}

function Get-FolderVersion([string]$Folder) {
    $file = Join-Path $Folder 'images/version.txt'
    if (Test-Path -LiteralPath $file) { return (Get-Content -LiteralPath $file -TotalCount 1).Trim() }
    return $null
}

function Test-VersionFolder([string]$Path, [string]$Data, [string]$App) {
    <# A folder dilovod may delete: an unpacked version (start.ps1, compose.yaml, images\version.txt)
       with nothing of the person's in it — no .env, templates\ or backups\ (1.2.1 kept those
       there) — and not the data folder, the program folder or anything holding them. #>
    if (-not $Path -or -not (Test-Path -LiteralPath $Path -PathType Container)) { return $false }
    $full = [System.IO.Path]::GetFullPath($Path).TrimEnd([char]92, [char]47)
    if ($full.Length -le 3) { return $false }  # a disk root
    foreach ($keep in @($Data, $App) | Where-Object { $_ }) {
        $k = [System.IO.Path]::GetFullPath($keep).TrimEnd([char]92, [char]47)
        if ($k -ieq $full -or $k.StartsWith($full + [System.IO.Path]::DirectorySeparatorChar, [System.StringComparison]::OrdinalIgnoreCase)) { return $false }
    }
    foreach ($need in @('start.ps1', 'compose.yaml', 'images/version.txt')) {
        if (-not (Test-Path -LiteralPath (Join-Path $full $need))) { return $false }
    }
    foreach ($mine in @('.env', 'templates', 'backups')) {
        if (Test-Path -LiteralPath (Join-Path $full $mine)) { return $false }
    }
    return $true
}

function Get-OldFolders([string[]]$Known, [string]$Data, [string]$App) {
    <# Version folders to remove: the ones known (the package just copied, the folder dilovod ran
       from before 1.4.2) and their neighbours named dilovod* — earlier versions unpacked side by
       side. Each must pass Test-VersionFolder. #>
    $found = @()
    foreach ($k in @($Known | Where-Object { $_ })) {
        $found += $k
        $parent = Split-Path -Parent ([System.IO.Path]::GetFullPath($k))
        if ($parent -and (Test-Path -LiteralPath $parent)) {
            $found += @(Get-ChildItem -LiteralPath $parent -Directory -Filter 'dilovod*' -ErrorAction SilentlyContinue | ForEach-Object { $_.FullName })
        }
    }
    $seen = @{}
    $out = @()
    foreach ($f in $found) {
        $key = [System.IO.Path]::GetFullPath($f).TrimEnd([char]92, [char]47).ToLowerInvariant()
        if ($seen.ContainsKey($key)) { continue }
        $seen[$key] = $true
        if (Test-VersionFolder $f $Data $App) { $out += [System.IO.Path]::GetFullPath($f).TrimEnd([char]92, [char]47) }
    }
    return $out
}

function Install-Program([string]$From, [string]$To, $Status) {
    <# The package into the program folder: into <to>.new first, checked, then swapped in, so a
       failed copy never leaves half a program. Returns $null or the error text. #>
    $new = "$To.new"; $old = "$To.old"
    try {
        foreach ($d in @($new, $old)) { if (Test-Path -LiteralPath $d) { Remove-Item -LiteralPath $d -Recurse -Force } }
        [void](New-Item -ItemType Directory -Force (Join-Path $new 'images'))
        foreach ($f in $ProgramFiles) {
            $src = Join-Path $From $f
            if (Test-Path -LiteralPath $src) { Copy-Item -LiteralPath $src -Destination (Join-Path $new $f) -Force }
        }
        $images = @(Get-ChildItem -LiteralPath (Join-Path $From 'images') -File -ErrorAction SilentlyContinue)
        $i = 0
        foreach ($img in $images) {
            $i += 1
            if ($Status) { $Status.Text = "$($img.Name) ($i з $($images.Count), $([math]::Round($img.Length / 1MB)) МБ)"; [System.Windows.Forms.Application]::DoEvents() }
            Copy-Item -LiteralPath $img.FullName -Destination (Join-Path $new "images/$($img.Name)") -Force
            if ((Get-Item -LiteralPath (Join-Path $new "images/$($img.Name)")).Length -ne $img.Length) { throw "файл скопійовано не повністю: $($img.Name)" }
        }
        foreach ($need in @('start.ps1', 'compose.yaml', 'images/version.txt')) {
            if (-not (Test-Path -LiteralPath (Join-Path $new $need))) { throw "у папці версії немає $need" }
        }
        if (Test-Path -LiteralPath $To) { Rename-Item -LiteralPath $To -NewName (Split-Path -Leaf $old) }
        Rename-Item -LiteralPath $new -NewName (Split-Path -Leaf $To)
        if (Test-Path -LiteralPath $old) { Remove-Item -LiteralPath $old -Recurse -Force -ErrorAction SilentlyContinue }
        Write-SetupLog "Програму встановлено в $To з $From (версія $(Get-FolderVersion $To))"
        return $null
    } catch {
        if (-not (Test-Path -LiteralPath $To) -and (Test-Path -LiteralPath $old)) { Rename-Item -LiteralPath $old -NewName (Split-Path -Leaf $To) -ErrorAction SilentlyContinue }
        Remove-Item -LiteralPath $new -Recurse -Force -ErrorAction SilentlyContinue
        Write-SetupLog "Не вдалося встановити програму в ${To}: $_"
        return "Не вдалося перенести dilovod у $To.`n`nЯкщо відкрита панель dilovod з цієї папки — закрийте її і запустіть start.cmd знову.`n`n$_"
    }
}

function Enter-Program {
    <# From a package folder: copy it into the program folder (unless that holds a newer version)
       and open the panel from there; this process ends. From the program folder: the panel. #>
    $app = Get-AppDir
    if (-not $app -or ([System.IO.Path]::GetFullPath($Root).TrimEnd([char]92) -ieq [System.IO.Path]::GetFullPath($app).TrimEnd([char]92))) {
        Show-PanelLoop
        return
    }
    $here = Get-PackageVersion
    $there = Get-FolderVersion $app
    if ($there -and (Test-NewerVersion $there $here)) {
        Show-Message "У цій папці dilovod $here, а встановлено новішу $there.`n`nВідкриваємо панель встановленої версії; ця папка більше не потрібна."
    } else {
        $pr = New-Progress "dilovod $here" @("Переносимо програму в $app")
        Step-Progress $pr 0 'Хвилину-дві: образи великі.'
        $err = Install-Program $Root $app $pr.Detail
        Close-Progress $pr (-not $err)
        if ($err) { Show-Error $err 'Програму не перенесено'; Show-PanelLoop; return }
    }
    $launch = "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$(Join-Path $app 'start.ps1')`" -CleanupFrom `"$Root`""
    Start-Process powershell.exe -ArgumentList $launch -WorkingDirectory $app
}

function Remove-OldFolders([string[]]$Known) {
    <# The panel in the program folder removes the package it came from and older version folders
       (1.4.2). Logged; what could not be removed is said once and tried again next time. #>
    $app = Get-AppDir
    if (-not $app) { return }
    $folders = @(Get-OldFolders $Known $DataDir $app)
    if (-not $folders.Count) { return }
    Start-Sleep -Milliseconds 1500  # the panel that started this one is closing
    $gone = @(); $left = @()
    foreach ($f in $folders) {
        $ok = $false
        for ($try = 0; $try -lt 5 -and -not $ok; $try++) {
            try { Remove-Item -LiteralPath $f -Recurse -Force; $ok = $true } catch { Start-Sleep -Seconds 1 }
        }
        if ($ok) { $gone += $f; Write-SetupLog "Видалено стару папку версії: $f" }
        else { $left += $f; Write-SetupLog "Не вдалося видалити стару папку версії: $f" }
    }
    $text = ''
    if ($gone.Count) { $text += "dilovod тепер живе в $app. Старі папки версій видалено:`n" + ($gone -join "`n") }
    if ($left.Count) { $text += "`n`nНе вдалося видалити (закрийте вікна з цих папок, спробуємо при наступному запуску):`n" + ($left -join "`n") }
    if ($text) { Show-Message $text.Trim() }
}

# Files copied from a zip downloaded or carried on a stick are marked «from another computer»
# (Zone.Identifier), and Windows asks «Невідомий видавець» every time. Remove that mark from
# dilovod's own folder only, once the person has already chosen to run start.cmd.
try { Get-ChildItem -Path $Root -Recurse -File -ErrorAction SilentlyContinue | Unblock-File -ErrorAction SilentlyContinue } catch { }

function Get-OtherFolder {
    <# All copies share the Docker project name «dilovod», so starting from a second folder
       silently takes over the running dilovod with that folder's templates and .env.
       Returns the folder dilovod runs from, if it is not this one. #>
    $r = Invoke-Docker -Arguments @('ps', '-a', '--filter', 'label=com.docker.compose.project=dilovod', '--format', '{{.Label "com.docker.compose.project.working_dir"}}') -TimeoutSec 30
    if ($r.Code -ne 0) { return $null }  # Docker is not running: the wizard checks it anyway
    $here = $Root.TrimEnd([char]92)
    foreach ($dir in ($r.Text -split "`r?`n" | Where-Object { $_.Trim() } | Select-Object -Unique)) {
        if ($dir.Trim().TrimEnd([char]92) -ine $here) { return $dir.Trim() }
    }
    return $null
}

if ($DailyCopy) { Invoke-DailyCopy; exit }  # Windows Task Scheduler: no windows, nothing else
if ($Status) { Write-Status; exit }  # 1.7.0, Windows Task Scheduler every $StatusEvery minutes

$other = Get-OtherFolder
$script:OldRunFolder = $other  # 1.4.2: the version folder dilovod ran from before the program folder
$chosen = Get-ChosenDataDir

if ($chosen -and -not (Test-Path $chosen)) {
    # never recreated silently: an empty new folder would mean a new database password and no templates
    Write-SetupLog "Папку даних не знайдено: $chosen"
    $text = "Папку даних не знайдено:`n$chosen`n`nТам налаштування dilovod (.env) і шаблони. Якщо диск від'єднано або перейменовано — поверніть його і запустіть start.cmd ще раз.`n`n«Так» — вибрати іншу папку в майстрі: налаштування доведеться задати заново, база і документи в Docker збережуться.`n«Ні» — вийти."
    if ([System.Windows.Forms.MessageBox]::Show($text, 'dilovod', 'YesNo', 'Warning') -ne 'Yes') { exit }
    Remove-Item -LiteralPath $DataPointer -Force -ErrorAction SilentlyContinue
    Set-DataDir $Root
    if (Show-Wizard) { Enter-Program }
    exit
}

if (-not $chosen) {
    # 1.2.1 and older kept .env and templates in a version folder: this one, or the one dilovod runs from
    $source = $null
    if (Test-Path (Join-Path $Root '.env')) { $source = $Root }
    elseif ($other -and (Test-Path (Join-Path $other '.env'))) { $source = $other }
    if ($source) {
        Set-DataDir $source
        $text = "Налаштування і шаблони dilovod лежать у папці версії:`n$source`n`nТепер вони живуть в окремій папці даних, і при оновленні їх не треба переносити. Скопіюємо .env, шаблони і журнал, перевіримо кожен файл. Стара папка не зміниться."
        $to = Show-ChooseDataDir 'Окрема папка даних' $text (Get-DefaultDataDir) 'Перенести'
        if ($to) {
            $err = Move-DataTo $source $to
            if ($err) { Show-Error $err 'Дані не перенесено' }
            if (-not (Get-ChosenDataDir)) { Set-DataDir $source }  # the copy failed: keep working from the old place
        }
        # «Пізніше»: works from the old place; the panel's «Дані» tab offers it again
    }
}

if ($other -and -not (Get-ChosenDataDir) -and $DataDir -ieq $Root) {
    # two old-style folders, each with its own .env and templates: starting here takes over
    Write-SetupLog "dilovod уже запущено з іншої папки: $other"
    $text = "dilovod уже працює з іншої папки:`n$other`n`nЯкщо продовжити тут, dilovod перезапуститься з цієї папки: з її шаблонами і налаштуваннями (.env). База і документи ті самі.`n`nПродовжити тут?"
    if ([System.Windows.Forms.MessageBox]::Show($text, 'dilovod', 'YesNo', 'Warning') -ne 'Yes') { exit }
}

if ($Wizard -or -not (Test-Path $EnvFile)) {
    if (Show-Wizard) { Enter-Program }
} else {
    $problems = @(Get-InstallProblems)
    if ($problems.Count) {
        Write-SetupLog ("Перевірка при запуску:`r`n" + ($problems -join "`r`n"))
        $text = "Встановлення неповне:`n`n- " + ($problems -join "`n- ") + "`n`nВідкрити майстер встановлення, щоб виправити? Налаштування, база і документи збережуться.`n`n«Ні» — відкрити панель керування як є."
        $answer = [System.Windows.Forms.MessageBox]::Show($text, 'dilovod', 'YesNo', 'Warning')
        if ($answer -eq 'Yes') {
            if (Show-Wizard) { Enter-Program }
        } else {
            Enter-Program
        }
    } else {
        Enter-Program
    }
}
