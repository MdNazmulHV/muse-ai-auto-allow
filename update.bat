@echo off
cd /d "%~dp0"
echo Syncing Muse AI Auto Allow from GitHub (mdnazmulhv-xirus/muse-ai-auto-allow)...
git fetch origin main
git reset --hard origin/main
echo.
echo [DONE] Latest code synced! Now open brave://extensions and click Reload.
pause
