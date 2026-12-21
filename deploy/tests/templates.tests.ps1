<#
Battle tests for «Завантажити шаблони з папки…» of start.ps1 (1.4.3): which files are pairs, the copy
into templates\ and putting the previous ones back.
Run: pwsh -NoProfile -File deploy/tests/templates.tests.ps1
#>
$ErrorActionPreference = 'Stop'; Set-StrictMode -Version 2
$script = Join-Path $PSScriptRoot '../start.ps1'
$ast = [System.Management.Automation.Language.Parser]::ParseFile((Resolve-Path $script), [ref]$null, [ref]$null)
$wanted = 'Get-TemplatePairs', 'Import-Templates', 'Undo-TemplateImport', 'Format-ImportResult'
foreach ($fn in $ast.FindAll({ param($n) $n -is [System.Management.Automation.Language.FunctionDefinitionAst] }, $false)) {
    if ($wanted -contains $fn.Name) { . ([scriptblock]::Create($fn.Extent.Text)) }
}
function Write-SetupLog([string]$Text) { }
$failed = 0
function Check([string]$Name, [bool]$Ok) {
    if ($Ok) { Write-Output "ok   $Name" } else { Write-Output "FAIL $Name"; $script:failed++ }
}

$p = Get-TemplatePairs @('01_raport.docx', '01_raport.toml', '02_dovidka.DOCX', '02_dovidka.toml', '03_bez.docx', '04_tilky.toml', 'readme.txt')
Check 'pairs, whatever the case of the extension' (($p.Pairs -join ',') -eq '01_raport,02_dovidka')
Check 'a .docx without .toml is named' (($p.NoToml -join ',') -eq '03_bez.docx')
Check 'a .toml without .docx is named' (($p.NoDocx -join ',') -eq '04_tilky.toml')
Check 'nothing: no pairs' ((Get-TemplatePairs @()).Pairs.Count -eq 0)

$base = Join-Path ([IO.Path]::GetTempPath()) "dilovod-tpl-$(Get-Random)"
$script:DataDir = Join-Path $base 'data'
$script:TemplatesDir = Join-Path $DataDir 'templates'
$usb = Join-Path $base 'usb'
New-Item -ItemType Directory -Force $TemplatesDir, $usb, (Join-Path $DataDir 'logs') | Out-Null
try {
    Set-Content -LiteralPath (Join-Path $TemplatesDir '01_raport.docx') 'old docx'
    Set-Content -LiteralPath (Join-Path $TemplatesDir '01_raport.toml') 'old toml'
    foreach ($f in '01_raport.docx', '01_raport.toml', '02_dovidka.docx', '02_dovidka.toml', '03_bez.docx') { Set-Content -LiteralPath (Join-Path $usb $f) "new $f" }
    $r = Import-Templates $usb
    Check 'no error' (-not $r.Error)
    Check 'two pairs copied' ($r.Copied.Count -eq 4)
    Check 'the .docx without .toml is not copied' ((-not (Test-Path -LiteralPath (Join-Path $TemplatesDir '03_bez.docx'))) -and (($r.Skipped -join ',') -eq '03_bez.docx'))
    Check 'the new one replaced the old' ((Get-Content -LiteralPath (Join-Path $TemplatesDir '01_raport.docx')) -eq 'new 01_raport.docx')
    $msg = Format-ImportResult $r
    Check 'the message counts pairs and names the skipped' (($msg -match 'Скопійовано шаблонів: 2') -and ($msg -match '03_bez\.docx'))
    Undo-TemplateImport $r.Undo
    Check 'undo: the old one is back' ((Get-Content -LiteralPath (Join-Path $TemplatesDir '01_raport.docx')) -eq 'old docx')
    Check 'undo: the new pair is gone' (-not (Test-Path -LiteralPath (Join-Path $TemplatesDir '02_dovidka.docx')))
    $empty = Join-Path $base 'empty'
    New-Item -ItemType Directory -Force $empty | Out-Null
    Set-Content -LiteralPath (Join-Path $empty 'x.docx') 'x'
    $r = Import-Templates $empty
    Check 'a folder without pairs says so, naming the lone .docx' (($r.Error -match 'немає пар') -and ($r.Error -match 'x\.docx'))
    $r = Import-Templates $TemplatesDir
    Check 'the templates folder itself is refused' ($r.Error -match 'папка templates')
} finally {
    Remove-Item -Recurse -Force -LiteralPath $base
}
Write-Output "failed: $failed"
if ($failed) { exit 1 }
