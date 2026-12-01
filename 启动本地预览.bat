@echo off
chcp 65001 >nul
cd /d "%~dp0"
if not exist "web\data\snapshot.json" (
  echo 未检测到数据快照，先生成示例数据用于本地预览...
  node scripts/sync-feishu.mjs --demo
)
echo 正在启动本地预览服务（http://127.0.0.1:4173）...
start "" "http://127.0.0.1:4173"
node scripts/dev-server.mjs
pause
