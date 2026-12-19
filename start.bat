@echo off
rem ------------------------------------------------------------------
rem  R&D QueenPin - start the app on Windows
rem  Double-click this file. It starts the app and opens your browser
rem  when the app is ready. Keep the window open while you use the app.
rem ------------------------------------------------------------------
setlocal
title R^&D QueenPin

rem Work in the folder this file is in, however it was started.
cd /d "%~dp0"

if not exist "package.json" goto :wrong_folder
if not exist "node_modules\" goto :not_installed
if not exist ".next\BUILD_ID" goto :not_installed

echo.
echo  Starting R^&D QueenPin. Your browser will open when it is ready.
echo  If it does not, open http://127.0.0.1:3000 yourself.
echo  Keep this window open while you use the app. Press Ctrl+C to stop.
echo.
rem A small helper window waits until the app answers, then opens the browser.
rem It asks for /about, which records nothing, rather than the dashboard.
start "R&D QueenPin - waiting" /min cmd /c "curl -s -o nul --noproxy 127.0.0.1 --retry 120 --retry-delay 1 --retry-connrefused http://127.0.0.1:3000/about && start http://127.0.0.1:3000"
call npm start
if not "%errorlevel%"=="0" goto :start_failed
endlocal
exit /b 0

:wrong_folder
echo  The app's files are not next to this file.
echo  If you opened it from inside the ZIP, right-click the ZIP, choose
echo  "Extract All", then run start.bat from the extracted folder.
goto :failed

:not_installed
echo  The app is not installed in this folder yet.
echo  Double-click install.bat first.
goto :failed

:start_failed
echo.
echo  The app stopped with an error. The message above says what went wrong.
echo  If the port is already in use, the app is probably already running
echo  in another window. See Troubleshooting in README.md.
goto :failed

:failed
echo.
pause
exit /b 1
