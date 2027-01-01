<#
Battle tests for status.json (1.7.0): what the panel writes for «Адміністрування» → «Сервер».
Run: pwsh -NoProfile -File deploy/tests/status.tests.ps1
No Windows and no Docker: only the named functions are loaded from start.ps1.
#>
$ErrorActionPreference = 'Stop'; Set-StrictMode -Version 2
$script = Join-Path $PSScriptRoot '../start.ps1'
$ast = [System.Management.Automation.Language.Parser]::ParseFile((Resolve-Path $script), [ref]$null, [ref]$null)
$wanted = 'Get-BackupStamp', 'Get-Backups', 'ConvertFrom-BackupStamp', 'Get-StatusDir', 'ConvertTo-StatusTime', 'Get-StatusData', 'Write-Status', 'Get-Launch', 'Test-TaskRuns'
foreach ($fn in $ast.FindAll({ param($n) $n -is [System.Management.Automation.Language.FunctionDefinitionAst] }, $false)) {
    if ($wanted -contains $fn.Name) { . ([scriptblock]::Create($fn.Extent.Text)) }
}
$failed = 0
function Check([string]$Name, [bool]$Ok) {
    if ($Ok) { Write-Output "ok   $Name" } else { Write-Output "FAIL $Name"; $script:failed++ }
}
$script:logged = @()
function Write-SetupLog([string]$Text) { $script:logged += $Text }

$base = Join-Path ([IO.Path]::GetTempPath()) "dilovod-status-$(Get-Random)"
$script:DataDir = $base
$script:BackupsDir = Join-Path $base 'backups'
$script:AutoBackupsDir = Join-Path $BackupsDir 'auto'
$script:ManualBackupsDir = Join-Path $BackupsDir 'manual'
try {
    New-Item -ItemType Directory -Force $base | Out-Null
    $empty = Get-StatusData
    Check 'no copies yet: no date, none counted' ($null -eq $empty.last_backup_at -and $empty.backups -eq 0 -and $empty.backups_bytes -eq 0)

    New-Item -ItemType Directory -Force (Join-Path $ManualBackupsDir 'copy-2026-11-12_10-00-00'), (Join-Path $AutoBackupsDir 'daily-2026-11-13_19-00-00') | Out-Null
    Set-Content -LiteralPath (Join-Path $AutoBackupsDir 'daily-2026-11-13_19-00-00/db.dump') ('x' * 1000)
    Set-Content -LiteralPath (Join-Path $AutoBackupsDir 'before-1.6.4-to-1.7.0_2026-11-11_08-00-00.dump') 'x'
    Set-Content -LiteralPath (Join-Path $AutoBackupsDir 'daily-error.txt') 'x'  # not a copy
    $data = Get-StatusData
    Check 'every kind of copy counted, the foreign file not' ($data.backups -eq 3)
    Check 'the newest of any kind: the daily one' ($data.last_backup_at -like '2026-11-13T19:00:00*')
    Check 'times carry their offset' ($data.updated_at -match '[+-]\d\d:\d\d$' -and $data.last_backup_at -match '[+-]\d\d:\d\d$')
    Check 'size of the backups folder' ($data.backups_bytes -gt 1000)
    Check 'disk of the data folder' ($null -ne $data.disk -and $data.disk_total_bytes -gt 0)

    Write-Status
    Write-Status  # overwritten, never appended
    $file = Join-Path (Get-StatusDir) 'status.json'
    $read = Get-Content -LiteralPath $file -Raw | ConvertFrom-Json
    Check 'status.json is one object the API reads' ($read.backups -eq 3 -and $read.disk -eq $data.disk)
    Check 'no temporary file left' (-not (Test-Path -LiteralPath "$file.tmp"))
    Check 'nothing went to the log' ($logged.Count -eq 0)
    # what the tasks, the shortcut and the update run
    $bare = Get-Launch $base '-Status'
    Check 'without dilovod.exe: powershell, hidden' ($bare.Exe -eq 'powershell.exe' -and $bare.Arguments -eq "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$base\start.ps1`" -Status")
    Set-Content -LiteralPath (Join-Path $base 'dilovod.exe') 'x'
    $run = Get-Launch ($base + [char]92) '-Status'
    Check 'with it: dilovod.exe, no console' ($run.Exe -eq (Join-Path $base 'dilovod.exe') -and $run.Arguments -eq '-Status')
    $task = [pscustomobject]@{ Actions = @([pscustomobject]@{ Execute = $bare.Exe; Arguments = $bare.Arguments }) }
    Check 'the task of an older version is replaced' (-not (Test-TaskRuns $task $run) -and (Test-TaskRuns $task $bare) -and -not (Test-TaskRuns $null $run))
} finally {
    Remove-Item -LiteralPath $base -Recurse -Force -ErrorAction SilentlyContinue
}
if ($failed) { Write-Output "$failed failed"; exit 1 }
Write-Output 'all passed'
