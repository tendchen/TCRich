@echo off
chcp 65001 >nul
echo 正在啟動《台灣大富翁：台味霸主 TCRich》網頁版與區網對戰伺服器...
where node >nul 2>nul
if %errorlevel%==0 (
  start "" http://localhost:8765
  node "%~dp0server.js"
) else (
  echo 未偵測到 Node.js，直接開啟單機網頁版...
  start "" "%~dp0..\app\src\main\assets\web\index.html"
)
