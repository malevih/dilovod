<#
Battle tests for the backup functions of start.ps1 (1.2.5; auto\ and manual\ since 1.4): names, order, what is deleted, disk lines.
Run: pwsh -NoProfile -File deploy/tests/backups.tests.ps1
No Windows and no Docker: only the named functions are loaded from start.ps1.
#>
$ErrorActionPreference = 'Stop'; Set-StrictMode -Version 2
$script = Join-Path $PSScriptRoot '../start.ps1'
$ast = [System.Management.Automation.Language.Parser]::ParseFile((Resolve-Path $script), [ref]$null, [ref]$null)
$wanted = 'New-BackupName', 'Get-BackupStamp', 'Get-Backups', 'Select-BackupsToDelete', 'Format-DiskLine'
foreach ($fn in $ast.FindAll({ param($n) $n -is [System.Management.Automation.Language.FunctionDefinitionAst] }, $false)) {
    if ($wanted -contains $fn.Name) { . ([scriptblock]::Create($fn.Extent.Text)) }
}
$failed = 0
function Check([string]$Name, [bool]$Ok) {
    if ($Ok) { Write-Output "ok   $Name" } else { Write-Output "FAIL $Name"; $script:failed++ }
}
function Names($Items) { return (@(@($Items) | Where-Object { $_ } | ForEach-Object { $_.Name } | Sort-Object) -join ',') }

# names: the time is in every name, sortable as text
$at = Get-Date -Year 2026 -Month 11 -Day 5 -Hour 9 -Minute 4 -Second 7
Check 'dump before an update' ((New-BackupName 'update' $at '1.2.4' '1.2.5') -eq 'before-1.2.4-to-1.2.5_2026-11-05_09-04-07.dump')
Check 'manual copy' ((New-BackupName 'copy' $at) -eq 'copy-2026-11-05_09-04-07')
Check 'stamp from a dump name' ((Get-BackupStamp 'before-1.2.4-to-1.2.5_2026-11-05_09-04-07.dump') -eq '2026-11-05_09-04-07')
Check 'a foreign file has no stamp' ((Get-BackupStamp 'notes.txt') -eq '')

# order: newest first by the time in the name, not by version and not by file date
$base = Join-Path ([IO.Path]::GetTempPath()) "dilovod-backups-$(Get-Random)"
$script:BackupsDir = $base
$script:AutoBackupsDir = Join-Path $base 'auto'      # 1.4: dumps before updates
$script:ManualBackupsDir = Join-Path $base 'manual'  # 1.4: «Зробити копію зараз»
New-Item -ItemType Directory -Force $AutoBackupsDir, $ManualBackupsDir | Out-Null
try {
    foreach ($n in 'before-1.2.10-to-1.2.11_2026-12-01_10-00-00.dump', 'before-1.2.9-to-1.2.10_2026-11-20_10-00-00.dump', 'before-1.2.4-to-1.2.5_2026-11-05_09-04-07.dump', 'something-else.dump') {
        Set-Content -LiteralPath (Join-Path $AutoBackupsDir $n) 'x'
    }
    New-Item -ItemType Directory -Force (Join-Path $ManualBackupsDir 'copy-2026-11-06_08-00-00'), (Join-Path $ManualBackupsDir 'copy-2026-11-05_23-59-59') | Out-Null
    (Get-Item -LiteralPath (Join-Path $AutoBackupsDir 'before-1.2.4-to-1.2.5_2026-11-05_09-04-07.dump')).LastWriteTime = Get-Date  # a touched file stays where its name says
    $dumps = @(Get-Backups 'update')
    Check 'three dumps, the foreign file ignored' ($dumps.Count -eq 3)
    Check 'newest dump first (1.2.10 after 1.2.9: by time, not text of the version)' ($dumps[0].Name -like 'before-1.2.10-*')
    Check 'oldest dump last, whatever its file date' ($dumps[2].Name -like 'before-1.2.4-*')
    $copies = @(Get-Backups 'copy')
    Check 'copies are folders, newest first' (($copies.Count -eq 2) -and ($copies[0].Name -eq 'copy-2026-11-06_08-00-00'))
    Check 'empty when the folder does not exist' (@(& { $script:ManualBackupsDir = Join-Path $base 'none'; Get-Backups 'copy' }).Count -eq 0)
} finally {
    Remove-Item -Recurse -Force -LiteralPath $base
}

# what goes: Dmitry's Select-BackupsToDelete (newest first in, the ones to delete out)
$seven = 1..7 | ForEach-Object { [pscustomobject]@{ Name = "b$_" } }  # b1 newest … b7 oldest
Check 'keep 5 of 7: the two oldest go' ((Names (Select-BackupsToDelete $seven 5)) -eq 'b6,b7')
Check 'fewer than kept: nothing goes' ((Names (Select-BackupsToDelete ($seven | Select-Object -First 3) 5)) -eq '')
Check 'exactly as many as kept: nothing goes' ((Names (Select-BackupsToDelete ($seven | Select-Object -First 5) 5)) -eq '')
Check 'no backups at all: nothing goes, no error' ((Names (Select-BackupsToDelete @() 5)) -eq '')
Check 'keep 0: the newest one (just made) still stays' ((Names (Select-BackupsToDelete $seven 0)) -eq 'b2,b3,b4,b5,b6,b7')
Check 'keep 1: only the newest stays' ((Names (Select-BackupsToDelete $seven 1)) -eq 'b2,b3,b4,b5,b6,b7')

# disk lines on the «Стан» tab
Check 'enough space is not red' (-not (Format-DiskLine 'Диск D:' 120).Low)
Check 'less than 10 GB is red' ((Format-DiskLine 'Диск C:' 9).Low)
Check 'exactly 10 GB is enough' (-not (Format-DiskLine 'Диск C:' 10).Low)
Check 'unreadable disk says so and is not red' (((Format-DiskLine 'Диск E:' $null).Text -match 'не вдалося') -and -not (Format-DiskLine 'Диск E:' $null).Low)

Write-Output "failed: $failed"
if ($failed) { exit 1 }
