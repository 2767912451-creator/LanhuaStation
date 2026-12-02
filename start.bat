@echo off
chcp 65001 >nul
cd /d "%~dp0"

where node >nul 2>&1
if errorlevel 1 (
    echo [错误] 未检测到 Node.js，请先安装 Node.js 18 或更高版本：https://nodejs.org/
    pause
    exit /b 1
)

node -e "process.exit(parseInt(process.versions.node, 10) >= 18 ? 0 : 1)"
if errorlevel 1 (
    echo [错误] 当前 Node.js 版本过低，需要 18 及以上版本（推荐 20/22/24 LTS）。
    node -v
    pause
    exit /b 1
)

if not exist "node_modules\express" (
    echo 首次运行，正在安装运行依赖（express、xlsx）...
    call npm install --omit=dev
    if errorlevel 1 (
        echo [错误] 依赖安装失败，请检查网络或手动执行 npm install --omit=dev
        pause
        exit /b 1
    )
)

echo 启动兰花小站 (wanglanhua) ... 浏览器将自动打开 http://localhost:3210
start "" /b cmd /c "timeout /t 2 /nobreak >nul & start http://localhost:3210"
node server/index.js

echo.
echo 服务已停止。
pause
