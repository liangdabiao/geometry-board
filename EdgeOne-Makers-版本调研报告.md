# 调研报告 v2:geometry-board 的 EdgeOne Makers 原生版本(定稿)

> 调研日期:2026-12-19(基于 `@edgeone/makers` CLI v1.0.2 与 `@edgeone/makers-pg` v0.0.2 源码包的逐行核实)
> 结论:**可以做,而且应该做成 EdgeOne 原生架构**——前端 SPA + 云函数 + 内置 PostgreSQL,数据与 CF 版完全独立。

---

## 一、重要修正(v1 报告的两个错误结论)

1. ~~"EdgeOne 无内置 SQL 数据库"~~ → **错误**。EdgeOne Makers 提供内置 **PostgreSQL**(托管关系型数据库,免费档单库 100MB 起,支持事务/关联查询/RLS 行级安全),并且**新 CLI `@edgeone/makers` 提供完整的 `makers db` 管理命令**(建库/绑库/跑 SQL/凭证管理)。
2. ~~"需要 Turso 外接"~~ → **不再需要**。内置 PG 通过 `@edgeone/makers-pg` SDK 访问(绑定数据库后自动注入 `{ALIAS}_URL / _PUBLISHABLE_KEY / _SECRET_KEY` 环境变量),**零外部注册、零外部依赖**。

v1 中发现的限制依然成立(如实保留):`makers-pg` SDK 是 **PostgREST 风格实体 API**(非原生 SQL 驱动),Drizzle 无法直接对接 → 数据层改为 `makers-pg` 客户端 + 少量 PG RPC 函数(复杂统计),详见第四节。

---

## 二、EdgeOne Makers 平台能力(已核实)

| 能力 | 详情 |
|---|---|
| Next.js 全栈 | 支持 Next 13.5–16(SSR/ISR/SSG/API 路由/middleware)——但本方案**不采用 Next.js**,见下 |
| 云函数 | `cloud-functions/` 文件路由(JS/TS/Python/Go 运行时),本地 `makers dev` 一体调试(8088 端口) |
| 内置 PostgreSQL | `makers db create/bind/sql`;`@edgeone/makers-pg` SDK:全 CRUD + 过滤器 + 外键嵌套查询 + `rpc()` + **RLS + 平台 JWT(`auth.uid()`)** |
| Makers AI 网关 | `ai-gateway.edgeone.link/v1` + `MAKERS_MODELS_KEY`;`@makers/deepseek-v4-flash` 限时免费,**50 万 token/月**(按账号共享) |
| 免费配额 | 云函数 100 万次/月;Agents/Sandbox 10 万 GB-s/月;KV/Blob/PG 各有配额 |
| CLI | `makers login` (浏览器或 `-t token`) / `link` / `env set -e production` / `deploy` / `db *` |
| Git CI | push 到 Git 远端可触发自动构建部署(可选) |
| 一键部署 | README 可放"一键 EdgeOne Makers 部署"按钮(参考项目同款) |

---

## 三、为什么用"SPA + 云函数"而不是 Next.js

参考项目(GeoGebra-WebChat)就是这个架构,已被 EdgeOne 线上验证;且本项目特征完全匹配:

| 考量 | SPA + 云函数 | Next.js 全栈 |
|---|---|---|
| 部署形态 | 静态 SPA + 函数,参考项目同款 ✅ | 平台新特性,可行但属"重"路径 |
| 登录体系 | 自研轻量 auth(JWT + PBKDF2,约 200 行)| NextAuth 移植到非 CF 平台的适配成本 |
| SEO 需求 | 工具类产品,落地页静态即可 | 需要 SSR 才有意义 |
| 与 CF 版代码复用 | **draw-workspace 等纯客户端 React 组件几乎直接复用**(CF 版本来就是纯客户端实现)| 需剥离 server actions |
| 框架依赖 | Vite + React 19(轻) | Next 全家桶(重) |
| 国内速度 | EdgeOne 国内节点(备案域名)✅ | 同 |

**决策:Vite + React 19 SPA + `cloud-functions/api/*` 文件路由函数。**

---

## 四、原生版系统架构

```
┌─ EdgeOne Pages 静态托管 ────────────────────────────┐
│ Vite + React 19 SPA(dist/)                         │
│  ├─ 落地页(营销)                                  │
│  ├─ /draw 画板工作台(React 组件,复用 CF 版实现)   │
│  │    ├─ GeoGebra 5.0 web3d 内嵌(public/geogebra)  │
│  │    ├─ AI 工具循环(浏览器内,ai SDK)             │
│  │    └─ 图片读题 / 导出全家桶 / 单条删除           │
│  ├─ /drawings 作品库 / /settings 设置              │
│  └─ 登录/注册卡片(Turnstile 可选)                 │
└──────────────┬──────────────────────────────────────┘
               │ fetch(同源,HttpOnly Cookie 自动携带)
┌──────────────▼──────────────────────────────────────┐
│ cloud-functions/api/*(文件路由云函数)              │
│ ├─ auth/register   注册(Turnstile+验证码+PBKDF2)  │
│ ├─ auth/login      登录(校验→ 签发 JWT Cookie)     │
│ ├─ auth/oauth/*    Google/GitHub 授权码流程         │
│ ├─ auth/reset      忘记密码                         │
│ ├─ drawings/*      作品 CRUD(-makers-pg 客户端)    │
│ ├─ points/*        余额/流水/管理调整               │
│ ├─ admin/*         统计(RPC 聚合函数)/规则         │
│ └─ llm-proxy       AI 网关代理(扣 10 积分→转发)    │
│     Key: MAKERS_MODELS_KEY(免费)或 DEEPSEEK_KEY    │
└──────────────┬──────────────────────────────────────┘
               │ @edgeone/makers-pg
┌──────────────▼──────────────────────────────────────┐
│ EdgeOne Makers PostgreSQL(内置,独立于 CF 版)      │
│ ├─ users(email/name/password_hash/role)            │
│ ├─ oauth_accounts / verification_codes              │
│ ├─ drawings(ggb_data/thumb/title)                  │
│ ├─ points_ledger(不可变流水)+ points_config        │
│ └─ RPC: admin_stats() 等统计聚合                    │
└─────────────────────────────────────────────────────┘
```

### 认证设计(自研轻量 auth,与 CF 版 NextAuth 体验对齐)

- **密码**:PBKDF2-SHA256 加盐(Web Crypto,边缘函数可用)
- **会话**:登录成功签发 **HS256 JWT**,写入 `HttpOnly + Secure + SameSite=Lax` Cookie(7 天);前端 fetch 同源自动携带;每个 API 函数验签(中间件式封装)
- **OAuth(Google/GitHub)**:云函数实现授权码流程——`/api/auth/oauth/google` 302 跳授权页 → 回调函数换 token → 拉用户信息 → upsert 用户 → 签发 JWT Cookie(复用现有 Google/GitHub 应用,回调地址改为 liangdabiao.com 域名)
- **Turnstile**:注册/登录函数先 siteverify(可选,配置即启用)
- **数据隔离**: drawings/points 查询一律带 `userId = JWT.sub` 过滤(应用层);可选增强:RLS + makers-pg 的 `accessToken()` 用户级 JWT(数据库层强制)

### 与 CF 版的功能对齐清单

| 功能 | CF 版实现 | EdgeOne 原生版实现 |
|---|---|---|
| 三种登录 | NextAuth v5 | 自研 auth 函数(JWT)|
| 注册邮箱验证码 | Resend + verificationToken 表 | Resend + verification_codes 表 |
| 忘记密码 | /forgot-password + 验证码 | 同(接口改函数)|
| 积分系统 | points_ledger(D1) | points_ledger(PG)|
| 画板自动保存 | /api/drawings(drizzle)| /api/drawings 函数(makers-pg)|
| 作品库/单条删除 | /drawings + API | /drawings 页面 + 函数 |
| AI 扣费 | llm-proxy 扣 10 积分 | llm-proxy 函数扣 10 积分 |
| 管理后台 | /admin(服务端查询)| /admin 页面 + admin 函数(RPC 统计)|
| AI 模型 | DeepSeek Key | **Makers 网关免费 token(默认)/ DeepSeek 兜底** |

---

## 五、与 CF 版的关系

- **数据完全独立**(独立 PG 库)——按既定决策
- **前端组件高度复用**:draw-workspace / login-card / 落地页 / 设置页均为纯客户端 React,迁入 SPA 改动极小(server actions → fetch API)
- **两个站并行运营**:CF 版(geogebra.348349.xyz,海外/备用)+ EdgeOne 版(liangdabiao.com 域名,国内主推)

---

## 六、实施里程碑

| 阶段 | 内容 | 预计 |
|---|---|---|
| **M1 骨架移植** | Vite + React 19 + Tailwind 项目、`makers init`、GeoGebra 资产与画板组件复用、`/api/llm-proxy` 函数(先直连 DeepSeek)| 主体工作量 |
| **M2 数据与账户** | PG 建表迁移(`makers db sql`)+ makers-pg 数据层 + auth 函数套件(JWT/PBKDF2/Turnstile/验证码/OAuth 流程)+ 登录注册/设置页接 API | 次主力 |
| **M3 产品补全** | 积分(注册/每日/扣费/流水)、作品库页面、管理后台(统计 RPC + 规则) | 中 |
| **M4 上线** | `makers deploy` → 覆盖 `geogebra-webchat.liangdabiao.com` → 端到端验收 → 一键部署按钮/README | 小 |

## 需要用户提供

1. 确认旧 EdgeOne 项目 `geogebra-webchat` 允许被覆盖(同项目名重部署)
2. DeepSeek Key(已有,存于参考项目 .env)与 Makers 网关 Key(可选,平台控制台创建)
3. 其余(建库/绑库/建表/env)我通过 CLI 完成

---

## 附:信息来源

- `@edgeone/makers-pg` v0.0.2 README 与源码(npm 包逐行核实:CRUD/过滤器/外键嵌套/rpc/JWT 签发/RLS/错误码表)
- `@edgeone/makers` v1.0.2 CLI README(`login/link/deploy/env/db sql` 全命令)
- EdgeOne 官方文档:Next.js 框架指南、Pages Functions 概览、存储概览(PostgreSQL/KV/Blob)、免费版配额详解
- 参考项目 GeoGebra-WebChat 的 EdgeOne 线上实践(CLAUDE.md 十条关键约定 + 部署日志)
