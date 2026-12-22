# 回合桌游 · 场景预约

一个单场景、多角色的桌面游戏场景预约系统：游客为大厅提报「心仪摆放偏好」，为包厢选择模板或自行定制布局；商家维护基准布局、包厢、模板并处理预约，确认后生成可打印、可导出 JSON 的工作人员摆放单；管理员审核模板、管理异常预约并查看统计与审计日志。

- 前端：**Vue 3.5（Composition API + `<script setup>` 单文件组件）+ Vue Router 4 + Vite 7**，hash 路由；不引入第三方 UI 组件库或拖拽库，样式与布局算法在仓库内
- 后端：Python FastAPI + SQLite + SQLAlchemy 2 + Pydantic 2 + JWT（PyJWT）
- 布局编辑器：Vue 组件（`LayoutEditor.vue`）+ SVG + Pointer Events，不依赖拖拽/图形库；Vite 生产构建在 `frontend/dist/`（已提交），由 FastAPI 挂载在 `/static` 并托管首页；运行时不需要 Node.js

---

## 界面预览

以下截图来自初始演示库（1440px 桌面视口，`docs/screenshots/`）：

| 游客首页 | 大厅 SVG 布局编辑器 |
|:---:|:---:|
| ![游客首页](docs/screenshots/home-tourist.png) | ![大厅 SVG 布局编辑器](docs/screenshots/hall-editor.png) |
| **库存 / 严重重叠校验** | **工作人员摆放单（可打印 / 导出 JSON）** |
| ![严重重叠校验](docs/screenshots/hall-overlap-warning.png) | ![工作人员摆放单](docs/screenshots/layout-order-print.png) |
| **管理员统计与审计概览** | |
| ![管理员总览](docs/screenshots/admin-dashboard.png) | 大厅基准布局含 3 桌 16 椅；库存为 6 桌 24 椅。 |

---

## 1. 快速开始

环境要求：Python 3.10+（推荐 3.11/3.12）。运行时不需要 Node.js。

### 标准方式（推荐）

```powershell
# 在仓库根目录，Windows PowerShell / CMD
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe -m uvicorn backend.main:app --reload
```

macOS / Linux：

```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
python -m uvicorn backend.main:app --reload
```

启动后访问 **http://127.0.0.1:8000/**（也可用 `http://localhost:8000/`）。API 文档在 http://127.0.0.1:8000/docs ，健康检查是 http://127.0.0.1:8000/api/health 。

等价的快捷启动脚本：

- Windows PowerShell：`./start.ps1`（如被执行策略拦截：`powershell -ExecutionPolicy Bypass -File .\start.ps1`）
- Windows 双击 / CMD：`start.bat`
- macOS / Linux：`chmod +x start.sh && ./start.sh`（未在对应操作系统实测）
- 脚本均等价于用当前虚拟环境的 Python 执行 `-m uvicorn backend.main:app --reload`，多余参数会转交给 uvicorn，例如 `./start.ps1 --port 8010`。

> 本仓库开发环境是 Windows 11 + Python 3.12.14。若你的虚拟环境里没有生成 `uvicorn.exe`，使用 `python -m uvicorn ...` 即可；两者完全等价。

### 前端开发与重新构建（可选）

平时的运行 / 验收只需要 Python 与已提交的 `frontend/dist/`。如果要改 Vue 源码，需要 Node.js 20.19+（或 22.12+）与 npm：

```powershell
# 终端 A（仓库根目录）：先启动 FastAPI，供 Vite 代理 /api
.\.venv\Scripts\python.exe -m uvicorn backend.main:app --reload

# 终端 B（另一个终端）：启动 Vite 开发服务器
cd frontend
npm ci        # 首次安装或锁文件变化时
npm run dev   # 按终端地址打开，通常为 http://127.0.0.1:5173/static/
```

- `vite.config.js` 的 base 是 `/static/`，并把 `/api` 代理到 `http://127.0.0.1:8000`；开发模式下仍使用同一个 FastAPI 后端与 SQLite 数据。
- 改完代码后重新生成生产构建（会清空并重写 `frontend/dist/`），再刷新由 uvicorn 托管的页面：

```powershell
cd frontend
npm run build   # 当前环境实测：Vite 7.3.8，69 个模块，约 1 秒
```

- 技术栈：Vue 3.5 + Vue Router 4 + Vite 7 + `@vitejs/plugin-vue`；入口 `frontend/index.html` → `src/main.js` → `src/App.vue` → `src/router/index.js`。前端通过 `src/lib/api.js` 的 `fetch` 调用后端 REST API，并使用 `localStorage` 保存 JWT。
- `frontend/dist/` 已纳入版本控制，克隆后可直接运行 uvicorn，无需先执行 `npm install`。旧的原生 `frontend/js`、`frontend/css`、`frontend/assets` 已随迁移移除。

### 数据库、seed 与重置

- 默认数据库：`data/game_booking.db`（SQLite，本地文件持久化）。
- 首次启动（应用 lifespan）自动建表，并在空库中写入演示数据，无需额外 seed 命令。
- 再次启动不会重复插入；新注册的用户和预约都会保留。
- 想恢复初始演示库：**先停止 uvicorn**，删除 `data/game_booking.db`（如果有，也删除 `-wal` / `-shm` 同名文件），重新启动即可重新 seed。会丢失所有本地数据。

```powershell
Remove-Item data\game_booking.db, data\game_booking.db-wal, data\game_booking.db-shm -ErrorAction SilentlyContinue
```

可用环境变量（`.env` 不读取，请直接用系统环境变量）：

| 变量 | 默认值 | 说明 |
|---|---|---|
| `GAME_BOOKING_DATABASE` | `sqlite:///<repo>/data/game_booking.db` | SQLAlchemy 数据库 URL；测试用独立临时库 |
| `GAME_BOOKING_SECRET` | `dev-only-change-this-secret-before-deploying` | JWT HS256 签名密钥；正式部署请自行设置 |
| `GAME_BOOKING_TOKEN_MINUTES` | `720` | 登录令牌有效分钟数 |

---

## 2. 演示账号

> 都是本地演示数据，请勿填入任何真实敏感信息。

| 角色 | 用户名 | 密码 | 登录后入口 |
|---|---|---|---|
| 游客 | `tourist` | `tourist123` | `/#/home` |
| 商家 | `merchant` | `merchant123` | `/#/merchant` |
| 管理员 | `admin` | `admin123` | `/#/admin` |

登录页提供演示账号快捷填充按钮，点按后再点登录即可；自助注册只会创建游客账号。

### 初始演示数据

- 一个场景：**回合桌游社 · 城南店**，主大厅 960×620，营业时间 10:00–22:00。
- 大厅基准布局：3 张桌（长桌 / 圆桌 / 方桌）+ 16 把椅；库存 6 张桌 / 24 把椅。
- 3 个主题包厢：星轨包厢（8 人，¥128）、林间木屋（6 人，¥98）、龙巢地窖（10 人，¥168），均 640×460。
- 5 个包厢模板：3 个已上架（星轨圆桌 / 林间方桌 / 龙巢长桌）、1 个待审核、1 个已驳回。
- 9 条演示预约（覆盖待确认、已确认、需调整、已拒绝、已取消、已完成）、2 张工作人员摆放单（待打印 / 已打印）和多条审计日志。

---

## 3. 功能与角色

### 游客

- 注册 / 登录 / 退出；查看首页、场景介绍、包厢与已上架模板。
- 大厅预约：选择同日日期与时间段 → 在基准布局副本上拖动、旋转、添加、删除（仅自己添加的）桌椅 → 查看实时使用量、库存与重叠警告 → 提交摆放偏好或保存草稿。
- 包厢预约：查看已上架模板与 SVG 大图预览；直接使用模板，或「以此为底稿定制」/「自行定制」后编辑本包厢布局。
- 在「我的预约」查看列表、状态标签、布局快照与商家留言；继续编辑草稿、调整后重新提交、取消待确认预约（草稿 / 待调整也可取消）。

### 商家

- **工作台**：按状态 / 区域 / 关键词筛选预约，查看布局快照详情；确认、拒绝、要求调整（必填备注）、标记完成。
- 确认预约时生成**工作人员摆放单**（唯一）；可查看、浏览器打印 / 另存为 PDF、导出 JSON、登记已打印。
- **大厅布局**：用一个结构化 SVG 编辑器维护大厅基准布局（自由增删改桌椅、拖动、旋转），保存库存与布局；修改库存不会改写已经提交的预约快照。
- **包厢管理**：新增 / 编辑包厢名称、容量、价格、主题、营业时段、场地尺寸、启用状态。
- **模板管理**：新建 / 编辑 / 保存草稿 / 提交审核 / 被驳回后修改重新提交，查看状态、审核人、审核说明和 SVG 预览。
- **审计日志**：查看本场景的布局、模板、预约和摆放单操作；按动作、操作者、关键词筛选。

### 管理员

- **管理总览**：用户、预约、模板、包厢统计与最近操作。
- **模板审核**：预览模板布局，通过并上架、或填写原因驳回；只有 `pending_review` 可审。
- **全部预约**：筛选、查看快照；对异常预约驳回、取消（已生成摆放单则置为作废）、将已确认预约标记完成。
- **用户列表**：角色、注册时间、预约数量；**审计日志**：动作 / 操作者 / 关键词筛选；**统计**：见总览与 `/api/admin/stats`。

未登录只能访问首页、登录、注册和公开的 `/api/public/overview`、登录 / 注册接口。角色不符的 hash 路由显示无权限页；API 一律再次校验角色与资源归属。

---

## 4. 核心业务规则

### 4.1 大厅：摆放偏好，而非精确锁定桌位

- 商家基准布局中的每个元素是必留基底：游客可移动 / 旋转它，也可以自行增加元素；**不允许删除或替换基准元素**。新增元素可删除。
- 大厅提交时的桌椅数量 = 布局里的所有元素。**同一大厅、与所选时段相交、且处于占用状态**（`pending_merchant` / `confirmed` / `needs_adjust`）的其他预约也计入已用库存。`draft` 不占库存，直到正式提交；`cancelled` / `rejected` / `completed` 不占。
- 数量校验和几何校验在客户端即时提示，并在后端重新执行：超库存、越界、严重重叠都拒绝提交；后端按最新库存计算，不信任客户端摘要。
- 提交后 `status=pending_merchant`，`layout_status=pending`；商家确认后 `status=confirmed`、`layout_status=accepted` 并生成唯一摆放单；要求调整则 `status=needs_adjust`、`layout_status=needs_adjust`；拒绝时布局状态不变。
- 商家确认前会再次检查大厅时间冲突和库存（同一时段可能又被其他预约占用）。

### 4.2 包厢：模板审核 + 时间冲突

- 模板状态：`draft` → 商家提交 → `pending_review` → 管理员审核 → `published` 或 `rejected`。`rejected` / `draft` 可编辑并重新提交；`published` 后不可编辑。商家提交审核时必须有至少 1 张桌和 1 把椅。
- 游客的包厢页只展示 `/api/rooms/{id}/templates` 返回的 `published` 模板；`draft` / `pending_review` / `rejected` 不可被游客用于预约。
- 使用模板预约时，后端用**已上架模板的权威快照**覆盖请求里的 layout，并写入预约快照；游客自定义（`template_id=null`）时 layout 必填，所有条目规范化为 `origin=custom`。
- 同一包厢、任意两条占用状态预约的时间区间有交集（`start < other.end` 且 `end > other.start`）就返回 HTTP 409，code=`room_time_conflict`；相邻时段（前一场结束 = 后一场开始）允许。
- 人数不得超过房间容量；预约必须在同一天、营业时间内、开始于未来；包厢自定义也必须满足尺寸与人数限制。模板容量由管理员审核和商家提交两端约束。

### 4.3 预约状态机

```text
游客保存草稿 ─────────────► draft
游客正式提交 ─────────────► pending_merchant
商家：pending_merchant ────► confirmed        （生成 LayoutOrder，待打印）
商家：pending_merchant ────► needs_adjust      （merchant_note 必填）
商家：pending_merchant ────► rejected
商家：needs_adjust ────────► rejected
商家：confirmed ───────────► completed
游客：draft / needs_adjust ─ 编辑并重新提交 ─► draft / pending_merchant
游客本人：draft / pending_merchant / needs_adjust ─► cancelled
管理员：pending_merchant / needs_adjust ─► rejected
管理员：draft / pending_merchant / confirmed / needs_adjust ─► cancelled
管理员：confirmed ─► completed
```

- 其他流转一律 HTTP 409（`invalid_status_transition`）。商家「要求调整」不填备注返回 422（`adjust_note_required`）。
- 管理员取消或驳回时，若已有摆放单则置 `void`；作废摆放单不能登记打印（409 `order_void`）。
- 大厅 `layout_status`：`pending` → `accepted` / `needs_adjust`；游客重新提交后回到 `pending`。
- 预约可选 `draft` / `pending_merchant` / `confirmed` / `needs_adjust` / `rejected` / `cancelled` / `completed`；模板状态是 `draft` / `pending_review` / `published` / `rejected`。

### 4.4 布局几何与快照

- 元素结构：`{ id, type: 'table_round' | 'table_square' | 'table_long' | 'chair', x, y, width, height, rotation, seats?, origin? }`。`x/y` 是元素中心；渲染为 `<g transform="translate(x,y) rotate(rotation)">`。
- 编辑器网格 10px，旋转手柄按 15° 步进；`R` / `Shift+R` 旋转 ±15°，方向键移动 10px，`Delete` / `Backspace` 删除选中新增项，`Esc` 取消选择；按住 Shift 旋转可自由微调，指针拖动时超过场地边界会被夹回。
- 旋转后的 AABB 用于边界与简化重叠判断：相交面积超过较小 AABB 面积的 2% 记为轻警告（**不阻止提交**）；达到 50% 记为严重重叠（`severe_overlaps`，阻止提交）。越界始终阻止提交。数量超库存始终阻止提交。
- 每个预约保存 `layout_json` 快照与 `table_count` / `chair_count`；之后商家改基准布局、改库存或改模板都不会改历史预约快照。详情、摆放单、打印页都只读渲染同一份快照。
- 单个布局最多 120 个元素，尺寸最大 2000×2000；宽度、高度、旋转、坐标等均被后端 Pydantic 与业务层校验。

### 4.5 工作人员摆放单

- 商家确认预约时生成，或返回该预约已存在的摆放单；包含预约信息、布局快照、桌椅数量、游客备注和商家备注。
- 打印视图标题「工作人员摆放单」，带场地图；浏览器「打印 / 另存为 PDF」。
- 商家可「导出 JSON」（带 `Content-Disposition: attachment; filename="layout-order-{id}.json"`），可「登记已打印」。商家动作写审计日志 `order.exported` / `order.printed`。
- 仅商家能导出 JSON 和登记打印；管理员 / 游客也能在可见范围查看打印视图。

---

## 5. 前端路由与页面

前端是 Vue 3 单页应用：`frontend/src/main.js` 用 `createApp` 挂载 `App.vue`，`vue-router` 使用 hash history 和按角色的路由守卫。Vite 在 `frontend/vite.config.js` 中以 `/static/` 为 base，把生产构建输出到 `frontend/dist/`；FastAPI 将 `frontend/dist` 挂载在 `/static` 并把 `/` 的请求返回 `dist/index.html`。因此仍是 uvicorn 单进程启动，但加载的是带内容哈希的 `dist/assets/*` 构建文件。

| hash 路由 | 页面 | 角色 |
|---|---|---|
| `#/home` | 首页：场景介绍、大厅入口、包厢卡片、登录后摘要 | 公开 |
| `#/login`、`#/register` | 登录、游客注册（演示账号快捷填充） | 公开 |
| `#/hall` | 大厅选时间 → SVG 布局编辑器 → 提交 / 存草稿（`?edit=ID` 可续改） | 游客 |
| `#/rooms`、`#/rooms/:id` | 包厢列表与详情：模板卡片、预览、选模板 / 自定义布局、提交（`?edit=ID`） | 游客 |
| `#/reservations`、`#/reservations/:id` | 我的预约列表、状态标签与筛选、只读快照、取消、继续编辑 | 游客 |
| `#/merchant` | 商家工作台：预约审核、摆放单列表、筛选 | 商家 |
| `#/merchant/hall` | 大厅基准布局与库存管理（SVG） | 商家 |
| `#/merchant/rooms` | 包厢管理（新建 / 编辑弹窗） | 商家 |
| `#/merchant/templates`、`.../new`、`.../:id/edit` | 包厢模板列表、新建、编辑（状态：草稿 / 待审核 / 已上架 / 已驳回） | 商家 |
| `#/merchant/audit` | 商家审计日志 | 商家 |
| `#/admin` | 管理总览与统计 | 管理员 |
| `#/admin/templates` | 模板审核（SVG 预览、通过 / 驳回） | 管理员 |
| `#/admin/reservations` | 全部预约、筛选、异常处理 | 管理员 |
| `#/admin/users` | 所有用户列表 | 管理员 |
| `#/admin/audit` | 全局审计日志 | 管理员 |
| `#/print/order/:reservationId` | 工作人员摆放单打印视图（按角色显示导出 / 登记打印） | 已登录且可查看该预约 |

界面使用统一的卡片、表格、标签、抽屉式 `<dialog>` 弹窗、toast 与表单错误样式；窄屏有响应式断点；打印时隐藏导航与工具栏。

---

## 6. API 摘要

所有业务 API 用 `Authorization: Bearer <JWT>`（登录返回 `access_token` 与 `user`）。错误响应统一为 `{ "detail": "可读中文错误", "code": "错误码" }`。`/api/public/overview`、登录、注册和 `/api/health` 无需登录。

### 认证与公开场景

- `POST /api/auth/register` — 注册游客（只允许 tourist）；`POST /api/auth/login` — 登录取 JWT；`GET /api/me` — 当前用户
- `GET /api/public/overview` — 首页公开数据（场地、已上架模板、房间）
- `GET /api/venue`、`GET /api/hall/layout`、`GET /api/rooms`、`GET /api/rooms/{id}`、`GET /api/rooms/{id}/templates` — 登录后查看场景 / 大厅 / 包厢 / 已上架模板
- `GET /api/health` — 健康检查

### 预约（游客）

- `POST /api/reservations` — 提交大厅 / 包厢预约，或 `save_as_draft: true` 保存草稿
- `GET /api/reservations/my` — 我的预约（含布局）
- `GET /api/reservations/{id}` — 预约详情（本人或商家 / 管理员）
- `PATCH /api/reservations/{id}` — 仅游客本人、仅 `draft` / `needs_adjust`：改时间、人数、模板或布局等并重新提交
- `POST /api/reservations/{id}/cancel` — 游客本人取消可取消的预约
- `GET /api/reservations/{id}/layout-order` — 查看该预约的摆放单（无则 404）

### 商家工作台

- `PUT /api/merchant/hall/layout` — 保存大厅基准布局 + 库存
- `GET /api/merchant/rooms`、`POST /api/merchant/rooms`、`PUT /api/merchant/rooms/{id}` — 包厢管理
- `GET /api/merchant/templates`、`POST /api/merchant/templates`、`PUT /api/merchant/templates/{id}`、`POST /api/merchant/templates/{id}/submit` — 模板管理
- `GET /api/merchant/reservations`、`PATCH /api/merchant/reservations/{id}/status` — 查看与处理预约（body: `{status: confirmed|rejected|needs_adjust|completed, note}`）
- `GET /api/merchant/layout-orders`、`GET /api/merchant/layout-orders/{id}/export`、`POST /api/merchant/layout-orders/{id}/printed` — 摆放单列表、JSON 导出、登记打印
- `GET /api/merchant/audit-logs` — 本场景审计日志

### 管理员

- `GET /api/admin/users` — 所有用户
- `GET /api/admin/templates`、`POST /api/admin/templates/{id}/review` — 全部模板 / 审核（body: `{status: published|rejected, note}`；驳回必须填原因）
- `GET /api/admin/reservations`、`PATCH /api/admin/reservations/{id}/status` — 全部预约 / 异常处理（body 状态仅 `cancelled|rejected|completed` + `note`）
- `GET /api/admin/audit-logs` — 审计日志（`action` / `user_id` / `limit` / `offset` 查询）
- `GET /api/admin/stats` — 用户、预约、模板、包厢统计

完整请求 / 响应 schema、枚举与字段说明可在运行后的 **http://127.0.0.1:8000/docs** 交互查看。

### 数据模型

SQLAlchemy 模型在 `backend/models.py`：

- `users`：id、username（唯一）、password_hash（bcrypt）、role、created_at
- `venues`：id、name、description、address、hall_name、hall_width、hall_height、hall_table_stock、hall_chair_stock、open_time、close_time、updated_at
- `hall_base_layout`：id、venue_id（唯一）、layout_json、updated_at
- `rooms`：id、venue_id、name、capacity、price、open_time、close_time、description、width、height、theme、is_active、created_at/updated_at
- `room_templates`：id、room_id、name、description、layout_json、capacity、status、created_by、reviewed_by、review_note、created_at/updated_at
- `reservations`：id、user_id、venue_id、area_type、room_id、template_id、start_time、end_time、party_size、status、layout_status、layout_json、table_count、chair_count、note、merchant_note、created_at/updated_at
- `layout_orders`：id、reservation_id（唯一）、layout_json、table_count、chair_count、note、merchant_note、status（ready/printed/void）、printed_at、created_at
- `audit_logs`：id、user_id、action、target_type、target_id、detail_json、created_at

---

## 7. 测试与验收

### 7.1 自动测试（pytest，独立临时 SQLite，不碰 `data/game_booking.db`）

```powershell
.\.venv\Scripts\python.exe -m pytest -q -p no:cacheprovider --tb=short
```

当前仓库共 **13 个 pytest 用例，全部通过**（Windows / Python 3.12.14 验证）：

| 文件 | 数量 | 覆盖 |
|---|---|---|
| `backend/tests/test_auth_and_hall.py` | 8 | 公开首页与角色守卫、三个演示账号、游客注册、商家维护基准布局 / 库存、大厅几何校验、并行请求累计库存、桌椅库存不足、草稿不占库存直到再提交 |
| `backend/tests/test_room_booking.py` | 3 | 模板权威快照与包厢时间冲突 / 相邻时段 / 停用模板 / 错误包厢 / 超容量、自定义布局规范化与尺寸校验、模板草稿→提交→驳回→再提交→上架→可见性、审核越权与重复审核 |
| `backend/tests/test_workflow_and_admin.py` | 2 | 商家确认 / 调整 / 拒绝 / 完成及非法流转、游客改稿重提、摆放单生成 / 权限 / 导出 / 打印登记、预约归属隔离与取消、管理员异常驳回 / 取消作废订单 / 完成、统计与审计日志 |

测试 fixture 使用 `backend/tests/_pytest_tmp_*` 临时库，结束时自动 dispose engine 并清理；正常不会残留。

Vue 3 迁移后已重新执行：`npm --prefix frontend run build`（Vite 7.3.8，69 个模块）、以上 13 个 pytest 全部通过，以及无头 Chrome 真实浏览器走查：三角色导航与路由守卫、游客大厅拖拽 / 旋转 / 库存与重叠阻断 / 提交、包厢模板 / 自定义 / 冲突、商家确认 / 打印 / 导出 / 登记打印、模板提交 → 管理员上架 → 游客可见、要求调整 → 游客改稿重提、管理员取消与审计、商家库存与包厢编辑后的刷新持久化。`npm run dev` 与 `/api` 代理也已实际验证。

### 7.2 手动验收步骤（无头 Chrome 已按以下路径做过完整走查）

> 如需重复完整验收，建议先按 §1 重置演示库。选择日期时请选不被示例预约占用的未来日期，避免 seed 中的示例占用库存 / 包厢时段。

1. **启动与角色导航**
   - 运行 `./start.ps1` 或 `uvicorn backend.main:app --reload`，打开 http://127.0.0.1:8000/ 。未登录时只看到首页、登录 / 注册。
   - 分别用三个演示账号登录：顶部导航与首页标题随角色改变（游客「预约大厅 / 主题包厢 / 我的预约」、商家「工作台 / 大厅布局 / 包厢管理 / 模板管理 / 审计日志」、管理员「总览 / 模板审核 / 全部预约 / 用户 / 审计日志」）。
   - 游客访问 `#/admin` 应显示无权限；退出后访问 `#/reservations` 应被送去登录。
2. **大厅预约全链路**
   - 用 `tourist / tourist123` 进入「预约大厅」，选择一个无示例占用的日期，时间如 10:00–12:00，人数 4，点「下一步：进入布局编辑器」。
   - 画布显示基准布局的 3 张桌 16 把椅，右侧显示「当前使用 / 库存」及合规勾选项；点工具栏加「圆桌」与新「椅子」，右侧数量立刻增加。
   - 按住新增的圆桌拖到画布右下：坐标按 10px 网格变化且不会出界；选中后拖橙色旋转手柄：角度按 15° 变化；或按 `R`、方向键、`Delete` 验证键盘操作。基准元素删除被阻止。
   - 尝试连续添加多张桌子使总数 > 6（或椅子 > 24）：统计变红、提交按钮禁用；把新增桌子拖到与基准桌严重重叠处：出现重叠提示且不能提交。把新增桌椅挪开 / 删除多余项后恢复可提交。
   - 点「提交摆放偏好」，跳到「我的预约」详情，状态「待商家确认」，只读快照保留拖放后的布局；「我的预约」列表也能看到该条。
3. **商家确认与摆放单**
   - 换 `merchant / merchant123` 登录 →「工作台」，在待确认列表用关键词或滚动找到刚提交的大厅预约 → 点「确认预约」，填可选备注 → 确认。
   - 该预约变「已确认」，出现「摆放单」按钮 / 链接；打开后是排版完整的「工作人员摆放单」（预约信息、桌椅数量、布局 SVG 快照、备注、签字区）。截图、调用浏览器「打印 / 另存为 PDF」、点「导出 JSON」应下载 `layout-order-<id>.json`，点「登记已打印」后状态变「已打印」。
4. **需要调整与重新提交**
   - 商家对另一条待确认预约点「要求调整」，不填备注会被表单拦截；填写原因后确认，状态变「需调整」。
   - 游客在「我的预约」详情看到商家备注与「调整并重新提交」；修改时间 / 人数 / 布局后重新提交，状态回「待商家确认」，商家备注清空。
   - 游客在 `pending_merchant` 的预约上点「取消预约」并确认，状态变「已取消」。
5. **包厢模板预约与时间冲突**
   - 游客进入「主题包厢」→ 选「星轨包厢」→ 点已上架模板「查看大图」→ 卡片中选模板、日期 / 时段 / 人数 →「下一步：确认模板布局」→ 提交预约。
   - 「我的预约」详情显示模板名称与只读布局快照；商家工作台也能看到此包厢预约。
   - 用第二个游客账号或另一条预约，对同一包厢提交与前者重叠的时段：表单底部显示红色内联错误「包厢时间冲突：该包厢在所选时间段已被预约，请更换时间或选择其他包厢」，不创建预约；改成相邻 / 不重叠时段可提交。
6. **包厢自定义布局**
   - 进入「林间木屋」，选模板卡「以此为底稿定制」或勾选「自行定制」→ 下一步，在 SVG 编辑器中添加椅子、拖动、旋转（10px 吸附、15° 步进），确认桌椅统计与校验更新。
   - 填写备注并提交：详情显示「自行定制布局」且布局快照为调整后的副本；提交的 `layout` 所有元素 `origin=custom`。
7. **商家模板提交 → 管理员审核上架**
   - 商家「模板管理」→ 新建模板：选包厢、填名称 / 容量 / 说明，在编辑器放入至少 1 张桌和 1 把椅 →「保存并提交审核」→ 确认。列表显示「待审核」。
   - 换 `admin / admin123` →「模板审核」→ 打开该模板的审核弹窗，看到 SVG 大图和布局数据 → 填说明后点「通过并上架」。
   - 商家「模板管理」刷新后看到「已上架」与审核说明；游客对应包厢详情页出现这张新模板卡片。管理员「驳回模板」时若未填原因会被表单拦截；被驳回后商家可编辑并重新提交。
8. **商家布局 / 库存 / 包厢管理与持久化**
   - 商家「大厅布局」把库存如改为 8 桌 / 30 椅 →「保存基准布局与库存」→ 刷新页面，数值仍保持；修改不会影响已经提交的历史预约快照。
   - 商家「包厢管理」→ 新建包厢（名称、容量、价格、时段、尺寸）后出现在列表；点「编辑」修改价格并保存。
   - 整个流程中随时刷新页面或重启 uvicorn，数据仍来自 SQLite 而不会丢。
9. **管理员统计、全部预约与审计**
   - 管理员登录后「管理总览」显示用户 / 预约 / 模板 / 包厢统计（含预约状态、模板审核状态、包厢热度等图表）；「用户」列出所有账号。
   - 「全部预约」可按状态 / 区域 / 关键词筛选；查看布局快照弹窗；对异常预约点「异常驳回」、「取消预约」或在已确认行点「标记完成」；取消后对应摆放单变「已作废」且登记打印会被拒绝。
   - 管理员「审计日志」显示 `template.published`、`admin.reservation_cancelled` 等动作；商家「审计日志」只显示本场景的商家操作。筛选框可按动作 / 操作者 / 关键词过滤。
10. **核心后端校验（可配合 §7.1 pytest）**
    - API 直接请求超库存 / 越界 / 重叠 / 冲突时段 / 未上架模板 / 越权状态流转均应 4xx，错误含中文 `detail` 和机器可读 `code`。

---

## 8. 目录结构

```text
.
├─ backend/
│  ├─ main.py                # FastAPI 应用、lifespan 自动建表 + seed、CORS、异常处理、静态托管
│  ├─ config.py              # 路径、数据库 URL、JWT 配置、时区
│  ├─ database.py            # SQLAlchemy engine / SessionLocal / Base
│  ├─ models.py              # 8 张 ORM 表
│  ├─ schemas.py             # Pydantic 请求 schema 与字段校验
│  ├─ auth.py                # bcrypt 密码哈希、JWT 签发/验证、角色依赖
│  ├─ layout_utils.py        # 布局计数、旋转 AABB、重叠 / 越界分析
│  ├─ services.py            # 业务校验、状态机、快照与序列化、审计
│  ├─ seed.py                # 幂等演示数据（仅空库 seed）
│  ├─ routers/
│  │  ├─ auth.py             # /api/auth/*、/api/me
│  │  ├─ venue.py            # /api/public/overview、/api/venue、大厅、房间、模板列表
│  │  ├─ reservations.py     # 游客预约 CRUD / 取消 / 摆放单查看
│  │  ├─ merchant.py         # 商家布局、房间、模板、预约审核、摆放单、审计
│  │  └─ admin.py            # 管理员用户、模板审核、预约异常处理、审计、统计
│  └─ tests/                 # pytest（conftest + helpers + 3 个测试文件）
├─ frontend/
│  ├─ index.html             # Vite HTML 入口（加载 /src/main.js）
│  ├─ package.json           # Vue 3.5 / Vue Router 4 / Vite 7 / @vitejs/plugin-vue
│  ├─ package-lock.json
│  ├─ vite.config.js         # plugin-vue、base='/static/'、outDir='dist'、/api 开发代理
│  ├─ public/assets/favicon.svg
│  ├─ src/
│  │  ├─ main.js             # createApp、router、bootstrapAuth、全局 401 处理
│  │  ├─ App.vue             # RouterView + SiteHeader/SiteFooter + ToastHost/ConfirmHost
│  │  ├─ router/index.js     # createWebHashHistory、按角色路由守卫
│  │  ├─ stores/             # auth / toast / confirm 响应式 store
│  │  ├─ lib/                # api.js（fetch/Bearer/下载）、ui.js（格式化/状态元数据）、layout.js（SVG/几何）、icons.js、modal.js
│  │  ├─ styles.css / styles-vue.css   # 设计变量、组件、响应式、打印样式与 Vue 补充样式
│  │  ├─ components/         # SiteHeader、LayoutEditor、LayoutPreview、AppModal、ConfirmHost、ToastHost 等
│  │  └─ views/              # HomeView、AuthView、HallView、RoomsView、RoomDetailView、ReservationsView、ReservationDetailView、PrintView、Merchant*View、TemplateEditorView、Admin*View、AuditLogView、ProblemView
│  └─ dist/                  # 已提交的 Vite 生产构建（FastAPI 静态托管 frontend/dist）
├─ data/                     # 运行时 SQLite（已 gitignore）
├─ requirements.txt
├─ pytest.ini
├─ start.ps1 / start.bat / start.sh
├─ README.md
└─ .gitignore
```

---

## 9. 已知限制与设计说明

- **单进程演示级并发**：预约写入使用进程内 `threading.RLock`，配合 SQLite。它足够单 uvicorn 进程的本地验收；如果部署多个 worker / 进程，需要数据库级锁或唯一约束来保证库存并发安全。
- **演示鉴权**：默认 JWT 密钥写在 `config.py` 的默认值中，token 存在浏览器 `localStorage`，没有刷新 token、注销黑名单、找回密码、邮箱验证等。请勿直接作为生产安全方案。
- **仅一个场景**，管理员与商家均按这一个 venue 操作；不是多租户 SaaS。
- **时区**：所有时间约定为北京时间（`Asia/Shanghai`，数据库存 naive datetime），时段必须同日且在营业时间内；不支持跨夜预约，不处理用户所在其他时区。
- **大厅不是确定桌位锁定**：提交的是布局偏好，商家确认后才生成可执行的摆放单；支付 / 短信 / 真实邮件 / 地图等外部服务均未接入。
- **状态不会自动推进**：过期预约不会自动 `completed`，也没有短信 / 站内提醒；`completed` 需商家或管理员手动标记。
- **布局重叠按旋转后的 AABB 近似**（阈值：轻警告 >2%，严重 ≥50%）；不计算像素级真实形状相交。轻警告允许提交，严重重叠、越界、数量超限才阻止。
- **模板上架后不可编辑**：确需改版需由商家另建新模板；已上架模板被 `is_active=false` 包厢停用后，游客不能再为此房间下单（历史预约保留）。
- **无文件上传 / 图片**：包厢视觉是主题色和 SVG 布局预览；头像用账号首字母。
- **管理员功能边界**：管理员可看用户列表但不能禁用账号 / 重置密码；模板只能审核不能直接编辑。
- **审计日志是只追加的审计展示**，无防篡改 / 导出功能；日志筛选在前端对已加载的最近 300~500 条做过滤。
- **无防暴力破解 / 限流 / CSP 等生产级加固**；只适合本地演示与课程验收。
- **未在 macOS/Linux 做运行时 E2E**：前端与后端代码跨平台，但实际浏览器验收和 pytest 在 Windows 上完成；`start.sh` 提供等价启动入口。
- 界面文案为简体中文，面向桌面浏览器；移动端有响应式布局但没有专门为触屏旋转手柄做无障碍优化。
- **前端架构**：当前前端为 Vue 3 SPA，旧的原生 JS 页面已删除，不提供双前端切换。运行时只依赖已提交的 `frontend/dist`；修改源码或运行开发服务器时需 Node.js 20.19+ 与 npm。

---

## 10. 故障排查

- **`uvicorn` 不是可识别命令**：在虚拟环境中用 `python -m uvicorn backend.main:app --reload`，或用 `./start.ps1` 自动定位 `.venv` 的 Python。
- **`8000` 端口被占用**：`python -m uvicorn backend.main:app --reload --port 8010`，然后访问 http://127.0.0.1:8010/ 。
- **页面仍是旧版本 / 改代码没生效**：Vite 会为 `dist/assets/*` 生成带内容哈希的文件名。修改 `frontend/src` 后先执行 `npm run build`，再刷新由 uvicorn 托管的页面；`--reload` 只热重启后端，不会自动重跑 Vite 构建。使用 `npm run dev` 时则由 Vite HMR 即时更新。必要时强制刷新（Ctrl+Shift+R）。
- **想从未登录状态开始**：浏览器开发者工具清除 localStorage 的 `huibe.token` / `huibe.user`，或点右上角退出。
- **PowerShell 不允许运行脚本**：`Set-ExecutionPolicy -Scope Process Bypass` 后运行 `./start.ps1`，或直接使用上面的 `python -m uvicorn ...` 命令。
- **数据库似乎损坏或想重新演示**：停服务，删除 `data/game_booking.db*`，重启自动重建并 seed。
