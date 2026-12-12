@echo off
cd /d "%~dp0"
echo Syncing Muse AI Auto Allow from GitHub (MdNazmulHV/muse-ai-auto-allow)...
git fetch origin main
git reset --hard origin/main
echo.
echo [DONE] Latest code synced! Now click Reload in the extension popup or brave://extensions.
pause
