<#
The shortcuts, on a real Windows only: WScript.Shell is not anywhere else.
Run: powershell -NoProfile -File deploy/tests/shortcuts.windows.ps1
#>
$ErrorActionPreference = 'Stop'; Set-StrictMode -Version 2
$ast = [System.Management.Automation.Language.Parser]::ParseFile((Resolve-Path (Join-Path $PSScriptRoot '../start.ps1')), [ref]$null, [ref]$null)
foreach ($fn in $ast.FindAll({ param($n) $n -is [System.Management.Automation.Language.FunctionDefinitionAst] }, $false)) {
    if ('New-Shortcuts', 'Update-Shortcuts', 'Get-OurShortcuts', 'Get-PublicUrl', 'Get-PrimaryAddress' -contains $fn.Name) { . ([scriptblock]::Create($fn.Extent.Text)) }
}
foreach ($set in $ast.FindAll({ param($n) $n -is [System.Management.Automation.Language.AssignmentStatementAst] }, $false)) {
    if ('$SiteShortcut', '$PanelShortcut', '$OldShortcuts' -contains $set.Left.Extent.Text) { . ([scriptblock]::Create($set.Extent.Text)) }
}
$script:logged = @()
function Write-SetupLog([string]$Text) { $script:logged += $Text }
$failed = 0
function Check([string]$Name, [bool]$Ok) {
    if ($Ok) { Write-Output "ok   $Name" } else { Write-Output "FAIL $Name"; $script:failed++ }
}
function Get-Names([string]$Folder) { (@(Get-ChildItem -LiteralPath $Folder -File | ForEach-Object { $_.Name } | Sort-Object) -join '|') }

$base = Join-Path ([IO.Path]::GetTempPath()) "dilovod-shortcuts-$(Get-Random)"
$Root = Join-Path $base 'program'; $desk = Join-Path $base 'desk'; $empty = Join-Path $base 'empty'
New-Item -ItemType Directory -Force $Root, $desk, $empty | Out-Null
$IconFile = Join-Path $Root 'dilovod-app.ico'
Copy-Item (Join-Path $PSScriptRoot '../dilovod-app.ico') $IconFile
$settings = @{ SITE_ADDRESS = '10.0.0.5'; HTTPS_PORT = '443' }
$new = 'Діловод — панель керування.lnk|Діловод.url'
try {
    # what the versions before 0.8.2 left, a second «dilovod» made by a browser, and files that are not ours
    Set-Content -LiteralPath (Join-Path $desk 'dilovod.url') "[InternetShortcut]`r`nURL=https://10.0.0.5"
    $shell = New-Object -ComObject WScript.Shell
    foreach ($name in 'old', 'dilovod') { $l = $shell.CreateShortcut((Join-Path $desk "$name.lnk")); $l.TargetPath = 'C:\Windows\notepad.exe'; $l.Save() }
    Move-Item -LiteralPath (Join-Path $desk 'old.lnk') -Destination (Join-Path $desk 'dilovod — панель керування.lnk')
    Set-Content -LiteralPath (Join-Path $desk 'dilovod-notes.txt') 'mine'
    New-Shortcuts $Root $settings
    Check 'program folder' ((Get-Names $Root) -match 'Діловод.url')
    New-Shortcuts $desk $settings
    Check 'desktop' ((Get-Names $desk) -eq "dilovod-notes.txt|$new")
    $lnk = $shell.CreateShortcut((Join-Path $Root 'check.lnk'))
    Write-Output "names: $(Get-Names $desk)"; Write-Output "log: $($script:logged -join ' / ')"
} finally { Remove-Item -Recurse -Force -LiteralPath $base }
Write-Output "failed: $failed"
if ($failed) { exit 1 }
