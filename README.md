# 在线联机三国杀（Sanguosha Online V1）

Web 端（PC + 手机横屏）在线联机三国杀，采用前后端一体化 Node.js + WebSocket 单服务架构，支持 **1v1 单将快速对决**、**军争篇完整牌堆（~160 张）**、**18 名手杀高爆明星混搭武将**、**实用规则启发式 AI / 超时托管** 及 **本地自定义立绘/配音自动覆盖**。

## 工程结构（pnpm workspaces）

```text
├── assets/custom/        # 运行时外部自定义立绘与语音目录（热放自动生效）
├── packages/
│   ├── shared/           # @sgs/shared  前后端共享类型、协议、卡牌与武将元数据
│   ├── engine/           # @sgs/engine  纯 TypeScript 规则引擎 + 军争牌堆 + 18武将 + AI
│   ├── server/           # @sgs/server  Express + ws 一体化服务端（SPA + WS + 房间 + 托管）
│   └── client/           # @sgs/client  React 19 + Vite + Tailwind CSS + Zustand 横屏牌桌
├── Dockerfile            # 多阶段单镜像构建
└── render.yaml           # Render 一键上云配置
```

## 本地开发

环境要求：Node.js >= 20、pnpm（已通过 Corepack 激活 `pnpm@12.31.0`）。

```bash
# 1. 安装依赖
pnpm install

# 2. 启动开发模式（并发监听 shared / engine / server:3000 / client:5173）
pnpm dev

# 浏览器访问 http://localhost:5173
# 开发模式下 Vite 自动代理 /ws、/assets、/healthz 到 http://localhost:3000
```

## 构建、类型检查与测试

```bash
# 全量构建（依次编译 shared -> engine -> server -> client）
pnpm build

# 类型检查
pnpm typecheck

# 运行引擎规则与 AI 压测（Vitest）
pnpm test

# 以生产模式运行单进程服务（http://localhost:3000 同时托管前端 SPA 与 WS）
pnpm start
```

## 自定义立绘、卡牌原图与配音覆盖（无需改代码）

服务端启动时会自动扫描 `assets/custom/` 并通过 `GET /assets/manifest.json` 暴露可用资源清单，前端优先加载自定义素材，未提供时自动回退到内置国风立绘、41 张手杀水墨矢量卡牌图标与 Web Audio 合成音效。

- **无名杀素材一键导入**：双击项目根目录的 `导入无名杀素材.bat`，拖入本机无名杀根目录即可自动批量映射导入 18 武将原皮、43 卡牌原图与阵亡语音（刷新浏览器即刻生效）。
- **自定义武将立绘**：`assets/custom/generals/<generalId>.(webp|png|jpg)`，完整 18 武将 ID 对照表见 `assets/custom/generals/README.txt`。
- **自定义卡牌原图**：`assets/custom/cards/<cardName>.(webp|png|jpg)`（含 `sha_fire`/`sha_thunder`），完整列表见 `assets/custom/cards/README.txt`。
- **自定义技能/阵亡配音**：`assets/custom/audio/<generalId>_<skillId>_1.(mp3|ogg|wav)` 或 `<generalId>_die.(mp3|ogg|wav)`，详细命名规范见 `assets/custom/audio/README.txt`。

## 一键启动与远程联机（Windows）

双击根目录的 `启动三国杀.bat`（或桌面快捷方式「在线联机三国杀」）：
- **按 `1`（默认）**：本地 / 同 Wi-Fi 局域网启动（自动打开 `http://localhost:3000`）。
- **按 `2`**：一键公网穿透开黑（自动检测/下载 Cloudflare 便携版 `cloudflared.exe` → 建立免费 HTTPS 隧道 → 自动复制 `https://*.trycloudflare.com` 公网地址并弹出浏览器，在房间里复制邀请链接发给远程好友即可）。

## 一键部署（Docker / Render）

### Docker 本地/云服务器部署

```bash
docker build -t sanguosha-online .
docker run -d -p 3000:3000 --name sgs sanguosha-online
```

如需挂载外部自定义素材目录：

```bash
docker run -d -p 3000:3000 -v /path/to/custom:/app/assets/custom --name sgs sanguosha-online
```

### Render / Zeabur / Railway 部署（手机免开电脑联机 + PWA 全屏 APP）

1. 在项目根目录初始化 Git 并推送到 GitHub（当前目录默认未初始化 Git）：
   ```bash
   git init
   git add .
   git commit -m "Sanguosha Online V1"
   git remote add origin <你的 GitHub 仓库地址>
   git push -u origin main
   ```
2. 在 [Render](https://render.com) 选择 **New Blueprint**，指向仓库根目录的 `render.yaml`（或在 Zeabur / Railway 中直接识别 `Dockerfile`）。`render.yaml` 已预设新加坡区域（`region: singapore`）、免费档及 `/healthz` 健康检查。
3. 部署完成后你会得到一个 `https://...` 永久公网地址（**电脑关机也能随时玩**）：
   - **Android Chrome / Edge**：打开链接 → 菜单 → **「安装应用」/「添加到主屏幕」**，即成全屏横屏 APP 图标。
   - **iPhone Safari**：打开链接 → 分享按钮 → **「添加到主屏幕」**，即成全屏横屏桌面图标（已适配灵动岛与底部小白条安全区）。
4. *(小提示：Render 免费实例闲置约 15 分钟会休眠，首开冷启动约 15~50 秒；连上后 WebSocket 内置 25 秒心跳保活。)*
