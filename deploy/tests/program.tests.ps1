<#
Battle tests for the one program folder of start.ps1 (1.4.2, ADR-0030): which folders dilovod may
delete, which old version folders it finds, and the copy into <data>\program.
Run: pwsh -NoProfile -File deploy/tests/program.tests.ps1
No Windows and no Docker: only the named functions are loaded from start.ps1.
#>
$ErrorActionPreference = 'Stop'; Set-StrictMode -Version 2
$script = Join-Path $PSScriptRoot '../start.ps1'
$ast = [System.Management.Automation.Language.Parser]::ParseFile((Resolve-Path $script), [ref]$null, [ref]$null)
$wanted = 'Get-FolderVersion', 'Test-VersionFolder', 'Get-OldFolders', 'Install-Program'
foreach ($fn in $ast.FindAll({ param($n) $n -is [System.Management.Automation.Language.FunctionDefinitionAst] }, $false)) {
    if ($wanted -contains $fn.Name) { . ([scriptblock]::Create($fn.Extent.Text)) }
}
$ProgramFiles = @('start.cmd', 'start.ps1', 'compose.yaml', 'dilovod.ico', 'dilovod-relay.exe')
$script:logged = @()
function Write-SetupLog([string]$Text) { $script:logged += $Text }
$failed = 0
function Check([string]$Name, [bool]$Ok) {
    if ($Ok) { Write-Output "ok   $Name" } else { Write-Output "FAIL $Name"; $script:failed++ }
}
function New-Package([string]$Path, [string]$Version) {
    New-Item -ItemType Directory -Force (Join-Path $Path 'images'), (Join-Path $Path 'installers') | Out-Null
    foreach ($f in 'start.cmd', 'start.ps1', 'compose.yaml', 'dilovod.ico') { Set-Content -LiteralPath (Join-Path $Path $f) $f }
    Set-Content -LiteralPath (Join-Path $Path 'images/version.txt') $Version
    Set-Content -LiteralPath (Join-Path $Path 'images/dilovod-api.tar') ('x' * 5000)
    Set-Content -LiteralPath (Join-Path $Path 'installers/Docker Desktop Installer.exe') 'big'
}

$base = Join-Path ([IO.Path]::GetTempPath()) "dilovod-program-$(Get-Random)"
$data = Join-Path $base 'dilovod-data'
$app = Join-Path $data 'program'
New-Item -ItemType Directory -Force $data | Out-Null
try {
    $pkg = Join-Path $base 'Downloads/dilovod-1.4.2'
    New-Package $pkg '1.4.2'
    Check 'an unpacked version may be deleted' (Test-VersionFolder $pkg $data $app)
    Check 'not the data folder' (-not (Test-VersionFolder $data $data $app))
    Check 'not a folder holding the data folder' (-not (Test-VersionFolder $base $data $app))
    Check 'not a folder that is not there' (-not (Test-VersionFolder (Join-Path $base 'nope') $data $app))

    $old = Join-Path $base 'dilovod-1.2.1'
    New-Package $old '1.2.1'
    Set-Content -LiteralPath (Join-Path $old '.env') 'POSTGRES_PASSWORD=x'
    Check 'not a 1.2.1 folder with .env (the person''s settings)' (-not (Test-VersionFolder $old $data $app))
    $tpl = Join-Path $base 'dilovod-1.2.0'
    New-Package $tpl '1.2.0'
    New-Item -ItemType Directory -Force (Join-Path $tpl 'templates') | Out-Null
    Check 'not a folder with templates' (-not (Test-VersionFolder $tpl $data $app))
    $other = Join-Path $base 'Downloads/dilovod-notes'
    New-Item -ItemType Directory -Force $other | Out-Null
    Set-Content -LiteralPath (Join-Path $other 'start.ps1') 'mine'
    Check 'not any folder with a start.ps1: the whole package is needed' (-not (Test-VersionFolder $other $data $app))

    # install: the package into <data>\program, installers left out, a second install replaces it
    $err = Install-Program $pkg $app $null
    Check 'installed without error' (-not $err)
    Check 'version in the program folder' ((Get-FolderVersion $app) -eq '1.4.2')
    Check 'images copied whole' ((Get-Item -LiteralPath (Join-Path $app 'images/dilovod-api.tar')).Length -eq (Get-Item -LiteralPath (Join-Path $pkg 'images/dilovod-api.tar')).Length)
    Check 'installers are not kept' (-not (Test-Path -LiteralPath (Join-Path $app 'installers')))
    Check 'no .new or .old left' (-not (Test-Path -LiteralPath "$app.new") -and -not (Test-Path -LiteralPath "$app.old"))
    Check 'the program folder itself is never deleted' (-not (Test-VersionFolder $app $data $app))
    $next = Join-Path $base 'Downloads/dilovod-1.4.3'
    New-Package $next '1.4.3'
    Set-Content -LiteralPath (Join-Path $app 'stale.txt') 'from 1.4.2'
    Check 'a newer version replaces it' ((-not (Install-Program $next $app $null)) -and (Get-FolderVersion $app) -eq '1.4.3')
    Check 'nothing of the old program is left' (-not (Test-Path -LiteralPath (Join-Path $app 'stale.txt')))
    $broken = Join-Path $base 'broken'
    New-Item -ItemType Directory -Force (Join-Path $broken 'images') | Out-Null
    Set-Content -LiteralPath (Join-Path $broken 'start.ps1') 'x'
    $err = Install-Program $broken $app $null
    Check 'a broken package is refused' ([bool]$err)
    Check '... and the installed program stays' ((Get-FolderVersion $app) -eq '1.4.3')

    # which old folders go: the known ones and their dilovod* neighbours that pass the test
    $ran = Join-Path $base 'dilovod-1.4.1'
    New-Package $ran '1.4.1'
    $found = @(Get-OldFolders @($next, $ran, '') $data $app | ForEach-Object { Split-Path -Leaf $_ } | Sort-Object)
    Check 'old folders: both known and the 1.4.2 neighbour, none twice' (($found -join ',') -eq 'dilovod-1.4.1,dilovod-1.4.2,dilovod-1.4.3')
    Check '... never the 1.2.1 folder with .env, nor the one with templates' (($found -notcontains 'dilovod-1.2.1') -and ($found -notcontains 'dilovod-1.2.0'))
    Check 'nothing known: nothing found' (@(Get-OldFolders @('', $null) $data $app).Count -eq 0)
} finally {
    Remove-Item -Recurse -Force -LiteralPath $base
}

Write-Output "failed: $failed"
if ($failed) { exit 1 }
