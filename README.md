# 飞书多维表格每周自动同步展示网页（响应式 + PWA）

本项目用于将飞书知识库多维表格（已预置链接节点 `WZpEwKQ81irUr4ktFZ8c5Ua7nQb`、数据表 `tblqxysMtQyoVW4U`）的数据**每周定时自动拉取**，发布为一个可在手机与电脑浏览器直接打开、也可添加到手机桌面的独立展示网页。

- **零服务器费用、免运维**：基于 GitHub Actions 每周定时拉取 + GitHub Pages 静态托管，全程免费。
- **自适应任意表结构**：自动读取飞书多维表格字段元数据与全部记录，支持文本、单选、多选、日期、数字、超链接、人员、附件、公式等类型，不依赖硬编码列名。
- **每周变更追踪**：自动对比上周快照，高亮标记**本周新增**和**本周更新**记录。
- **数据安全保护**：飞书密钥仅存在于 GitHub Secrets，绝不暴露到前端；若配置了 `SITE_ACCESS_CODE`，数据快照会在构建阶段使用 **AES-256-GCM** 加密，访问网页需输入口令后在浏览器本地解密。
- **像 App 一样使用（PWA）**：支持手机“添加到主屏幕”，桌面图标打开、每次每周更新数据无需重新安装。

---

## 一、5 分钟上线步骤

### 第 1 步：在飞书开放平台创建企业自建应用并授权

1. 登录 [飞书开放平台](https://open.feishu.cn/app)，点击 **创建企业自建应用**（例如命名为“多维表格展示同步”）。
2. 进入应用的 **凭证与基础信息**，复制记录：
   - `App ID`
   - `App Secret`
3. 进入 **权限管理**，搜索并勾选以下 **2 个只读权限**（最小权限原则，只需读、不改原表）：
   - `wiki:wiki:readonly`（查看知识库节点，用于将 `/wiki/WZpEwKQ81irUr4ktFZ8c5Ua7nQb` 解析为真实多维表格 `app_token`）
   - `bitable:app:readonly`（查看多维表格结构与记录）
4. 进入 **版本管理与发布**，创建版本并发布（若企业开启审批，需等待管理员同意）。
5. **关键一步（给文档加权限）**：打开你的飞书知识库多维表格页面：
   - 点击右上角 **「···」更多 → 添加文档应用**（或知识库空间设置 → 成员管理），将刚刚创建的自建应用添加为 **可阅读** 权限。

> 若未将应用添加为该知识库/多维表格的协作者，接口会返回 `131006` 或 `1254302` 无权限错误。

---

### 第 2 步：上传到 GitHub 并配置 Secrets（免费自动更新）

1. 将整个 `feishu-bitable-portal` 文件夹推送到一个 GitHub 仓库（如为个人免费版 GitHub，使用 GitHub Pages 需设为 Public 仓库，**强烈建议同时设置第 3 步的 `SITE_ACCESS_CODE` 口令加密**；如使用 GitHub Team/Enterprise 或 Cloudflare Pages / Vercel，则可直接用 Private 私有仓库）。
2. 打开仓库 **Settings → Secrets and variables → Actions → Secrets**，点击 **New repository secret** 新增：
   - `FEISHU_APP_ID`：填入飞书 `App ID`
   - `FEISHU_APP_SECRET`：填入飞书 `App Secret`
   - `SITE_ACCESS_CODE`（**推荐，选填**）：自定义网页访问口令（例如团队内部口令）。填写后，构建生成的 `snapshot.json` 会被加密，公网无法直接读取明文。
3. 打开仓库 **Settings → Pages**：
   - 在 **Build and deployment → Source** 中选择 **GitHub Actions**。
4. 打开仓库 **Actions** 页面，选中 **「每周同步飞书多维表格并发布网页」**，点击 **Run workflow** 手动执行一次首次同步。
5. 等待约 20 秒执行完成后，在 **Settings → Pages** 即可看到正式访问网址（如 `https://你的用户名.github.io/仓库名/`）。此后每周一北京时间 **08:00** 会自动同步并更新网页。

---

## 二、手机添加到桌面（像 App 一样使用）

- **安卓手机（Chrome / Edge / 系统浏览器）**：打开网页后，点击顶部出现的 **「添加到桌面」** 按钮（或浏览器右上角菜单 →「添加到主屏幕 / 安装应用」）。
- **苹果手机（iPhone Safari）**：用 Safari 打开网页 → 点击底部 **分享图标** → 选择 **「添加到主屏幕」**。
- **后续更新**：每周数据更新时，直接点桌面图标打开即为最新数据，**不需要重新安装**。

---

## 三、本地测试与运行

电脑上已安装 Node.js 20+（零第三方依赖，无需 `npm install`）：

```powershell
# 1. 生成示例数据并本地预览
npm run sync:demo
npm run dev
# 浏览器打开 http://127.0.0.1:4173 （或直接双击 启动本地预览.bat）

# 2. 配置真实飞书密钥后本地同步测试
Copy-Item .env.example .env
# 编辑 .env 填入 FEISHU_APP_ID 和 FEISHU_APP_SECRET
npm run sync
npm run dev

# 3. 备用方式：如果你手头有飞书导出的 CSV 文件，也可直接本地导入生成页面
npm run import:csv -- .\导出的数据表.csv
```

---

## 四、自定义展示与调整同步时间

- **调整每周更新时间**：编辑 [.github/workflows/weekly-sync-deploy.yml](.github/workflows/weekly-sync-deploy.yml) 中的 `cron` 表达式（注意 GitHub Actions 使用 UTC 时间，北京时间 = UTC + 8 小时）。例如每周五 18:00（北京时间）为 `0 10 * * 5`。
- **自定义标题、隐藏字段、置顶筛选项**：编辑 [config/display.json](config/display.json)，可指定 `titleField`、`dateField`、`pinnedFilters`、`hiddenFields`、`cardFields`。
- **同步多张数据表**：在 GitHub Actions Variables（或 `.env`）中将 `FEISHU_TABLE_ID` 留空，程序会自动拉取该多维表格下的全部数据表，并在网页顶部自动出现多表切换标签页。
- **未来如需独立安卓 APK**：由于网页已具备完整移动端适配与静态数据接口，后续如需分发 `.apk` 安装包，可直接用 Capacitor 将 `web/` 或线上网址打包为轻量 WebView APK（无需重写界面，数据依然每周自动更新）。
