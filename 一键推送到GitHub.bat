@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo 正在推送本地代码到 https://github.com/xiaoouguo2-png/gxo.git ...
echo 若弹出 GitHub 登录窗口，请点击 "Sign in with your browser" 完成授权。
echo.
git push -u origin main
echo.
if %errorlevel%==0 (
  echo ============================================================
  echo   推送成功！接下来请打开下面 2 个页面完成最后配置：
  echo   1. 添加 Secrets: https://github.com/xiaoouguo2-png/gxo/settings/secrets/actions
  echo   2. 开启 Pages:   https://github.com/xiaoouguo2-png/gxo/settings/pages
  echo ============================================================
) else (
  echo 推送未完成，请截图上述错误信息发给助手排查。
)
pause
