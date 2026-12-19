@echo off
setlocal
set "GAME=%~dp0OVERPACKED HERO.exe"
powershell -NoProfile -ExecutionPolicy Bypass -Command "$ws=New-Object -ComObject WScript.Shell; $lnk=Join-Path ([Environment]::GetFolderPath('Desktop')) 'OVERPACKED HERO.lnk'; $sc=$ws.CreateShortcut($lnk); $sc.TargetPath='%GAME%'; $sc.WorkingDirectory='%~dp0'; $sc.IconLocation='%GAME%,0'; $sc.Description='OVERPACKED HERO'; $sc.Save(); Write-Host 'Desktop shortcut created:' $lnk"
pause
