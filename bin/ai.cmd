@echo off
setlocal
rem The temp of the house: the RAM disk, when the machine has one. The disk of the
rem system is not touched, so a run does not spoil the SSD.
if exist R:\Temp\ (
  set TEMP=R:\Temp
  set TMP=R:\Temp
)
set "NODE_EXE="
for %%I in (node.exe) do set "NODE_EXE=%%~$PATH:I"
if not defined NODE_EXE (
  echo ai: node.exe not found on PATH 1>&2
  exit /b 9009
)
endlocal & "%NODE_EXE%" "%~dp0ai.js" %*
exit /b %ERRORLEVEL%
