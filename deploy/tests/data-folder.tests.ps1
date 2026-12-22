<#
Battle tests for start.ps1 functions that need no Windows and no Docker (1.2.2 data folder).
Run: pwsh -NoProfile -File deploy/tests/data-folder.tests.ps1
Only the named functions are loaded from start.ps1; the script itself (windows) never runs.
#>
$ErrorActionPreference = 'Stop'; Set-StrictMode -Version 2
$script = Join-Path $PSScriptRoot '../start.ps1'
$ast = [System.Management.Automation.Language.Parser]::ParseFile((Resolve-Path $script), [ref]$null, [ref]$null)
$wanted = 'Test-NewerVersion', 'Get-DataFiles', 'Copy-DataFolder', 'Write-SetupLog', 'Set-DataDir'
foreach ($fn in $ast.FindAll({ param($n) $n -is [System.Management.Automation.Language.FunctionDefinitionAst] }, $false)) {
    if ($wanted -contains $fn.Name) { . ([scriptblock]::Create($fn.Extent.Text)) }
}
$failed = 0
function Check([string]$Name, [bool]$Ok) {
    if ($Ok) { Write-Output "ok   $Name" } else { Write-Output "FAIL $Name"; $script:failed++ }
}

# versions: no downgrade offered from an older version folder
Check 'newer 1.2.10 > 1.2.9 (numbers, not text)' (Test-NewerVersion '1.2.10' '1.2.9')
Check 'older 1.2.1 is not newer than 1.2.2' (-not (Test-NewerVersion '1.2.1' '1.2.2'))
Check 'same version is not newer' (-not (Test-NewerVersion '1.2.2' '1.2.2'))
Check 'no images\version.txt is not newer' (-not (Test-NewerVersion '' '1.2.2'))

# copying the data: every file arrives unchanged, nothing else is copied, the source stays
$base = Join-Path ([IO.Path]::GetTempPath()) "dilovod-test-$(Get-Random)"
$from = Join-Path $base 'dilovod-1.2.1'; $to = Join-Path $base 'dilovod-data'
New-Item -ItemType Directory -Force (Join-Path $from 'templates/sub'), (Join-Path $from 'logs'), (Join-Path $from 'images') | Out-Null
Set-Content -LiteralPath (Join-Path $from '.env') 'POSTGRES_PASSWORD=x'
[IO.File]::WriteAllBytes((Join-Path $from 'templates/01 шаблон.docx'), [byte[]](1..200))
Set-Content -LiteralPath (Join-Path $from 'templates/01 шаблон.toml') 'a = 1'
Set-Content -LiteralPath (Join-Path $from 'templates/sub/[x] 02.toml') 'b = 2'
Set-Content -LiteralPath (Join-Path $from 'logs/setup.log') 'log'
Set-Content -LiteralPath (Join-Path $from 'images/dilovod-api.tar') 'big'
$script:SetupLog = Join-Path $base 'setup.log'
try {
    $err = Copy-DataFolder $from $to
    Check "copy succeeds ($err)" (-not $err)
    $a = (Get-FileHash -LiteralPath (Join-Path $from 'templates/01 шаблон.docx')).Hash
    $b = (Get-FileHash -LiteralPath (Join-Path $to 'templates/01 шаблон.docx')).Hash
    Check 'Cyrillic name with a space arrives unchanged' ($a -eq $b)
    Check 'square brackets in a name are not a wildcard' (Test-Path -LiteralPath (Join-Path $to 'templates/sub/[x] 02.toml'))
    Check '.env arrives' (Test-Path -LiteralPath (Join-Path $to '.env'))
    Check 'images are not data: not copied' (-not (Test-Path -LiteralPath (Join-Path $to 'images')))
    Check 'the old folder is never deleted' ((Test-Path -LiteralPath (Join-Path $from '.env')) -and (Test-Path -LiteralPath (Join-Path $from 'templates/01 шаблон.toml')))
    Check 'a folder that already has .env is refused' ([string](Copy-DataFolder $from $to) -match '\.env')
    $empty = Join-Path $base 'empty-source'; New-Item -ItemType Directory -Force $empty | Out-Null
    Check 'an empty source copies nothing and does not fail' (-not (Copy-DataFolder $empty (Join-Path $base 'target2')))
} finally {
    Remove-Item -Recurse -Force -LiteralPath $base
}
Write-Output "failed: $failed"
if ($failed) { exit 1 }
