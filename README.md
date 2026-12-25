# Node Factory V1.0

基于 `Node-Factory-V1.0-Delivery` 设计与资源交付包实现的浏览器端 2D 无限画布工业自动化游戏。项目已从空目录搭建为可运行、可测试的完整 V1 实现，原始设计文档、高保真 UI 参考稿与原创像素素材已纳入仓库。

## 已实现内容

### 玩法与模拟
- 12 类矿产、23 个永久固定聚合矿区节点、59 个虚拟矿脉数据；普通/稀有/罕见矿种各 2 个独立矿区，史诗矿种 1 个矿区。矿区布局由账号首次进入时生成的服务端随机 seed 生成（`v2-grouped-belt`）：左侧资源带扩大为 3×4 个矿石类别片区，同一矿种的 A/B 矿区集中在同一片区内、位置错落不要求整齐排列；永久绑定且不提供玩家侧重开、换图、种子输入或地图重置。
- 4 种可建造建筑（采矿机、冶炼炉、组装机、仓库）与 19 项配方（冶炼 9 项、组装 10 项）。
- 每个建筑节点默认**左侧全部是输入端口、右侧全部是输出端口**，同一侧的端口沿整条边均匀分布；输入/输出使用不同颜色的连接点（冷色输入、暖色输出）。**资源矿区例外：上/右/下/左四个方向各有一个矿石输出连接点**，任意方向都可连接采矿机绑定同一矿区。采矿机保留 1 个矿区绑定输入（遵循一机一矿区规则）+ 2 个独立输出口；冶炼炉/组装机的每种原料 2 个独立输入口、每种产物 2 个独立输出口；仓库 4 个通用输入口 + 4 个通用输出口。同一物品的多个独立端口共享该物品的输入/输出缓存，但可分别接线。
- 仓库为**混合存储**：不需要选择仓储物料，可同时存放多种物品并共享 1000 件总容量；通用管道会按下游实际需求自动从仓库取用对应物品。
- 独立 TypeScript 数值模拟引擎：固定 1 秒 tick、1×/2×/暂停、采矿固定点累计（不丢小数产量）、共享矿区公平配额、无环图连接校验、公平分流/合流、输入/输出 60 件缓存、输出预留、批次进度、混合仓库共享容量与保守接收预算。
- 最近 60 tick 的滚动统计：各物品实际产量、设备实际/理论产量、连线吞吐量，并显示观察期（不足 60 秒不伪装为长期稳态）。
- 暂停、后台标签页自动暂停且不做离线收益/追赶补帧；切换 1×/2× 只改变 tick 频率，不改变每 tick 规则。
- 3 组工作动画（采矿机、冶炼炉、组装机）按实际生产状态播放精灵条；仓库始终使用批准静态图标，不请求动画资源；遵循 `prefers-reduced-motion`，低缩放和离屏时不渲染次要细节/动画，但生产逻辑不受影响。管道实际有流量时，管内有沿输送方向移动的亮色物品流；暂停/无流量时静止，动画不参与 tick 和生产计算。

### 画布与界面
- React Flow（`@xyflow/react`）无限画布：自绘节点/多端口/管道、20×20 网格吸附、滚轮缩放、拖拽平移、Shift 框选、圆角直角管道、悬浮/选中流量标签、选中节点时高亮关联管道并弱化其余线路；管道不显示方向箭头，运输方向由运行时流动动画表达。
- 节点之间的连接线绘制为管道样式（暗色管壁、金属外缘、内流道）；运行时按最近实际流量播放管内物品流动动画（混合物料管道带“混合”标记）。
- 左侧建筑工具栏支持点击后在画布放置，也支持直接拖放；Esc 退出建造模式；快捷键 1–4 选择建筑。
- UI 功能图标统一使用 **Lucide React**（`lucide-react`），通过 `src/components/Icon.tsx` 统一默认尺寸、描边与 `currentColor`；关闭、运行/暂停、保存、统计、属性、删除、反转、搜索、提示、密码显隐等均由 Lucide 图标承担。矿石/建筑像素美术仍走 `asset-map.json`，产品物品无正式图片时继续使用注册表符号。
- 右侧抽屉：**只有右键建筑/矿区 → 属性才打开**；左侧单击只选中和框选/高亮，不自动打开抽屉。抽屉展示状态、实际/理论产量、近 60 秒产量、配方、批次进度、输入/输出库存、混合仓库各物品库存、矿区供应上限与虚拟矿脉数量；关闭不影响生产。
- 节点右上角悬停操作：鼠标移入节点时在**右上角显示“反转方向”图标**，鼠标移出后隐藏。该图标只做**该节点端口的左右镜像**（输入/输出口换边），不反转管道或整条生产线的物流方向，也不翻转建筑图标；已有连线自动重路由且无需重连，反转状态随云端存档保存。
- 节点右键菜单：建筑提供“属性 / 删除”，固定矿区只提供“属性”并提示不可删除；点击“属性”打开右侧抽屉，点击“删除”进入现有删除确认；点击空白或 Esc 关闭菜单。
- 配方选择浮层：按设备类型过滤、搜索、当前项高亮；切换配方/矿区绑定/删除建筑或连线前显示影响清单并二次确认；取消不改变任何状态。仓库不再有物料选择界面。
- 顶部控制栏：运行/暂停、1×/2×、云端状态（尚未保存/待同步/保存中/已同步/保存失败/版本冲突）、手动保存、账号菜单（修改密码、导出只读备份、退出登录、退出所有设备）。
- 底部状态栏：模拟状态、建筑/矿区/连接数量、上次保存时间、适应视图、缩放百分比与加减按钮。
- 全局面板：节点总数、运行设备数、连接数、游戏时间和各物品每分钟实际产量。
- 登录页、首次弱初始密码强制改密页、加载失败重试页（不会自动创建新地图或清空原进度）、版本冲突处理对话框（导出本地草稿/重新加载云端/二次确认覆盖并走正常 CAS）。

### 认证与云存档
- Node.js + Hono 同源 API；Argon2id（`@node-rs/argon2`，19 MiB / t=2 / p=1）密码哈希；固定预置账号 `ghost6666`，不开放注册。
- 首次登录强制改密；改密撤销所有旧会话并要求重新登录；退出当前设备只撤销当前会话，退出所有设备撤销全部会话；会话令牌仅存在于 HttpOnly、SameSite=Lax Cookie，服务端只保存 SHA-256 摘要，生产环境默认 Secure。
- 登录失败限速持久化在 Turso `login_limits` 表，按账号 + 可信来源 IP 组合递增冷却；统一错误文案；支持 `TRUST_PROXY` 控制是否信任 `X-Forwarded-For`。
- 修改数据的 API 强制同源 Origin 校验（CSRF 防护）；不启用宽松 CORS；生产环境启用 HSTS 与基础安全响应头。
- Turso / libSQL 表：`users`、`sessions`、`login_limits`、`worlds`、`saves`、`save_revisions`、`schema_migrations`；账号首次 bootstrap 原子创建唯一永久世界与 revision=0 存档索引，并发首次进入收敛到同一世界。
- 七牛云 Kodo 私有空间保存不可变压缩快照；开发/测试环境在未配置 Kodo 时使用本地目录 `.data/snapshots`（生产环境强制要求 Turso 与 Kodo 配置）。
- 保存采用乐观版本控制 + 幂等 requestId：相同 requestId 重试不增加版本，同 requestId 不同内容被拒绝；旧 baseRevision 返回 409 版本冲突；快照（schemaVersion 2）严格校验 worldId、layoutHash、矿区引用、图无环/独立端口/通用管道物品匹配、混合仓库库存对象与总容量、节点镜像列表 `reversedNodeIds`（旧快照缺失该字段时兼容为空）、批次预留、滚动统计与大小上限（解压 ≤5 MiB、压缩 ≤2 MiB）。
- 默认保留最近 5 个成功快照版本（含当前版本），清理时绝不删除当前指针或仍被引用的对象；Kodo 上传成功但数据库 CAS 失败时清理未引用对象。
- 前端自动保存间隔 120 秒且只在有改动时上传；手动保存立即触发；保存进行中的本地改动不会被误判为已同步；退出/关闭页面前尽力保存但不做保存成功承诺。
- 冲突处理：显示云端版本与时间，可导出只读 JSON 草稿、重新加载云端版本，或二次确认后用本设备草稿覆盖云端（仍通过正常 CAS，不合并、不换图）。

## 界面预览

以下截图由 Playwright 在真实浏览器中执行首次游玩流程时生成，保存在 `docs/screenshots/`：

![登录页](docs/screenshots/login.png)

![生产线运行与仓储详情](docs/screenshots/factory-production-line.png)

![云端版本冲突处理完成](docs/screenshots/cloud-conflict-resolved.png)

## 快速开始（本地开发）

环境：Node.js ≥ 20（本项目在 Node 22 上开发验证）。

```bash
npm install
cp env.example .env
# 编辑 .env，至少设置 ADMIN_INITIAL_PASSWORD 为一次性初始化密码
npm run init:admin
# 初始化成功后从 .env 删除 ADMIN_INITIAL_PASSWORD（服务运行不需要它）
npm run dev
```

打开 <http://localhost:5173>。使用账号 `ghost6666` 和初始化时设置的密码登录，首次登录会被要求修改为新的强密码，然后自动进入账号永久绑定的唯一工业基地。

`npm run dev` 会同时确保 API（端口取 `.env` 的 `PORT`，默认 8787）和 Vite 前端（5173）可用：API 以 `tsx watch` 启动，后端代码变化会自动重载，避免出现前端已热更新而 API 仍运行旧代码；如果 5173 已有本项目的 Vite、或 8787 已有本项目的 API，会自动复用已运行的服务而不会因重复启动而退出；两者都就绪后才打印前端地址。Vite 的 `/api` 代理目标也会读取 `.env` 的 `HOST`/`PORT`。浏览器始终请求同源 `http://localhost:5173/api/*`，由 Vite 代理到 API 的 8787 端口。

> 本仓库不包含任何真实初始密码、Turso Token、Kodo AK/SK。`env.example` 只列变量名，复制为 `.env` 后填写；`.env` 已被忽略，不能提交。

本地开发未配置 `TURSO_DATABASE_URL` / Kodo 时，会自动使用：
- 数据库：`file:./data/node-factory.db`
- 快照：`.data/snapshots/`

这些回退仅用于开发和测试；`NODE_ENV=production` 时服务端会拒绝缺少 Turso 或 Kodo 配置的启动。

### 本地生产构建运行

```bash
npm run build
npm start
```

`npm start` 会在 `PORT`（默认 8787）提供 API、`dist/` 静态前端与 SPA 回退。默认监听 `HOST=0.0.0.0`；本地访问 <http://127.0.0.1:8787>。

## 环境变量

所有变量仅供服务端读取，禁止使用 `VITE_` 前缀，禁止提交真实值。变量模板见 [env.example](./env.example)。

| 变量 | 用途 |
|---|---|
| `PORT` / `HOST` | API/静态服务端口（默认 8787）与监听地址（默认 0.0.0.0） |
| `NODE_ENV` | 生产填 `production`，将强制要求 Turso、Kodo 与 Secure Cookie |
| `APP_ORIGIN` | 站点公开来源，逗号分隔；反向代理改变 Host 时用于 CSRF Origin 校验 |
| `TURSO_DATABASE_URL` | Turso/libSQL 地址；本地可填 `file:./data/node-factory.db` |
| `TURSO_AUTH_TOKEN` | Turso token（远程 `libsql://` 生产必填） |
| `KODO_ACCESS_KEY` / `KODO_SECRET_KEY` | 七牛 Kodo 访问凭证 |
| `KODO_BUCKET` | Kodo 私有空间名 |
| `KODO_REGION` | 可选区域：`z0`、`z1`、`z2`、`na0`、`as0`、`cn-east-2`（也接受 SDK 的 `Zone_*` 名称） |
| `KODO_PRIVATE_DOMAIN` | 私有空间绑定域名，用于服务端生成短期私有下载地址 |
| `KODO_PRIVATE_DOMAIN_EXPIRES` | 私有下载链接有效期秒数（默认 3600） |
| `COOKIE_SECURE` | 生产默认 `true`；本地 HTTPS 外调试可显式设 `false` |
| `TRUST_PROXY` | 是否信任反向代理写入的 `X-Forwarded-For`（默认 false） |
| `AUTO_SAVE_INTERVAL_SECONDS` | 前端自动保存间隔秒数（默认 120）；通过 bootstrap 响应下发给前端，仍只在有改动且到达间隔时上传 |
| `ADMIN_INITIAL_PASSWORD` | 仅 `npm run init:admin` 使用的一次性初始密码；初始化后移除 |
| `ADMIN_RESET_PASSWORD` | 仅 `npm run reset:admin` 使用的维护者重置密码；重置后移除 |
| `CONFIRM_RESET_WORLD` | 开发期维护脚本 `npm run reset:world` 的显式确认开关，必须为 `yes` |

### 管理员账号初始化与恢复

```bash
# 仅首次创建；已有账号不会被覆盖
ADMIN_INITIAL_PASSWORD='一次性初始密码' npm run init:admin

# 维护者受控重置：重设密码、强制下次登录改密、撤销所有会话，不修改唯一地图/存档
ADMIN_RESET_PASSWORD='新的临时密码' npm run reset:admin
```

PowerShell 可使用 `$env:ADMIN_INITIAL_PASSWORD='...'; npm run init:admin`，执行后清除该环境变量。不要把密码写入源码、提交历史或日志。

### 开发期地图重置（维护者命令，非玩家功能）

生成器升级到 `v2-grouped-belt` 且快照升级到 schemaVersion 2 时，旧地图与旧快照不兼容。本次开发阶段按用户授权执行了一次地图重置并放弃旧云端快照，维护者脚本为：

```bash
CONFIRM_RESET_WORLD=yes npm run reset:world
```

脚本删除当前管理员账号的 `worlds`、`saves`、`save_revisions` 记录，并尽力清理对应 Kodo 快照对象；账号与密码不变。下次登录 bootstrap 时会按当前生成器创建新的唯一永久地图与 revision=0 空快照。脚本不暴露为 API，也不存在玩家可用的换图/重置入口。

### 生产部署要点

1. 准备 Turso 数据库与 Kodo **私有**空间；不要把 AK/SK 或 token 暴露给浏览器。
2. 配置 `NODE_ENV=production`、`TURSO_DATABASE_URL`、`TURSO_AUTH_TOKEN`、四个 Kodo 必填变量、`APP_ORIGIN=https://你的域名`、`COOKIE_SECURE=true`，必要时 `TRUST_PROXY=true` 并确保仅可信反向代理可写 `X-Forwarded-For`。
3. 在服务器环境中执行一次 `init:admin`，随后删除 `ADMIN_INITIAL_PASSWORD`；首次登录会强制改密。
4. 使用 HTTPS 反向代理提供同源 `/api` 与静态文件；`npm run build && npm start` 已支持同进程托管 `dist/`。
5. 首次部署前核对 Turso 与 Kodo 的套餐、免费额度与计费，按需在控制台设置预算告警。

> **真实云联调**：已使用部署环境提供的私密变量完成真实 Turso 连接与 schema 迁移，以及 Qiniu Kodo 私有空间的上传、私有域名下载、删除往返联调（`npm run check:cloud` 可复检，只输出变量名是否存在与检查结果，不打印密钥）。若使用七牛默认测试域名且 HTTPS 不可用，可先用 `http://` 测试域名联调；生产环境应绑定可用的 HTTPS 自定义域名并更新 `KODO_PRIVATE_DOMAIN`。完整 API 的 CAS/幂等/历史清理仍由本地存储适配器集成测试覆盖。

## API 摘要

| 方法 | 路径 | 说明 |
|---|---|---|
| POST | `/api/auth/login` | 登录并创建会话 Cookie；持久化失败限速 |
| GET | `/api/auth/me` | 当前会话与是否必须改密 |
| POST | `/api/auth/change-password` | 校验当前密码、强度策略；更新哈希并撤销所有旧会话 |
| POST | `/api/auth/logout` | 注销当前会话 |
| POST | `/api/auth/logout-all` | 注销账号所有会话 |
| POST | `/api/game/bootstrap` | 幂等初始化或读取唯一绑定世界与当前云快照；损坏/索引异常返回错误而不换图 |
| GET | `/api/save` | 读取当前绑定世界的云端存档元信息与快照 |
| PUT | `/api/save` | 仅保存同一世界的动态进度；`baseRevision` CAS + `requestId` 幂等 |

不存在世界重置、指定 Seed、删除世界、更换地图或通用导入接口。备份导出通过前端只读 JSON 下载实现，不提供导入按钮。

## 目录结构

```text
docs/design/                原始设计文档、高保真 UI PNG/HTML/规范（交付包副本）
public/assets/factory/      交付的原创矿石/建筑图标、工作动画与 asset-map.json
src/
  app/                      应用入口状态、API 客户端、云同步、tick 时钟、快捷键
  domain/                   类型、注册表、世界生成、端口/连接规则、领域命令、快照校验
  simulation/               固定 tick 数值引擎、状态/统计派生
  editor/                   Zustand 游戏/界面 store、React Flow 投影与画布
  components/               节点、边、工具栏、详情、选择器、对话框、顶栏/状态栏
  styles/                   设计令牌与界面样式
server/
  auth/                     Argon2id、用户、会话、登录限速
  db/                       libSQL/Turso 客户端与 schema
  storage/                  本地开发存储与七牛 Kodo 私有快照适配
  services/                 世界初始化、CAS/幂等保存、管理员初始化/恢复
  api/ + app.ts             Hono 路由、CSRF、Origin 校验、安全响应头
  scripts/                  init-admin / reset-admin / reset-world / check-cloud
scripts/                    dev.ts 单命令开发启动器（API 使用 tsx watch 自动重载）、build-web.mjs 生产前端构建、build-server.mjs 服务端打包
tests/                      Vitest 单元/服务端集成测试与 Playwright E2E
```

## 测试与验证

```bash
npm run typecheck          # TypeScript 严格检查
npm test                   # Vitest：规则、模拟、多端口、混合仓库、分组布局、方向镜像、矿脉四向端口、快照校验、服务端集成（69 项）
npm run build              # 前端 Vite 构建 + 服务端 esbuild 打包
npm run test:e2e           # Playwright 浏览器端首次游玩/冲突/退出流程（4 项）
npm run check:cloud        # 检查 .env 中的 Turso/Kodo 配置并做真实往返烟测（不打印密钥）
```

首次运行 E2E 需要安装浏览器：`npx playwright install chromium`。E2E 会自动构建并在 `127.0.0.1:8791` 启动隔离测试服务（使用 `.data/e2e`，每次重置），测试结束自动关闭；测试账号密码只用于测试夹具，不进入前端构建产物。

已覆盖的关键验证：
- 23 矿区/59 虚拟矿脉配额、槽位顺序、同矿种集中在同一放大片区、片区内位置不规则且节点不重叠、同 seed 可复现、不同 seed 组内变化、布局哈希篡改检测。
- 固定点采矿 30/min、8/9 台矿机共享 240/min 上限、两个同类矿区独立合计 480/min、满仓停止累积、公平分流/共享目标容量、2 秒批次从启动到完成、输出预留/阻塞、完整 采矿→冶炼→仓库 链路、暂停与 2× 规则一致性。
- 多独立端口：同物品多输入口/多输出口分别接线、多端口共享源库存且不重复发货；矿脉节点四个方向各有输出端口，任意方向都能绑定采矿机且四个端口可分别连接；混合仓库：多矿种混合入库、按下游需求取料、多物品共享总容量、仓库间通用管道运输混合物品；节点方向镜像：切换/恢复不改变连接与库存、删除建筑清理镜像 ID、旧快照兼容和非法镜像校验。
- 无效连接（矿区直连加工/仓库、错误物品、重复边、自环、有向环、双矿区绑定）、删除/改配方/改绑定的影响清单与取消不变。
- 快照（schemaVersion 2）严格校验（含节点镜像列表）与篡改拒绝；服务端并发首次 bootstrap、幂等保存、CAS 冲突、最多一个新版本、并发同 baseRevision 仅一个成功、保留最近 5 个版本、损坏/缺失对象报错且不换图、登录限速、CSRF Origin、改密撤销会话、退出与退出所有设备。
- Playwright 实测：登录→强制改密→重新登录→进入永久基地（12 个类别片区 / 23 矿区）→矿脉四向输出端口校验→建造采矿机/冶炼炉/仓库→左输入/右输出端口与不同颜色校验→右键属性打开抽屉→搜索选择配方→仓库直接混合存储不再选物料→拖拽独立端口连接→2× 生产与统计/工作动画/管道流动动画/仓库静态→移入节点显示右上角反转图标并点击（移出隐藏；已有连线自动重路由且生产不中断）→暂停后管道动画静止→手动保存→刷新后反转状态保持→左键不打开抽屉/右键属性打开抽屉→右键删除二次确认→非法重复连接反馈→资源矿区右键仅属性且不可删除，悬停图标可反转；跨设备保存触发版本冲突→导出只读草稿→二次确认覆盖并 CAS 成功；退出登录并刷新保持未登录。

## 设计取舍与已知边界

- 设计交付写明 UI 色值、字体、Logo 与高保真稿“待正式确认”；当前实现按 `UI-Design-Spec-v1.0.md` 的令牌与布局落地，未额外引入外部字体文件。
- 产物（铁板、电路板等）没有已批准图标资产，按 UI 规范使用临时符号/颜色标识；矿石与建筑使用交付的正式像素资产。
- 本地开发回退存储（libSQL 文件 + 本地快照目录）不是生产方案；生产模式强制使用 Turso 与 Kodo。
- Kodo 上传/私有下载/删除已使用真实私有空间完成烟测；上传使用 insertOnly 唯一对象键，失败清理、CAS 冲突与历史保留逻辑已实现并在本地存储适配器上完成集成测试。
- V1 不包含实时多人协作、自动合并、离线收益、新地图/重置/导入、移动端复杂编辑；窄视口下详情/选择器/统计以覆盖层呈现。
- Kodo 服务端读取需要 `KODO_PRIVATE_DOMAIN`；请确保私有空间与绑定域名符合七牛当前控制台配置。
- 性能目标按设计建议通过工程手段控制（细粒度 store 订阅、`onlyRenderVisibleElements`、动画纯 CSS 且不驱动模拟、tick 与帧率解耦）；未提供 100/300/500 节点基准报告，部署前可按实际机器压测。
- 采矿机为遵循原设计“一机一矿区”规则，保留 1 个矿区绑定输入口，但提供 2 个独立矿石输出口；其余建筑均有多组独立输入/输出口。
- 本地开发截图由最新 Playwright 流程生成；交付包 `docs/design/ui/` 中的高保真 PNG 仍是原始参考稿，不反映本次多端口/管道/混合仓库/右键菜单/端口反转改动。

## 参考设计文档

- [Node-Factory-V1.0-Design.md](./docs/design/Node-Factory-V1.0-Design.md)
- [UI-Design-Spec-v1.0.md](./docs/design/ui/UI-Design-Spec-v1.0.md)
- [交付包原始 README](./docs/design/Delivery-README.md)
- [素材目录说明](./public/assets/factory/README.md)
- [asset-map.json](./public/assets/factory/asset-map.json)
