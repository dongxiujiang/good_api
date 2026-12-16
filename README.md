# 东秀商品管理系统 v2.0（Web + Android + 兼容后端）

基于原 `good_api` 后端升级构建的新版 **网页端 + 原生 Android 客户端（Vue 3 + Vite + Capacitor）**，**100% 保留原有 `/api/*` 备份接口与 `/home/admin/goods-api/data/backups/` 旧数据源及图片**，旧版 App 仍可无缝继续使用。

## 核心功能

- **100% 兼容旧数据源**：直接读取、管理服务器已有历史备份（如 `130`、`131`、`133`、`135`）与全部原图，绝不覆盖或丢失旧图片。
- **双模同步**：
  - **网页端（`https://dongxiu.fun`）**：打开即自动加载默认云端工作库，支持在线切换任意备份、增删改查自动保存、宽屏表格/卡片双视图、USB 扫码枪录入、Excel/CSV 导出。
  - **安卓端（`DongxiuStore.apk`）**：IndexedDB 离线优先存储，支持原生相机拍照压缩上传、摄像头连续扫码收银、一键同步/离线缓存图文，断网也能正常查价收银。
- **完整还原与升级**：
  - 商品管理（名称、条码查重、售价、进价、利润/毛利率自动计算、库存、自定义属性、拍照与图名规范）；修复进价为 0 时毛利率显示 `NaN` 的旧问题；
  - 分类管理（新增、删除、上下排序）与按分类批量删除、批量重算毛利率；
  - 收银结算（连续扫码购物车、单价临时修改、数量增减、可选结算自动扣减库存、当日营业额/毛利统计与历史收银流水）；
  - 云备份管理（多备份切换/合并/上传/删除，删除密码由后端环境变量 `DELETE_PASSWORD` 校验，默认兼容 `dongxiu`）。

## 目录结构

```text
good_api/
├── server.js                  # Express 5 后端（兼容旧 /api/* + 托管网页 public/ + 流水 & APK 下载）
├── Dockerfile                 # 多阶段构建：自动编译 web/ 并打包进运行镜像
├── docker-compose.yml         # 容器编排（挂载 /home/admin/goods-api/data:/app/data）
├── nginx/                     # Nginx 反代配置（/api/ 与 / 均转发至 127.0.0.1:8080）
├── web/                       # Vue 3 + Vite 前端源码 & Capacitor Android 工程
│   ├── src/                   # 页面与组件（GoodsView / AddEditView / SettlementView / BackupView）
│   └── android/               # 原生 Android 工程（包名 fun.dongxiu.store）
├── bundled-apk/               # CI 构建阶段暂存最新 APK（打入镜像 /app/bundled/，不提交 .apk）
└── .github/workflows/         # build.yml（自动检测变更 + 联动打包 APK 与 Docker 镜像） & build-apk.yml
```

## 本地开发与构建

```powershell
# 1. 启动后端
node server.js

# 2. 启动前端开发服务器（自动代理 /api 到 127.0.0.1:8080）
cd web
npm install
npm run dev

# 3. 构建生产网页并同步到 Android
npm run build
npx cap sync android

# 4. 编译 Android APK（需 JDK 21 + Android SDK 36）
cd android
.\gradlew.bat assembleDebug --no-daemon
```

## 线上部署与更新

- 容器数据卷固定挂载 `/home/admin/goods-api/data:/app/data`，更新镜像或重启容器**不会影响任何旧备份数据与图片**。
- 拉取并重启最新镜像即可自动同步官网下载页的 APK（无需手动拷贝 APK）：
  ```bash
  docker compose pull && docker compose up -d
  ```
- 容器启动时，`server.js` 会自动比对镜像内置 `/app/bundled/DongxiuStore.apk` 与挂载卷 `/app/data/downloads/DongxiuStore.apk` 的 SHA-256，有更新时自动原子覆盖（同步更新 `apk-meta.json`，绝不触碰 `backups/` 与 `merchants/`）。

### QQ 邮箱验证码配置（注册 / 找回密码 / 改密 / 换绑邮箱）

系统仅保留**邮箱注册**，登录同时支持**邮箱 / 手机号 / 用户名**；主账号 `dongxiu` 启动时自动绑定邮箱 `1289227619@qq.com`，发信邮箱默认也为 `1289227619@qq.com`。

在服务器 `docker-compose.yml` 同级目录创建 `.env`（参考 `.env.example`）：

```env
SMTP_HOST=smtp.qq.com
SMTP_PORT=465
SMTP_SECURE=true
SMTP_USER=1289227619@qq.com
SMTP_PASS=你的QQ邮箱16位授权码
SMTP_FROM=东秀商品管理 <1289227619@qq.com>
```

> 获取 QQ 邮箱授权码：登录网页版 QQ 邮箱 -> `设置` -> `账号` -> `POP3/IMAP/SMTP/Exchange/CardDAV/CalDAV服务` -> 开启 `POP3/SMTP服务` 生成 16 位授权码。未配置 `SMTP_PASS` 时自动进入本地演示验证码模式；配置好后重启容器（`docker compose up -d`）即发送真实邮件验证码。

## 自动 CI 打包与 APK 更新

### 1. 触发与更新流程

- **修改前端 / 安卓代码（`web/**`）或工作流文件并 `git push origin main`**：
  1. `.github/workflows/build.yml` 自动检测到变更并调用 `build-apk.yml` 编译新版 `DongxiuStore.apk` 与 `apk-meta.json`。
  2. 自动创建或覆盖更新 GitHub Release 的固定 `latest` 标签（同时支持推送 `v*` 标签或手动 `workflow_dispatch` 发版）：
     - 最新 APK 永久直链：`https://github.com/dongxiujiang/good_api/releases/download/latest/DongxiuStore.apk`
     - Release 页面：`https://github.com/dongxiujiang/good_api/releases/tag/latest`
  3. 自动将新版 APK 打入 Docker 镜像 `ghcr.io/dongxiujiang/good-api:latest` 的 `/app/bundled/` 目录。
- **仅修改后端 / 文档（未改动 `web/**`）并推送 `main`**：
  - 自动跳过 Gradle 打包，直接复用 GitHub Release `latest` 中的 `DongxiuStore.apk` 打入最新 Docker 镜像。
- **注意事项**：修改 `web/public/` 静态资源（如 `logo.png`）需保留在 Git 跟踪中；`.gitignore` 使用 `/public/` 仅忽略根目录构建产物。

### 2. 升级为正式签名 Release APK（可选）

未配置签名密钥时，CI 默认使用 `assembleDebug` 零配置打包（注意：每次 CI Runner 生成的 debug 签名不同，手机端若已安装旧版需先卸载再安装）。

如需启用正式签名（支持手机端直接覆盖升级），在 GitHub 仓库 `Settings -> Secrets and variables -> Actions` 中添加以下 4 个 Secrets，无需修改任何代码，下次 CI 会自动切换为 `assembleRelease`：

| Secret 名称 | 说明 |
| --- | --- |
| `ANDROID_KEYSTORE_BASE64` | `.jks` / `.keystore` 证书文件的 Base64 编码内容 |
| `ANDROID_KEYSTORE_PASSWORD` | Keystore 密码 |
| `ANDROID_KEY_ALIAS` | Key 别名 |
| `ANDROID_KEY_PASSWORD` | Key 密码 |

生成 Base64 示例（PowerShell）：

```powershell
[Convert]::ToBase64String([IO.File]::ReadAllBytes("release.keystore")) | Set-Clipboard
```
