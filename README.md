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
└── .github/workflows/         # build.yml（Docker 镜像） & build-apk.yml（Android APK）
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
- 将 `DongxiuStore.apk` 放入宿主机 `/home/admin/goods-api/data/downloads/DongxiuStore.apk` 后，网页端「云备份」页会自动显示新版安卓 APK 下载按钮。
