@echo off
rem ------------------------------------------------------------------
rem  R&D QueenPin - installer for Windows
rem  Double-click this file. It checks Node.js, installs the app's
rem  components, builds the app and offers to start it.
rem  Run it again after unzipping a new version to update.
rem  It never touches the "data" folder, where your database lives.
rem ------------------------------------------------------------------
setlocal
title R^&D QueenPin - install

rem Work in the folder this file is in, however it was started.
cd /d "%~dp0"

echo.
echo  R^&D QueenPin - installation
echo  ===========================
echo.

if not exist "package.json" goto :wrong_folder

rem A live database in a synced folder risks locks and corruption.
set "HERE=%~dp0"
if not "%HERE:OneDrive=%"=="%HERE%" goto :onedrive

:check_node
echo  [1/3] Checking Node.js...
set "NODE_MAJOR="
for /f "tokens=1 delims=v." %%a in ('node --version 2^>nul') do set "NODE_MAJOR=%%a"
if not defined NODE_MAJOR goto :no_node
if %NODE_MAJOR% LSS 24 goto :old_node
echo        Found version %NODE_MAJOR%. Good.
echo.

echo  [2/3] Installing components. This takes a minute or two...
echo.
call npm ci --include=dev --no-audit --no-fund
if not "%errorlevel%"=="0" goto :install_failed
echo.

echo  [3/3] Building the app. This takes about a minute...
echo.
call npm run build
if not "%errorlevel%"=="0" goto :build_failed

echo.
echo  ===========================
echo  Installation complete.
echo.
echo  To start the app later, double-click start.bat in this folder.
echo.
set "ANSWER=N"
set /p "ANSWER=Start R&D QueenPin now? Type Y or N, then press Enter: "
if /i not "%ANSWER:~0,1%"=="Y" goto :done

endlocal
call "%~dp0start.bat"
exit /b %errorlevel%

:done
endlocal
exit /b 0

rem ---------------------------- Problems ----------------------------

:onedrive
echo  WARNING: this folder is inside OneDrive.
echo  Your database would be synced while in use, which can damage it,
echo  and your data would leave this computer.
echo  It is safer to move the folder out of OneDrive first, for example to
echo      %USERPROFILE%\RnD_QueenPin
echo.
set "ANSWER=N"
set /p "ANSWER=Install here anyway? Type Y or N, then press Enter: "
if /i not "%ANSWER:~0,1%"=="Y" goto :failed
echo.
goto :check_node

:wrong_folder
echo  The app's files are not next to this installer.
echo  If you opened it from inside the ZIP, right-click the ZIP, choose
echo  "Extract All", then run install.bat from the extracted folder.
goto :failed

:no_node
echo.
echo  Node.js is not installed, or Windows cannot find it yet.
goto :get_node

:old_node
echo.
echo  Node.js %NODE_MAJOR% is too old. Version 24 or later is needed.

:get_node
echo  The download page will open. Get the LTS version, install it with
echo  the default options, then run install.bat again.
echo  If you have only just installed it, restart the computer first.
echo.
pause
start "" "https://nodejs.org/"
exit /b 1

:install_failed
echo.
echo  Installing the components failed. Please check that:
echo    - you are connected to the internet
echo    - R^&D QueenPin is not already running in another window
echo  Then run install.bat again. The message above says what went wrong.
goto :failed

:build_failed
echo.
echo  Building the app failed. The message above says what went wrong.
echo  See Troubleshooting in README.md.

:failed
echo.
echo  Installation did not finish. Your data folder was not changed.
echo.
pause
exit /b 1
