<#
Tests for the 1.4 panel functions of start.ps1: templates seen by Docker, the move of old copies
into auto\ and manual\, keeping 5 + 5, and the list «Відновити з копії» offers.
Run: pwsh -NoProfile -File deploy/tests/panel14.tests.ps1
No Windows and no Docker: only the named functions are loaded from start.ps1.
#>
$ErrorActionPreference = 'Stop'; Set-StrictMode -Version 2
$script = Join-Path $PSScriptRoot '../start.ps1'
$ast = [System.Management.Automation.Language.Parser]::ParseFile((Resolve-Path $script), [ref]$null, [ref]$null)
$wanted = 'Get-BackupStamp', 'Get-BackupMoves', 'ConvertFrom-BackupStamp', 'Get-RestorePoints',
    'Measure-TemplateListing', 'Select-BackupsToDelete'
foreach ($fn in $ast.FindAll({ param($n) $n -is [System.Management.Automation.Language.FunctionDefinitionAst] }, $false)) {
    if ($wanted -contains $fn.Name) { . ([scriptblock]::Create($fn.Extent.Text)) }
}
# the numbers the panel keeps, read from start.ps1 itself
$keepCopies = [int](([regex]::Match((Get-Content -Raw $script), '(?m)^\$KeepCopies = (\d+)')).Groups[1].Value)
$keepDumps = [int](([regex]::Match((Get-Content -Raw $script), '(?m)^\$KeepUpdateDumps = (\d+)')).Groups[1].Value)
$failed = 0
function Check([string]$Name, [bool]$Ok) {
    if ($Ok) { Write-Output "ok   $Name" } else { Write-Output "FAIL $Name"; $script:failed++ }
}
function Item([string]$Name, [bool]$Folder = $false) { [pscustomobject]@{ Name = $Name; IsFolder = $Folder } }
function B([string]$Name) { [pscustomobject]@{ Name = $Name; FullName = "X:\backups\$Name" } }

# templates as Docker sees them: `ls -1` of the folder
$listing = "01_raport.docx`n01_raport.toml`n02_dovidka.docx`n02_dovidka.toml`nREADME.txt`n"
Check 'two .docx with their .toml' ((Measure-TemplateListing $listing) -eq 2)
Check 'Windows line ends too' ((Measure-TemplateListing ($listing -replace "`n", "`r`n")) -eq 2)
Check 'an empty folder (the BitLocker case) has none' ((Measure-TemplateListing '') -eq 0)
Check 'a .docx without its .toml does not count' ((Measure-TemplateListing "03_raport.docx`n04.toml") -eq 0)
Check 'letter case of the extension does not matter' ((Measure-TemplateListing "05_vymohy.DOCX`n05_vymohy.toml") -eq 1)
Check 'Word lock files ~$… do not count' ((Measure-TemplateListing "~`$raport.docx`n~`$raport.toml") -eq 0)

# the old flat layout moves once: dumps -> auto, copies -> manual, anything else stays
$flat = @(
    (Item 'before-1.2.4-to-1.2.5_2026-11-05_09-04-07.dump'),
    (Item 'copy-2026-11-06_08-00-00' $true),
    (Item 'auto' $true), (Item 'manual' $true),
    (Item 'notes.txt'),
    (Item 'copy-without-time' $true),
    (Item 'before-1.3.1-to-1.3.2_2026-11-06_12-00-00.dump' $true)  # a folder with a dump's name: not ours
)
$moves = @(Get-BackupMoves $flat)
Check 'the dump goes to auto' (@($moves | Where-Object { $_.Name -like 'before-1.2.4-*' -and $_.To -eq 'auto' }).Count -eq 1)
Check 'the copy goes to manual' (@($moves | Where-Object { $_.Name -eq 'copy-2026-11-06_08-00-00' -and $_.To -eq 'manual' }).Count -eq 1)
Check 'auto\, manual\, foreign files and odd names stay' ($moves.Count -eq 2)
Check 'nothing to move: an empty list, no error' (@(Get-BackupMoves @()).Count -eq 0)

# 5 + 5 (Дмитрий, 06.11)
Check 'keep 5 manual copies' ($keepCopies -eq 5)
Check 'keep 5 dumps before updates' ($keepDumps -eq 5)
$six = 1..6 | ForEach-Object { [pscustomobject]@{ Name = "c$_" } }
Check 'the sixth copy goes, the newest stays' ((@(Select-BackupsToDelete $six $keepCopies) | ForEach-Object Name) -join ',' -eq 'c6')

# «Відновити з копії»: newest first, copies and dumps together, labels say what comes back
$copies = @((B 'copy-2026-11-06_17-30-00'), (B 'copy-2026-11-01_09-00-00'))
$dumps = @((B 'before-1.3.1-to-1.3.2_2026-11-06_12-00-00.dump'), (B 'before-1.2.4-to-1.2.5_2026-11-05_09-04-07.dump'))
$points = @(Get-RestorePoints $copies $dumps)
Check 'four points' ($points.Count -eq 4)
Check 'newest first across kinds' ((($points | ForEach-Object Stamp) -join ',') -eq '2026-11-06_17-30-00,2026-11-06_12-00-00,2026-11-05_09-04-07,2026-11-01_09-00-00')
Check 'a manual copy brings database and documents' ($points[0].Kind -eq 'copy' -and $points[0].Label -match 'база і документи' -and $points[0].Label -like '06.11.2026, 17:30*')
Check 'a dump says which update and «лише база»' ($points[1].Kind -eq 'dump' -and $points[1].Label -match '1\.3\.1 → 1\.3\.2' -and $points[1].Label -match 'лише база')
Check 'a name without a time is not offered' (@(Get-RestorePoints @((B 'copy-broken')) @()).Count -eq 0)
Check 'nothing at all: an empty list' (@(Get-RestorePoints @() @()).Count -eq 0)

Write-Output "failed: $failed"
if ($failed) { exit 1 }
