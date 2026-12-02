# 兰花小站（wanglanhua）

AI 互动剧本平台：支持**电脑 + 手机浏览器自适应访问**、**多账号存档隔离**与**剧本源码防剧透/防导出保护**，调用自己的 AI 接口即可畅玩。

## 启动方式

### Linux / macOS
```bash
./start.sh
```

### Windows
直接双击根目录的 `start.bat`（自动检查 Node.js 18+、安装依赖并打开浏览器）。

启动后终端会打印：
- **本机访问**：`http://localhost:3210`
- **局域网访问（同 Wi-Fi 手机/电脑直接打开）**：`http://<你的局域网IP>:3210`

## 让公网手机/朋友也能访问（变成公网网页）

任意一种方式即可把服务放到公网网页上：

1. **零配置内网穿透（推荐，电脑开机即用）**：
   使用 [Cloudflare Tunnel](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/)（免费无需公网 IP）：
   ```bash
   cloudflared tunnel --url http://localhost:3210
   ```
   终端会生成一条 `https://xxxx.trycloudflare.com` 网址，手机、电脑任何网络都能直接打开。

2. **Docker 部署到云服务器 / PaaS（24 小时在线）**：
   项目已内置 `Dockerfile`，支持直接部署到 VPS、Zeabur、Railway、Fly.io 等平台（注意挂载 `/app/data` 目录以持久化剧本、账号与存档）：
   ```bash
   docker build -t wanglanhua .
   docker run -d -p 3210:3210 -v $(pwd)/data:/app/data --name wanglanhua wanglanhua
   ```

## 多账号与剧本隐私规则

- **首次注册成为管理员**：第一个注册的账号自动获得 `admin` 身份，可管理此前本地导入的剧本及「共享默认 AI」开关。
- **剧本隐私与防导出保护**：
  - 只有**剧本作者本人**可以在「创作剧本」中查看完整世界设定、编辑表格或**导出 Excel**。
  - 其他玩家可以在剧本大厅浏览、开启自己的世界线游玩，但无法进入编辑页、无法导出 Excel，且接口层自动脱敏（剥离世界背景、隐藏实体/规则、开局后果、未解锁图鉴与未触发剧情点，防剧透、防扒库）。
- **存档与设置隔离**：每位玩家的当前世界线、快照存档与个人 AI 设置均按账号独立保存。管理员可在「设置 → 共享默认 AI」开启允许访客使用默认接口推演（Key 绝不会回传给前端）。

## 接入你的 AI

右上角登录 →「设置」→「AI 推演」：

1. 推演模式切到 **API**
2. 接口地址 baseURL（OpenAI 兼容协议）：
   - Gemini：`https://generativelanguage.googleapis.com/v1beta/openai`
   - DeepSeek：`https://api.deepseek.com`
   - Kimi / GLM / 中转站同理
3. 填 API Key 和模型名，点「测试连通」→ 保存

## 数据目录

- 剧本：`data/scripts/*.json`
- 用户账号：`data/users.json`
- 世界线存档：`data/saves/<用户id>/<剧本id>/`
- 设置：`data/settings.json`（站点默认/管理员）与 `data/user-settings/<用户id>.json`

## 开发模式

```bash
./start.sh                    # 后端 :3210
npm run dev:front             # Vite 热更新 :5173（代理 /api 到 3210）
npm run build                 # 构建前端到 dist/
```
