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
    if ('$SiteShortcut', '$PanelShortcut' -contains $set.Left.Extent.Text) { . ([scriptblock]::Create($set.Extent.Text)) }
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
$new = 'Діловод — панель керування.lnk|Діловод.lnk'
try {
    # what the versions before 0.8.2 left, a second «dilovod» made by a browser, and files that are not ours
    Set-Content -LiteralPath (Join-Path $desk 'dilovod.url') "[InternetShortcut]`r`nURL=https://10.0.0.5"
    $shell = New-Object -ComObject WScript.Shell
    foreach ($name in 'old', 'dilovod') { $l = $shell.CreateShortcut((Join-Path $desk "$name.lnk")); $l.TargetPath = 'C:\Windows\notepad.exe'; $l.Save() }
    Move-Item -LiteralPath (Join-Path $desk 'old.lnk') -Destination (Join-Path $desk 'dilovod — панель керування.lnk')
    Set-Content -LiteralPath (Join-Path $desk 'dilovod-notes.txt') 'mine'
    Set-Content -LiteralPath (Join-Path $desk 'Діловод.url') "[InternetShortcut]`r`nURL=https://10.0.0.5"
    Update-Shortcuts $settings @($Root) @($desk, $empty, (Join-Path $base 'nope'))
    Check 'program folder has both' ((Get-Names $Root) -eq "dilovod-app.ico|$new")
    Check 'desktop: the old ones are replaced, other files stay' ((Get-Names $desk) -eq "dilovod-notes.txt|$new")
    Check 'a desktop without ours stays empty' ((Get-Names $empty) -eq '')
    Copy-Item -LiteralPath (Join-Path $desk 'Діловод.lnk') -Destination (Join-Path $base 'read.lnk')  # read back under a Latin name
    $read = $shell.CreateShortcut((Join-Path $base 'read.lnk'))
    Check 'the site shortcut opens the address' ($read.TargetPath -like '*explorer.exe' -and $read.Arguments -eq '"https://10.0.0.5"')
    $path = Join-Path $base 'panel.lnk'
    Copy-Item -LiteralPath (Join-Path $desk 'Діловод — панель керування.lnk') -Destination $path
    Check 'the panel shortcut without dilovod.exe: start.cmd' ($shell.CreateShortcut($path).TargetPath -like '*start.cmd')
    Set-Content -LiteralPath (Join-Path $Root 'dilovod.exe') 'x'
    New-Shortcuts $desk $settings
    Copy-Item -LiteralPath (Join-Path $desk 'Діловод — панель керування.lnk') -Destination $path -Force
    Check '... and with it: dilovod.exe' ($shell.CreateShortcut($path).TargetPath -like '*dilovod.exe')
    Remove-Item -LiteralPath (Join-Path $Root 'dilovod.exe')
    Check 'with our icon' ($read.IconLocation -like '*dilovod-app.ico,0')
    Update-Shortcuts $settings @((Join-Path $base 'nope'), $desk)
    Check 'a folder that fails is logged and does not stop the next' (($script:logged -join ' ') -match 'nope' -and $script:logged[-1] -match 'оновлено')
} finally { Write-Output "log: $($script:logged -join " | ")"; Remove-Item -Recurse -Force -LiteralPath $base }
Write-Output "failed: $failed"
if ($failed) { exit 1 }
