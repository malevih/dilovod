<#
Tests for the panel layout fix (06.11): a label that grew pushes down what is under it, and only that.
Run: pwsh -NoProfile -File deploy/tests/layout.tests.ps1
No Windows: Set-RowsApart works on plain objects with Left, Top, Width, Height.
#>
$ErrorActionPreference = 'Stop'; Set-StrictMode -Version 2
$script = Join-Path $PSScriptRoot '../start.ps1'
$ast = [System.Management.Automation.Language.Parser]::ParseFile((Resolve-Path $script), [ref]$null, [ref]$null)
foreach ($fn in $ast.FindAll({ param($n) $n -is [System.Management.Automation.Language.FunctionDefinitionAst] }, $false)) {
    if ($fn.Name -eq 'Set-RowsApart') { . ([scriptblock]::Create($fn.Extent.Text)) }
}
$failed = 0
function Check([string]$Name, [bool]$Ok) {
    if ($Ok) { Write-Output "ok   $Name" } else { Write-Output "FAIL $Name"; $script:failed++ }
}
function Box([int]$X, [int]$Y, [int]$W, [int]$H) { [pscustomobject]@{ Left = $X; Top = $Y; Width = $W; Height = $H } }

# the «Оновлення» tab: buttons, a hint written as 44 px that needs 66, a heading and buttons under it
$buttons = @((Box 16 96 230 34), (Box 256 96 230 34))
$hint = Box 16 140 750 66            # grew from 44
$heading = Box 16 206 600 24
$reload = @((Box 16 238 230 34), (Box 256 238 230 34))
$all = $buttons + @($hint, $heading) + $reload
Set-RowsApart $all @{ $hint = 44 }
Check 'controls above the hint stay' ($buttons[0].Top -eq 96 -and $buttons[1].Top -eq 96)
Check 'the hint itself stays' ($hint.Top -eq 140)
Check 'the heading keeps its 22 px under the hint' ($heading.Top -eq 140 + 66 + 22)
Check 'buttons under the heading move by as much' ($reload[0].Top -eq 238 + 22 -and $reload[1].Top -eq 238 + 22)

# nothing grew: nothing moves, even where the written layout is tight
$a = Box 16 10 300 30; $b = Box 16 38 300 20
Set-RowsApart @($a, $b) @{}
Check 'no growth, no moves' ($a.Top -eq 10 -and $b.Top -eq 38)

# a control beside the grown label (other columns) does not move
$label = Box 16 100 300 60; $side = Box 470 110 170 34; $under = Box 16 150 300 20
Set-RowsApart @($label, $side, $under) @{ $label = 40 }
Check 'a button beside it stays' ($side.Top -eq 110)
Check 'what is under it moves, with at least the gap' ($under.Top -eq 100 + 60 + 10)

if ($failed) { Write-Output "$failed failed"; exit 1 }
Write-Output 'all passed'
