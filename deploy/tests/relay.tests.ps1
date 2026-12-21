<#
Tests of the relay part of start.ps1 (1.6.3, ADR-0035): what the task «dilovod relay» runs, the
firewall script, which Docker ports count as dilovod's public ones.
Run: pwsh -NoProfile -File deploy/tests/relay.tests.ps1
No Windows and no Docker: only the named functions are loaded from start.ps1.
#>
$ErrorActionPreference = 'Stop'; Set-StrictMode -Version 2
$script = Join-Path $PSScriptRoot '../start.ps1'
$ast = [System.Management.Automation.Language.Parser]::ParseFile((Resolve-Path $script), [ref]$null, [ref]$null)
$wanted = 'Get-RelayArgs', 'Get-FirewallScript', 'Get-OurPorts'
foreach ($fn in $ast.FindAll({ param($n) $n -is [System.Management.Automation.Language.FunctionDefinitionAst] }, $false)) {
    if ($wanted -contains $fn.Name) { . ([scriptblock]::Create($fn.Extent.Text)) }
}
# the same values as start.ps1 (compose.yaml publishes these on 127.0.0.1)
$RelayInner = @{ 'HTTPS_PORT' = 18443; 'HTTP_PORT' = 18080; 'CERT_PORT' = 18088 }
$failed = 0
function Check([string]$Name, [bool]$Ok) {
    if ($Ok) { Write-Output "ok   $Name" } else { Write-Output "FAIL $Name"; $script:failed++ }
}

# the inner ports are the ones compose.yaml publishes, and start.ps1 says the same
$compose = Get-Content -Raw (Join-Path $PSScriptRoot '../compose.yaml')
foreach ($key in @($RelayInner.Keys)) {
    $inner = 'INNER_' + $key
    $line = '127.0.0.1:${' + $inner + ':-' + $RelayInner[$key] + '}'
    Check "compose publishes $inner on 127.0.0.1:$($RelayInner[$key])" $compose.Contains($line)
}
$startText = Get-Content -Raw $script
Check 'start.ps1 has the same inner ports' $startText.Contains("`$RelayInner = @{ 'HTTPS_PORT' = 18443; 'HTTP_PORT' = 18080; 'CERT_PORT' = 18088 }")

# the task: public ports of .env -> 127.0.0.1, the log in the data folder (quoted: spaces)
$a = Get-RelayArgs @{ 'HTTPS_PORT' = '443'; 'HTTP_PORT' = '80'; 'CERT_PORT' = '8080' } 'C:\dilovod data\logs\relay.log'
Check 'routes 443/80/8080, log quoted' ($a -eq '-route :443=127.0.0.1:18443 -route :80=127.0.0.1:18080 -route :8080=127.0.0.1:18088 -log "C:\dilovod data\logs\relay.log"')
$a = Get-RelayArgs @{ 'HTTPS_PORT' = '8443'; 'HTTP_PORT' = '8081'; 'CERT_PORT' = '8088' } 'x.log'
Check '8443 when 443 was taken' $a.StartsWith('-route :8443=127.0.0.1:18443 -route :8081=127.0.0.1:18080 -route :8088=127.0.0.1:18088 ')
$a = Get-RelayArgs @{ 'HTTPS_PORT' = '443; calc'; 'HTTP_PORT' = '' } 'x.log'
Check 'not a number or empty: the default port, nothing else' $a.StartsWith('-route :443=127.0.0.1:18443 -route :80=127.0.0.1:18080 -route :8080=127.0.0.1:18088 ')

# firewall: every rule of the relay goes, then one allowing rule; a quote in the path stays a quote
$f = Get-FirewallScript "D:\it's\relay\dilovod-relay.exe"
Check 'removes the old rules of the program first' $f.StartsWith("Get-NetFirewallApplicationFilter -Program 'D:\it''s\relay\dilovod-relay.exe' -ErrorAction SilentlyContinue | Get-NetFirewallRule | Remove-NetFirewallRule; ")
Check 'then allows it' $f.Contains("New-NetFirewallRule -DisplayName 'dilovod relay' -Direction Inbound -Action Allow -Program 'D:\it''s\relay\dilovod-relay.exe' -Profile Any")
$tokens = $null; $errors = $null
[void][System.Management.Automation.Language.Parser]::ParseInput($f, [ref]$tokens, [ref]$errors)
Check 'the firewall script parses' ($errors.Count -eq 0)

# Docker's ports: 127.0.0.1 ones are the relay's inner side, not dilovod's public ports
function Invoke-Docker { return @{ Code = 0; Text = $script:DockerPorts } }
function Get-OtherFolder { return $null }
$script:DockerPorts = '0.0.0.0:8443->443/tcp, [::]:8443->443/tcp, 0.0.0.0:8081->80/tcp, 0.0.0.0:8080->8080/tcp'
$p = Get-OurPorts
Check 'before 1.6.3: public ports from Docker' (($p['HTTPS_PORT'] -eq 8443) -and ($p['HTTP_PORT'] -eq 8081) -and ($p['CERT_PORT'] -eq 8080))
$script:DockerPorts = '127.0.0.1:18443->443/tcp, 127.0.0.1:18080->80/tcp, 127.0.0.1:18088->8080/tcp'
Check 'since 1.6.3: inner ports are not taken for public ones' ((Get-OurPorts).Count -eq 0)

Write-Output "failed: $failed"
if ($failed) { exit 1 }
