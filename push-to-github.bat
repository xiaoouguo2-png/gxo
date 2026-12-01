@echo off
cd /d "%~dp0"
echo Pushing feishu-bitable-portal to https://github.com/xiaoouguo2-png/gxo.git ...
echo If a GitHub sign-in window opens, click "Sign in with your browser".
echo.
set GCM_INTERACTIVE=always
"C:\Program Files\Git\cmd\git.exe" push -u origin main
echo.
if %errorlevel%==0 (
  echo SUCCESS! Next steps:
  echo 1. Secrets: https://github.com/xiaoouguo2-png/gxo/settings/secrets/actions
  echo 2. Pages:   https://github.com/xiaoouguo2-png/gxo/settings/pages
  echo 3. Actions: https://github.com/xiaoouguo2-png/gxo/actions
) else (
  echo PUSH FAILED. Please copy or screenshot the error above.
)
echo.
pause
