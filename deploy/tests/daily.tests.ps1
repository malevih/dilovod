<#
Battle tests for the daily copy of start.ps1 (1.4.1, ADR-0029): names, where daily copies live, what
«Відновити з копії» offers, what the scheduled task runs, .
Run: pwsh -NoProfile -File deploy/tests/daily.tests.ps1
No Windows and no Docker: only the named functions are loaded from start.ps1.
#>
$ErrorActionPreference = 'Stop'; Set-StrictMode -Version 2
$script = Join-Path $PSScriptRoot '../start.ps1'
$ast = [System.Management.Automation.Language.Parser]::ParseFile((Resolve-Path $script), [ref]$null, [ref]$null)
$wanted = 'New-BackupName', 'Get-BackupStamp', 'Get-Backups', 'Select-BackupsToDelete', 'ConvertFrom-BackupStamp',
    'Get-RestorePoints', 'Get-Launch'
foreach ($fn in $ast.FindAll({ param($n) $n -is [System.Management.Automation.Language.FunctionDefinitionAst] }, $false)) {
    if ($wanted -contains $fn.Name) { . ([scriptblock]::Create($fn.Extent.Text)) }
}
$failed = 0
function Check([string]$Name, [bool]$Ok) {
    if ($Ok) { Write-Output "ok   $Name" } else { Write-Output "FAIL $Name"; $script:failed++ }
}

# names and folders: daily copies are folders in auto\, next to the dumps, and never mixed with them
$at = Get-Date -Year 2026 -Month 11 -Day 9 -Hour 19 -Minute 0 -Second 4
Check 'daily copy name' ((New-BackupName 'daily' $at) -eq 'daily-2026-11-09_19-00-04')
Check 'stamp from a daily name' ((Get-BackupStamp 'daily-2026-11-09_19-00-04') -eq '2026-11-09_19-00-04')
$base = Join-Path ([IO.Path]::GetTempPath()) "dilovod-daily-$(Get-Random)"
$script:AutoBackupsDir = Join-Path $base 'auto'
$script:ManualBackupsDir = Join-Path $base 'manual'
New-Item -ItemType Directory -Force $AutoBackupsDir, $ManualBackupsDir | Out-Null
try {
    New-Item -ItemType Directory -Force (Join-Path $AutoBackupsDir 'daily-2026-11-06_19-00-00'), (Join-Path $AutoBackupsDir 'daily-2026-11-09_19-00-00'), (Join-Path $ManualBackupsDir 'copy-2026-11-07_10-00-00') | Out-Null
    Set-Content -LiteralPath (Join-Path $AutoBackupsDir 'before-1.4.0-to-1.4.1_2026-11-08_12-00-00.dump') 'x'
    Set-Content -LiteralPath (Join-Path $AutoBackupsDir 'daily-error.txt') 'x'
    $daily = @(Get-Backups 'daily')
    Check 'two daily copies, newest first' (($daily.Count -eq 2) -and ($daily[0].Name -eq 'daily-2026-11-09_19-00-00'))
    Check 'dumps before updates do not count as daily copies' (@(Get-Backups 'update').Count -eq 1)
    Check 'daily copies do not count as manual ones' (@(Get-Backups 'copy').Count -eq 1)
    $points = @(Get-RestorePoints (Get-Backups 'copy') (Get-Backups 'update') (Get-Backups 'daily'))
    Check 'restore offers all four, newest first' (($points.Count -eq 4) -and ($points[0].Stamp -eq '2026-11-09_19-00-00'))
    Check 'a daily copy restores database and certificate' (($points[0].Kind -eq 'copy') -and ($points[0].Label -match 'щоденна копія \(база і сертифікат\)'))
    Check 'a manual copy is still called manual' (@($points | Where-Object { $_.Label -match 'ручна' }).Count -eq 1)
    Check 'without daily copies (old callers) nothing breaks' (@(Get-RestorePoints (Get-Backups 'copy') (Get-Backups 'update')).Count -eq 2)
} finally {
    Remove-Item -Recurse -Force -LiteralPath $base
}
$ten = 1..10 | ForEach-Object { [pscustomobject]@{ Name = "d$_" } }
Check 'keep 7 daily copies: three oldest go' ((@(Select-BackupsToDelete $ten 7) | ForEach-Object Name) -join ',' -eq 'd8,d9,d10')

# the scheduled task runs this version folder's start.ps1 hidden, with -DailyCopy; a path with spaces is quoted
$a = (Get-Launch '/dilovod 1.4.1' '-DailyCopy').Arguments
Check 'task runs start.ps1 of the folder' ($a -match [regex]::Escape('-File "/dilovod 1.4.1\start.ps1"'))
Check 'task runs hidden with -DailyCopy' (($a -match '-WindowStyle Hidden') -and ($a -match '-DailyCopy$'))

Write-Output "failed: $failed"
if ($failed) { exit 1 }
