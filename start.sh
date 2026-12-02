#!/bin/bash
# 兰花小站 (wanglanhua) 启动脚本
cd "$(dirname "$0")"
export PATH="$HOME/.nvm/versions/node/v24.21.0/bin:$PATH"
echo "启动兰花小站 (wanglanhua) …  浏览器访问 http://localhost:3210"
node server/index.js
