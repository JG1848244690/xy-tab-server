# hlsEdu — HLS 学习平台(monorepo)

仓库布局(pnpm workspace):

```
apps/api     后端(Hono + Zod OpenAPI + Drizzle + PostgreSQL)
apps/web     后台 SPA(React 19 + Vite;本题库/练习/打卡)
packages/*   共享包(预留:api ↔ 前端类型契约)
site/(规划) 面试站 Next.js SSG,见 docs/interview-site-mvp-plan.md
```

本节以下旧文案是「根目录=api」时代写的,路径按新布局脑内补 apps/api/(已全部迁好)。

之前的 monorepo 拆分说明(2026-10-17):
	api 原在仓库根,monorepo 化后移入 apps/api ——

hlsEdu 的后端服务。Hono + Zod OpenAPI + Drizzle ORM + PostgreSQL。

本分支(`hls-api`)把原来那套 NestJS + MySQL 的服务重写了一遍,目标是能部署到配置吃紧的服务器上,所以数据查询尽量下推到 SQL,不做"全表拉进 Node 内存再过滤分页"。

## 模块范围

本轮实现 4 个模块,**视频模块不迁**:

| 模块 | 说明 |
|------|------|
| `auth` | 注册 / 登录 / 登出 / 当前用户。HttpOnly Cookie + JWT,密码 bcrypt(cost 10) |
| `questions` | 题库 CRUD、提交作答、人工判分、作答历史、练习汇总 |
| `todos` | 日历打卡,支持跨天事件 |
| `stats` | 首页概览、练习趋势、标签/难度分布、未完成与最近列表 |

前端契约有两处**不能改**,否则旧 Next.js 前端会崩:

- `GET /auth/me` 的响应必须带 `name` 字段(不是 `username`)。旧 Nest controller 显式做过 `username -> name` 映射,前端 layout 在读。
- `GET /stats/dashboard` 的 `videos` 必须是结构完整的空对象。前端 `home/page.tsx` 直接读 `stats.videos.totalVideos` 等字段,缺字段会崩。等视频接口做完后,把 `stats.routes.ts` 的 `emptyVideosSchema` 换成真实数据即可,前端不用动。

## 技术栈

| 用途 | 库 |
|------|----|
| Web 框架 | [Hono](https://hono.dev) |
| Node 适配 | `@hono/node-server` |
| OpenAPI + 校验 | `@hono/zod-openapi` + [Zod](https://zod.dev) |
| API 文档 UI | [`@scalar/hono-api-reference`](https://github.com/scalar/scalar) |
| ORM | [Drizzle ORM](https://orm.drizzle.team) |
| 数据库 | PostgreSQL — driver [postgres.js](https://github.com/porsager/postgres) |
| 日志 | `pino` + `pino-pretty` + `hono-pino` |
| 配置加载 | `dotenv` |

## 快速开始

```bash
pnpm install                  # 仓库根:一次性装 workspace 全部包
cp apps/api/.env.example apps/api/.env   # 填 JWT_SECRET 等
docker compose up -d postgres
pnpm --filter hlse-api db:generate   # 改了 schema.ts 之后才需要
pnpm --filter hlse-api db:migrate
pnpm dev:api                  # api → http://localhost:9999
pnpm dev:web                  # 后台 SPA → http://localhost:3000 已配代理
```

根 package.json 的脚本名:dev:api / dev:web / build / typecheck / test。

`docker-compose.yml` 里除了 postgres 还定义了 app 服务:

```bash
docker compose up -d --build    # 容器里跑完整服务(启动时会自动跑迁移)
```

## 环境变量

`.env` 已被 `.gitignore` 忽略,不会提交。

| 变量 | 类型 | 默认值 | 说明 |
|------|------|--------|------|
| `NODE_ENV` | string | `development` | 运行环境 |
| `PORT` | number | `9999` | 服务端口 |
| `LOG_LEVEL` | enum | **(必填)** | `fatal` / `error` / `warn` / `info` / `debug` / `trace` |
| `DATABASE_URL` | string | **(必填)** | PostgreSQL 连接 URL |
| `DATABASE_SSL` | boolean | `false` | 连本地 Docker 无需,托管 PG 一般要 `true` |
| `OPENAPI_BASE_PATH` | string | `''` | 只影响文档里的 `servers`,**不影响实际路由** |
| `JWT_SECRET` | string | **(必填)** | JWT 签名密钥,至少 16 字符。生成:`openssl rand -base64 32` |
| `AUTH_COOKIE_NAME` | string | `Authentication` | 登录态 Cookie 名,前端依赖这个默认值 |
| `AUTH_COOKIE_MAX_AGE` | number | `86400` | Cookie 有效期(秒),同时也决定 token 过期时间 |

> ⚠️ `JWT_SECRET` 泄漏 = 任何人都能伪造登录 Cookie。生产环境用 secret 管理,别写进镜像或 CI 日志。

> ⚠️ 必填项没配会直接启动失败(Fail Fast),不会带着半截配置跑起来。

## 数据库

Schema 在 `src/db/schema.ts`,迁移文件在 `src/db/migrations/`。

| 表 | 说明 |
|------|------|
| `users` | 账号 |
| `questions` | 题库,`tags` 是 `jsonb` 且建了 GIN 索引 |
| `question_stats` | 每用户每题的练习状态,复合主键 `(user_id, question_id)` |
| `question_attempts` | 作答流水 |
| `todos` | 日历打卡,`start_date ~ end_date` 支持跨天 |

三个 `pgEnum`:`question_type` / `difficulty` / `question_status`。

### 迁移工作流

```bash
pnpm db:generate   # 改完 schema.ts 后生成 SQL 迁移文件
pnpm db:migrate   # 把迁移应用到数据库(幂等)
pnpm db:studio    # 可视化查看数据
```

服务启动时也会自动跑一次迁移(`src/index.ts`)。

> ⚠️ 迁移表名 `hlse_migrations` 与所在 schema `public` 定义在 `src/db/migrations-table.ts`,由 `drizzle.config.ts` 和 `src/index.ts` **共用同一个常量**。不要在任一侧写死 —— 两边不一致会让启动时误判"所有迁移都没跑过",重放整批 SQL 并因 `42710`(CREATE TYPE 已存在)启动失败。

> ⚠️ `db:push` 会直接改库结构,仅用于本地快速迭代,不要在生产用。

### 从旧 MySQL 库搬存量数据

> 现状:源库是**开发机本机的 MySQL**(`D:\MySQL`,库 `hls_edu`),不是服务器上那份 ——
> 服务器上的 `hls_edu` 只有视频 4 张表,是早期实验留下的空壳。
> 2026-10-15 已从本机库导入生产 PG:users 4 / questions 81 / question_stats 57 /
> question_attempts 100 / todos 102。

旧后端(NestJS + TypeORM + MySQL `hls_edu`)的数据用 `scripts/migrate-mysql-to-pg.ts` 搬过来:

```bash
pnpm db:import --dry-run    # 只读:打印行数、id 检查结果、标签分布,不写库
pnpm db:import              # 实际导入(单事务,失败整体回滚)
pnpm db:import --truncate   # 导入前先清空目标表(重复导入旧数据时用)
```

目标库连接串取 `.env` 里的 `DATABASE_URL`。**别把服务器的 PG 端口开给公网**,用 SSH 隧道:

```bash
# 终端 1:本地 5435 → 服务器的 127.0.0.1:5434
ssh -N -L 5435:127.0.0.1:5434 root@<服务器>
# 终端 2
cd <本仓库>
$env:DATABASE_URL='postgresql://postgres:postgres@127.0.0.1:5435/hlse'   # PowerShell
pnpm db:import --dry-run
pnpm db:import
```

源库连接参数走环境变量,**密码不落盘**:

| 变量 | 默认值 |
|------|--------|
| `MYSQL_HOST` | `localhost` |
| `MYSQL_PORT` | `3306` |
| `MYSQL_USER` | `root` |
| `MYSQL_DATABASE` | `hls_edu` |
| `MYSQL_PASSWORD` | 无 —— 不设则交互式询问(不回显) |

脚本处理的类型差异:

- **主键**:旧代码是 `@PrimaryColumn(varchar 36)`,id 由应用生成,不保证合法。脚本逐个校验,非法的生成新 uuid 并同步改写所有引用(questions.created_by、attempts/stats/todos 的 user_id 等)
- `json tags` → `jsonb`;`tinyint` → `boolean`;`date` → `date`;`time` → `'HH:mm'` 字符串
- `password` 原样搬(旧项目就是 bcrypt hash,bcryptjs 直接兼容,老账号不用重置密码)
- 孤儿外键行(引用了不存在的 user/question)会被**丢弃并打印数量**,不会让整个事务挂掉

视频相关的 3 张表(`videos` / `collections` / `learning_progress`)本轮不迁,新 schema 里也没有对应表。

## API 文档

- 交互式文档(Scalar):<http://localhost:9999/reference>
- OpenAPI JSON:<http://localhost:9999/doc>

### 端点一览

| 方法 | 路径 | 说明 |
|------|------|------|
| `POST` | `/auth/register` | 注册(不下发登录态,前端注册后再走一次 login) |
| `POST` | `/auth/login` | 登录,下发 HttpOnly Cookie |
| `POST` | `/auth/logout` | 登出 |
| `GET` | `/auth/me` | 当前用户 |
| `GET` | `/questions` | 分页列表,支持 `type` / `difficulty` / `tag` / `status` / `search` / `ordering` |
| `POST` | `/questions` | 创建 |
| `GET` | `/questions/stats` | 当前用户练习汇总 |
| `GET` | `/questions/{id}` | 详情(含答案,练习页要用) |
| `PUT` | `/questions/{id}` | 更新(仅创建者) |
| `DELETE` | `/questions/{id}` | 删除(仅创建者) |
| `POST` | `/questions/{id}/submit` | 提交作答 |
| `GET` | `/questions/{id}/attempts` | 该题作答历史 |
| `PATCH` | `/questions/{id}/attempts/{attemptId}` | 人工判分 |
| `GET` | `/todos/by-date?date=` | 按日期取(含跨天事件) |
| `GET` | `/todos/by-month?year=&month=` | 按月取(含跨天事件) |
| `GET` | `/todos/month-status?year=&month=` | 该月打卡日期,分完成/未完成 |
| `POST` | `/todos` | 创建 |
| `PATCH` | `/todos/{id}` | 更新 |
| `PATCH` | `/todos/{id}/toggle` | 切完成状态 |
| `DELETE` | `/todos/{id}` | 删除 |
| `GET` | `/stats/dashboard` | 首页概览 |
| `GET` | `/stats/practice-trend?days=&type=` | 练习趋势(`frequency` 次数 / `duration` 分钟) |
| `GET` | `/stats/tag-distribution` | 标签占比 |
| `GET` | `/stats/difficulty-distribution` | 难度占比 |
| `GET` | `/stats/incomplete-questions` | 未完成题目 |
| `GET` | `/stats/recent-added-questions` | 最近添加 |
| `GET` | `/stats/recent-completed-questions` | 最近完成 |

## 路径与鉴权

**路由不带 `/api` 前缀。** 旧前端的 axios 用 `baseURL: '/api'`,由 Next.js rewrite 剥掉前缀后才打到后端根路径 —— 所以后端必须服务根路径。服务器上的 nginx 也照这个约定配。

除 `/auth/*` 外全部接口都需要登录态,鉴权走 `middlewares/auth.ts` 的 `cookieAuth`,读 `AUTH_COOKIE_NAME` 指定的 Cookie。

## 契约优先

每个模块三个文件:

```
src/routes/questions/
├── questions.routes.ts    # createRoute 契约 —— 校验、类型、文档三处复用
├── questions.handlers.ts  # 业务逻辑
└── questions.index.ts     # createRouter().openapi(...) 组装
```

同一份 Zod schema 在三个地方生效:运行时校验入参、`z.infer` 推导 TypeScript 类型、自动生成 OpenAPI 文档。

> ⚠️ 有几处 TS 细节绕不过去,改动时注意:
> - `c.json()` 在 200 和 422 组成 union 时推断会被卡住 —— 成功分支显式传 `HttpStatusCodes.OK` 收窄。
> - Zod 3.25 没有 `z.uuid()`,用 `z.string().uuid()`。
> - 每个 routes 文件末尾要 `export type XxxRoute = typeof xxx`,handler 靠它取类型。

## 测试

```bash
pnpm test
```

`src/routes/auth/auth.test.ts` 用 `vi.mock` 把 db 换成链式假对象,不连真实数据库。覆盖登录态契约(`name` 字段、HttpOnly Cookie)和鉴权边界(无 token / 伪造 token / 用户已删除)。

## 部署

`Dockerfile` 是多阶段构建,`docker-compose.yml` 里 app 服务的镜像默认 `ghcr.io/jg1848244690/hls-api:${IMAGE_TAG}`。

CI(`.github/workflows/ci.yml`)在 push / PR 时跑 typecheck → test → build → 构建镜像推 GHCR;
`deploy` job 只在 push `hls-api` 分支时触发,镜像 tag 用**完整 40 位 commit SHA**
(不是 `--short` —— CI 推的 tag 是 `${{ github.sha }}`,短 SHA 对不上会 `pull` 失败)。

### 服务器上的实际布局

和老的 tasks-api 服务**同一台机器并存**,靠目录 / 端口 / 子路径错开:

| | 老服务 | 本服务 |
|---|---|---|
| 目录(= compose 项目名) | `/opt/tasks-api` | `/opt/hls-api` |
| 镜像 | `xy-tab-server` | `hls-api` |
| app 宿主端口 | 9999 | 4000 |
| PG 宿主端口 | 5433 | 5434 |
| 对外路径 | `kskbl.com.cn/api` | `kskbl.com.cn/api-hls` |
| DB / 卷 | `tasks` / `tasks-pg-data` | `hlse` / `hlse-pg-data` |

部署相关变量都在服务器 `/opt/hls-api/.env`(不进 git,CI 只做 `git fetch/reset` + `docker compose pull/up`):
`PORT=4000`、`PG_HOST_PORT=5434`、`OPENAPI_BASE_PATH=/api-hls`、`JWT_SECRET`。
`.env` 里不设 `DATABASE_URL`(compose 已写死 `postgresql://postgres:postgres@postgres:5432/hlse`)。

nginx 走宝塔的 extension 钩子,不动 `html_kskbl.com.cn.conf` 本体:把仓库里的
`deploy/nginx/kskbl.com.cn-api-hls.conf` 装到
`/www/server/panel/vhost/nginx/extension/kskbl.com.cn/hls-api.conf`,然后 `nginx -t && nginx -s reload`。

> ⚠️ `/api-hls/` 的 `proxy_pass` 末尾必须带 `/`(剥掉前缀),后端路由本身不带任何前缀。

### 用 Skill 生成 draw.io 临时画板

使用仓库中的 [kskbl-repo-diagram](.agents/skills/kskbl-repo-diagram/SKILL.md) Skill，让 Agent 读本地代码、生成 Mermaid 并用 Node.js 脚本生成画板链接。把整个 Skill 目录放进客户端的 Skills 目录，即可在其他项目使用。

打开 `/drawer/preview/#v2.…` 链接时，页面会自动把图加载到 draw.io 编辑器中，可直接编辑并下载 `.drawio` 文件。无需登录，也无需配置 MCP。任何拿到完整链接的人都可以打开原图。刷新会恢复原图。

本地验证只需启动 Vite，生成链接时加上 `--base-url http://127.0.0.1:19274` 或实际的前端地址。浏览器需要能访问 `embed.diagrams.net`。

### MCP 浏览器授权

生产部署时，在 `/opt/hls-api/.env` 设置 `MCP_OAUTH_ISSUER=https://hls.kskbl.com.cn`，安装 `deploy/nginx/hls.kskbl.com.cn.conf` 中的 OAuth 发现路由，再按现有流程发布和重载 Nginx。资源地址默认是 `https://hls.kskbl.com.cn/api-hls/mcp`。发布后检查 `/.well-known/oauth-protected-resource/api-hls/mcp` 和 `/.well-known/oauth-authorization-server` 都返回 JSON，并确认连接应用能打开授权页。

本地开发用 Vite 访问 SPA 时，将 API 的 `MCP_OAUTH_ISSUER` 设为当前 Vite 地址，例如 `http://localhost:3000`，通过该地址调用 MCP。个人设置里的「MCP 连接」提供 OpenCode、Claude Code、Codex 和内置 MCP 的 Pi 接入配置。浏览器授权默认只读，勾选后才允许创建和完成待办。访问令牌有效期 15 分钟，授权最长 30 天，可在设置页撤销。留空 issuer 会关闭 OAuth，原来的个人密钥仍可使用。

### 资源管理与私人图库

开启时，在服务器确认 `omen` 的账号 UUID 和管理员角色，在 `/opt/hls-api/.env` 设置 `FILE_LIBRARY_OWNER_ID=<该 UUID>`。同时用 `COMPOSE_FILE=docker-compose.yml:deploy/file-libraries/docker-compose.yml` 启用挂载。如果已经使用其他 Compose 覆盖文件，将新文件追加到现有列表中。

部署前创建 `/www/wwwroot/static/assets`，赋予容器用户 UID 1001 写权限。把 `deploy/nginx/static-assets-uploads.conf` 引入 static 站点的文件扩展名规则之前，并在 hls 站点安装 `/api-hls/file-library/static/upload` 的专用上传路由，验证后重载 Nginx。资源管理从 static 站点根目录读文件，仅在 `assets/` 下开放上传和创建文件夹，单文件上限 48 MB。手机可从「我的」直接进入上传目录。原题库和文章图库继续处理编辑器引用。

私人图库以只读方式挂载 `/pic-pc/pic`，容器用户需要读取和遍历权限。不要为此目录配置公网静态路由。图片、视频和下载都通过 hlsEdu API 校验会话、账号 UUID 和管理员角色，视频支持 Range 请求。

> ⚠️ 服务器内存只有 1.6G,四套容器(app + PG)× 2 已占 ~150M,加镜像/构建缓存前先看 `df -h`。
