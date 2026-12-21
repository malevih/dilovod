@echo off
rem dilovod: the setup wizard on the first run, the control panel afterwards.
rem PowerShell runs hidden; its windows are the wizard and the panel.
cd /d "%~dp0"
start "" powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "%~dp0start.ps1" %*
