# 🚀 Cloudflare SaaS Stack(全栈模板 + AI Agent)

**_在 Cloudflare 上构建、部署可扩展的 SaaS 产品 + 个人 AI Agent,全链路可运行在免费计划。_**

这是一个"电池全含"的全栈启动模板:Next.js(App Router)前端 + Cloudflare Workers 托管(@opennextjs/cloudflare 官方适配器)+ D1 数据库 + 三种登录方式(Google / GitHub / 邮箱密码)+ Turnstile 人机验证,并集成了 **Cloudflare Agents SDK 聊天 Agent**——每个登录用户自动拥有一个**持久化、带记忆、可多轮工具调用**的个人 AI Agent。 实现："一个免费cloudflare账号搞定AI SaaS !"

> 本仓库在官方模板 [Dhravya/cloudflare-saas-stack](https://github.com/Dhravya/cloudflare-saas-stack) 基础上完成了大幅升级与 Agent 整合:
> - ⬆️ Next.js 14 → **15.5.2**、React 18 → **19.3**、next-auth beta.32、Drizzle 0.45、wrangler 4.172
> - 🤖 新增独立 **Agent Worker**(Workers + Durable Objects SQLite + Workers AI)
> - 🔐 跨域安全身份桥(HMAC-SHA256 短时令牌)
> - 💰 全链路零成本方案(SQLite 后端 DO + Workers AI 免费额度)

---

## 目录

- [技术栈与系统架构](#技术栈与系统架构)
- [功能特性](#功能特性)
- [快速开始](#快速开始)
- [环境变量一览](#环境变量一览)
- [数据库管理](#数据库管理)
- [Agent Worker 详解](#agent-worker-详解)
- [部署上线](#部署上线)
- [免费额度与成本](#免费额度与成本)
- [常用命令](#常用命令)
- [目录结构](#目录结构)
- [常见问题](#常见问题)

---

## 技术栈与系统架构

### 技术栈

| 层次 | 技术 | 说明 |
|---|---|---|
| 前端 | **Next.js 15(App Router)+ React 19** | 服务端组件 + Server Actions,全中文界面 |
| 样式 | **TailwindCSS + shadcn/ui + lucide 图标** | 明暗双主题,无闪烁切换 |
| 认证 | **NextAuth v5(Auth.js)** | Google / GitHub OAuth + 邮箱密码(PBKDF2 哈希),JWT 会话 |
| 人机验证 | **Cloudflare Turnstile** | 拦截注册/登录机器人(免费,配置密钥即启用) |
| 托管 | **Cloudflare Workers** + 自定义域名 | 经 [@opennextjs/cloudflare](https://opennext.js/cloudflare) 官方适配器部署 |
| 数据库 | **Cloudflare D1**(Serverless SQLite) | 用户、OAuth 绑定、每日聊天用量统计 |
| AI Agent | **Cloudflare Agents SDK** + **Durable Objects(SQLite 后端)** | 每用户独立实例,对话历史持久化 |
| AI 推理 | **Cloudflare Workers AI** | GLM-4.7-Flash,免 API key,按 Neurons 计费 |
| ORM / 工具链 | **Drizzle ORM + drizzle-kit + Wrangler 4 + Bun** | 类型安全查询与数据库迁移 |

### 系统架构图

```
┌─ 主应用 Worker(cf-stack.348349.xyz)──────────────┐      ┌─ Agent Worker(agent-cf-stack.348349.xyz)─┐
│ Next.js 15 + React 19(OpenNext)          │      │ Workers + Durable Objects(SQLite 后端) │
│ ├─ 落地页 / 登录注册(Turnstile 防刷)      │      │ ├─ ChatAgent extends AIChatAgent        │
│ ├─ /chat 聊天工作台(RSC)                 │      │ │   ├─ Workers AI(GLM-4.7-Flash)        │
│ │   auth() → 签发 HMAC 令牌 ──────────────┼─WS──→│ │   ├─ 服务端工具(天气查询)             │
│ ├─ /settings 个人设置                     │ CORS │ │   ├─ 客户端工具(读浏览器时区)         │
│ ├─ /admin 管理后台(白名单)               │      │ │   └─ 审批工具(大数字计算)             │
│ └─ D1:用户 / OAuth 绑定 / 用量统计        │      │ ├─ HMAC 验签(拒伪造/过期/冒用)         │
│                                          │      │ ├─ 每日配额检查(chat_usage 表)          │
│      共享 AUTH_SECRET(HMAC 密钥)         │      │ └─ 消息持久化在 DO SQLite,断线恢复      │
└──────────────────────────────────────────┘      └─────────────────────────────────────────┘
```

**为什么是独立 Worker?** Agents SDK 的全部能力(持久会话、WebSocket、hibernate、每用户独立实例)构建在 Durable Objects 之上。主应用与 Agent 职责分离:主应用管"人",Agent 管"AI",互不影响、可独立部署。

**身份如何跨域打通?** NextAuth 的 cookie 无法发给另一个域名。因此 `/chat` 服务端组件用共享的 `AUTH_SECRET` 对 `userId + 过期时间` 做 HMAC-SHA256 签名,令牌经 query 传给 `useAgent`;Agent Worker 在 WebSocket 握手**之前**通过 `routeAgentRequest` 的 `onBeforeRequest`/`onBeforeConnect` 钩子验签,并强制令牌中的 userId 与请求的 Agent 实例名一致。核心实现在 [`shared/agent-token.ts`](shared/agent-token.ts),双端共用同一份代码。

### 数据存储在哪

| 数据 | 存储位置 | 说明 |
|---|---|---|
| 用户资料、密码哈希、OAuth 绑定 | 主应用 **D1** 的 `user`/`account` 表 | 迁移文件在 `drizzle/` |
| 每日聊天用量(配额) | 主应用 **D1** 的 `chat_usage` 表 | 双 Worker 共享同一 D1 |
| **对话历史** | Agent Worker 的 **Durable Object SQLite** | 每用户一个独立 DO 实例,不经主应用 |
| 登录会话 | 用户浏览器 Cookie | JWT,AUTH_SECRET 签名,30 天 |
| 主题偏好 | 浏览器 localStorage | 不上台 |

### 用到的 Cloudflare 产品

| 产品 | 本项目用途 | 免费额度要点 |
|---|---|---|
| **Workers** | 承载两个应用(主应用 + Agent) | 10 万请求/天 |
| **D1** | 用户与配额数据(Serverless SQLite) | 500 万行读/天,10 万行写/天,5GB |
| **Durable Objects(SQLite)** | Agent 实例 + 对话历史 | 10 万请求/天,5GB(SQLite 后端免费) |
| **Workers AI** | GLM-4.7-Flash 推理 | 10,000 Neurons/天 |
| **Turnstile** | 注册/登录人机验证 | 免费 |
| **自定义域名** | 双 Worker 各绑一个子域名 | 免费(需自有域名托管在 CF) |
| R2 / KV / Queues / Email | 暂未使用,可作扩展(文件上传、缓存、队列、邮件) | 各有免费额度 |

---

## 功能特性

**登录与账户**
- ✅ 三种登录:Google OAuth / GitHub OAuth / 邮箱密码(免费注册)
- ✅ Cloudflare Turnstile 人机验证,拦截注册登录刷子
- ✅ JWT 会话;OAuth 用户与凭据用户统一落库 D1
- ✅ 个人设置页:改昵称、头像、修改密码(OAuth 用户可补设密码)

**AI Agent**
- ✅ 流式聊天(GLM-4.7-Flash,Workers AI 免 API key)
- ✅ 对话历史持久化在 Durable Object SQLite,重启/断线不丢
- ✅ 单条消息删除 + 服务端级清空对话
- ✅ 三类工具:服务端自动执行 / 客户端执行 / 人工审批(human-in-the-loop)
- ✅ 每用户一个独立 Agent 实例(userId 作为实例名)
- ✅ 每日配额限制(默认 50 条/人/天)与实时用量展示

**运营与部署**
- ✅ SaaS 落地页:导航栏、渐变 Hero、实时注册统计、功能卡
- ✅ 管理后台:注册数/今日消息/活跃用户 + 用户明细(白名单控制)
- ✅ 无闪烁明暗主题
- ✅ 双自定义域名绑定,workers.dev 不可达地区也可正常使用
- ✅ 全链路免费计划可运行

---

## 快速开始

### 前置条件

- [Bun](https://bun.sh) ≥ 1.1、Node.js ≥ 22.12(wrangler 4.172 要求)
- Cloudflare 账户,并完成 `bunx wrangler login`
- 一个 D1 数据库(见下方初始化)
- Google OAuth 凭据(见下方指引)

### 1. 安装依赖

```bash
bun install          # 主应用
cd agent-worker && bun install && cd ..   # Agent Worker
```

### 2. 配置本地密钥

根目录创建 `.dev.vars`(被 gitignore,不会提交):

```ini
AUTH_SECRET=<openssl rand -base64 32 生成>
AUTH_GOOGLE_ID=<你的 Google Client ID>
AUTH_GOOGLE_SECRET=<你的 Google Client Secret>
```

`agent-worker/.dev.vars`(本地开发可加旁路,**生产严禁**):

```ini
AUTH_SECRET=<与上面完全相同的值>
ALLOW_DEV_AUTH=1
```

根目录创建 `.env.local`(本地 dev 时告诉前端 Agent Worker 地址):

```ini
AGENT_URL=http://localhost:8787
```

### 3. 初始化数据库并启动

```bash
bun run dev                # 先跑一次 next dev,让 wrangler 生成本地 D1 的 sqlite 文件
# Ctrl+C 停止
bun run db:migrate:dev     # 对本地 D1 执行迁移(5 张认证表)
bun run dev                # 再次启动,打开 http://localhost:3000
```

### 4. 启动 Agent Worker(另开一个终端)

```bash
cd agent-worker
bun run dev                # http://localhost:8787
```

浏览器访问 `http://localhost:3000` → 任意方式登录(Google / GitHub / 邮箱注册)→ 即进入 AI 聊天工作台。
试这些 prompt:`What's the weather in Paris?`(服务端工具)/ `What timezone am I in?`(客户端工具)/ `What is 5000 times 3?`(触发审批)。

---

## 环境变量一览

| 位置 | 变量 | 用途 | 必需 |
|---|---|---|---|
| 根 `.dev.vars`(本地) | `AUTH_SECRET` | NextAuth 会话签名 + HMAC 令牌密钥 | ✅ |
| 根 `.dev.vars`(本地) | `AUTH_GOOGLE_ID` / `AUTH_GOOGLE_SECRET` | Google OAuth | ✅ |
| 根 `.env.local`(本地) | `AGENT_URL` | Agent Worker 地址(`http://localhost:8787`) | ✅ |
| `agent-worker/.dev.vars`(本地) | `AUTH_SECRET` | 与根目录相同值 | ✅ |
| `agent-worker/.dev.vars`(本地) | `ALLOW_DEV_AUTH=1` | 跳过验签(仅限本地调试) | ❌ |
| Worker 生产环境(secret) | `AUTH_SECRET` / `AUTH_GOOGLE_ID` / `AUTH_GOOGLE_SECRET` | 同本地 | ✅ |
| Worker 生产环境(secret) | `AGENT_URL` | Agent Worker 生产地址(建议自定义域名,如 `https://agent-cf-stack.你的域名`) | ✅ |
| Worker 生产环境(secret) | `AUTH_GITHUB_ID` / `AUTH_GITHUB_SECRET` | GitHub OAuth(**可选**,配置后登录页自动出现 GitHub 按钮) | ❌ |
| 根与 agent-worker 的 `AUTH_SECRET` | 相同值 | ⚠️ 必须一致,否则 HMAC 令牌验签失败 | ✅ |
| `agent-worker/wrangler.jsonc` | `MODEL` | Workers AI 模型名,可随时改 | 默认已配 |

## 登录与注册(核心功能)

应用支持三种登录方式,全部在 `/chat` 的登录卡片中呈现:

| 方式 | 前置配置 | 账户创建 |
|---|---|---|
| Google OAuth | 必需,见下方配置 | OAuth 授权后自动落库 |
| GitHub OAuth | 可选——配置凭据后按钮**自动出现** | 同上 |
| 邮箱 + 密码 | **零配置** | 登录卡片点「免费注册」,填昵称/邮箱/密码(≥8 位)即注册并自动登录 |

> 下文把 `https://cf-stack.348349.xyz` 作为生产域名示例,**替换成你自己的域名**即可。

### Google OAuth 配置

1. [console.cloud.google.com](https://console.cloud.google.com/apis/credentials) 创建 OAuth 同意屏(External)→ 创建 OAuth 客户端(Web application)
2. **Authorized JavaScript origins** 加两条:
   ```
   http://localhost:3000
   https://cf-stack.348349.xyz
   ```
3. **Authorized redirect URIs** 加两条:
   ```
   http://localhost:3000/api/auth/callback/google
   https://cf-stack.348349.xyz/api/auth/callback/google
   ```
4. 测试阶段在 OAuth consent screen → Audience 把你的 Gmail 加为 Test user
5. 把 Client ID / Secret 写入本地 `.dev.vars`,并设置为 Worker secret(见「部署上线」③)

### GitHub OAuth 配置(可选)

1. 打开 [github.com/settings/developers](https://github.com/settings/developers) → **OAuth Apps → New OAuth App**
2. 填写:
   - **Homepage URL**:`https://cf-stack.348349.xyz/`
   - **Authorization callback URL**:`https://cf-stack.348349.xyz/api/auth/callback/github`
3. 注册后 **Generate a new client secret**,得到 Client ID 与 Client Secret
4. 设置 secrets(设置后登录页自动出现 GitHub 按钮):
   ```bash
   echo "<CLIENT_ID>"     | bunx wrangler secret put AUTH_GITHUB_ID
   echo "<CLIENT_SECRET>" | bunx wrangler secret put AUTH_GITHUB_SECRET
   ```
5. 本地开发则写入根 `.dev.vars` 与 `.env.local`

### 邮箱 + 密码说明

- 注册即用,**暂无邮箱验证**(需要接入邮件服务后才可加验证/忘记密码流程)
- 密码使用 **PBKDF2-SHA256 加盐哈希**(Web Crypto 实现,边缘兼容)存储,数据库只存哈希
- 用户表通过迁移 0001 增加 `passwordHash` 列;OAuth 用户的该字段为空
- 会话策略为 **JWT**(Auth.js 对凭据登录的硬性要求);OAuth 用户信息照常写入 D1

### 常见错误:Error 400 redirect_uri_mismatch

Google/GitHub 收到的回调地址必须与控制台登记的**完全一致**(协议 + 域名 + 路径)。绑定自定义域名后,务必把两个控制台的回调都换成**自定义域名版本**;localhost 条目保留供本地开发使用。

---

## 邮件服务(验证码/忘记密码)

邮箱注册需要**验证码**(15 分钟有效),忘记密码通过**邮箱验证码重置**。发信由 `MailProvider` 抽象层实现,`MAIL_PROVIDER` 环境变量切换:

| MAIL_PROVIDER | 实现 | 发任意用户 | 费用 |
|---|---|---|---|
| `cloudflare`(默认) | send_email 绑定(Cloudflare Email Service) | ⚠️ 免费计划仅能发**自己账户验证过的地址**;发任意用户需 Workers Paid($5/月,3000 封) | Workers Paid 内含 |
| `resend` | Resend HTTP API | ✅ 任意地址 | 免费档 3000 封/月 |
| `smtp` | nodemailer(⚠️ 实验性,Workers 原生 TCP 受限) | ✅ | 按你的 SMTP 服务 |

**相关环境变量:**

| 变量 | 说明 |
|---|---|
| `MAIL_PROVIDER` | `cloudflare` / `resend` / `smtp` |
| `MAIL_FROM` | 发件地址(需属于已接入 Email Service 的域名,或 Resend 验证域名) |
| `MAIL_RESEND_API_KEY`(secret) | MAIL_PROVIDER=resend 时必填 |
| `MAIL_SMTP_HOST/PORT/USER/PASS/SECURE`(secret) | MAIL_PROVIDER=smtp 时必填 |

**流程说明:**

- **注册**:表单 → 邮箱收 6 位验证码(60 秒防重发)→ 验证通过标记 `emailVerified` 并自动登录;未验证的账号无法登录,会收到明确提示
- **忘记密码**:`/forgot-password` 输入邮箱 → 收验证码 → 设置新密码 → 自动登录
- 验证码存储复用 NextAuth 的 `verificationToken` 表(存哈希,一次性,单次校验后即销毁)

**Cloudflare Email 接入步骤**(使用默认 provider 时):CF 控制台 → Email Service → Onboard Domain(你的域名)→ 添加 SPF/DKIM 记录 → 在 `wrangler.jsonc` 保留 `send_email` 绑定。免费计划请先在 Email Routing → Destination Addresses 验证你的收件地址。

---

## 数据库管理

数据库为 Cloudflare D1(Serverless SQLite),schema 定义在 [`src/server/db/schema.ts`](src/server/db/schema.ts)(users / accounts / sessions / verificationTokens / authenticators 五张表)。

```bash
bun run db:generate        # schema 变更后生成迁移 SQL(drizzle/ 目录)
bun run db:migrate:dev     # 应用到本地 D1
bun run db:migrate:prod    # 应用到远程 D1(需 .env 里配 CLOUDFLARE_D1_ACCOUNT_ID / DATABASE / CLOUDFLARE_D1_API_TOKEN)
bun run db:studio:dev      # 打开 Drizzle Studio 查看本地库
```

> 也可以用 wrangler 直接对远程库执行 SQL:
> `bunx wrangler d1 execute <数据库名> --remote --file=drizzle/0000_setup.sql -y`

> ⚠️ Windows 注意事项(本仓库已修复,升级模板者留意):`drizzle.config.ts` 中本地库定位逻辑必须 ① 把路径转成 `file://` URL(libsql 不接受 `D:\` 裸路径);② 只扫描 `.wrangler/state/v3/d1` 目录并排除 `metadata.sqlite`(否则会误把迁移写进 miniflare 的缓存元数据库)。另外**修改 wrangler.jsonc 的 database_id 后,本地 sqlite 文件会按新 id 重新创建**,需要重新对本地库执行迁移。

---

## Agent Worker 详解

代码在 [`agent-worker/`](agent-worker/),入口 [`src/server.ts`](agent-worker/src/server.ts)。

### ChatAgent 工具集

| 工具 | 类型 | 行为 |
|---|---|---|
| `getWeather` | 服务端工具 | Worker 内自动执行(演示,可接真实天气 API) |
| `getUserTimezone` | 客户端工具 | 无 execute → 发到浏览器执行,`onToolCall` 回填结果 |
| `calculate` | 审批工具 | 数字绝对值 > 1000 时 `needsApproval` → 前端弹确认框 |

### 关键配置(agent-worker/wrangler.jsonc)

- `durable_objects` + `migrations.new_sqlite_classes`:**必须用 SQLite 后端**——这是免费计划唯一支持的 DO 存储(KV 后端需要付费计划)
- `ai` binding:Workers AI,无需任何 API key
- `vars.MODEL`:默认 `@cf/zai-org/glm-4.7-flash`(省 Neurons;llama-4-scout 在 Workers AI 流式输出存在逐词重复问题,勿改回)

### 鉴权流程

```
/chat (RSC)                          agent-worker fetch()
auth() 得到 userId                      │
   │ signAgentToken(userId, AUTH_SECRET)│
   ▼                                   ▼
WS /agents/chat-agent/{userId}?token=… → onBeforeConnect:
                                          verifyAgentToken(token, AUTH_SECRET, 实例名)
                                          ✓ HMAC 匹配  ✓ 未过期(10min+60s 容差)
                                          ✓ token.userId === URL 实例名
                                       通过 → routeAgentRequest 路由到 DO 实例
```

### 安全红线

- `ALLOW_DEV_AUTH=1` **只允许出现在本地 `.dev.vars`**,生产环境绝不设置
- `AUTH_SECRET` 在主应用 Worker 与 Agent Worker 两处必须**完全相同**
- 令牌有效期 10 分钟,由服务端组件每次进入 /chat 时重新签发

---

## 部署上线

```bash
# ① 部署 Agent Worker(先拿到 URL)
cd agent-worker
bunx wrangler deploy                                     # → https://<name>.<subdomain>.workers.dev
echo "<你的AUTH_SECRET>" | bunx wrangler secret put AUTH_SECRET

# ② 创建 D1 并迁移(若还没有)
bunx wrangler d1 create cloudflare-saas-stack-db          # 记下 database_id 填入根 wrangler.jsonc
bunx wrangler d1 execute cloudflare-saas-stack-db --remote --file=drizzle/0000_setup.sql -y

# ③ 为主应用 Worker 设置 secrets
#    (部署 URL 为 https://<name>.<subdomain>.workers.dev,名字来自 wrangler.jsonc)
echo "<AUTH_SECRET>"   | bunx wrangler secret put AUTH_SECRET
echo "<GOOGLE_ID>"     | bunx wrangler secret put AUTH_GOOGLE_ID
echo "<GOOGLE_SECRET>" | bunx wrangler secret put AUTH_GOOGLE_SECRET
echo "<GITHUB_ID>"     | bunx wrangler secret put AUTH_GITHUB_ID     # 可选:启用 GitHub 登录
echo "<GITHUB_SECRET>" | bunx wrangler secret put AUTH_GITHUB_SECRET # 可选
echo "<AgentWorkerURL>" | bunx wrangler secret put AGENT_URL

# ④ 构建并部署(OpenNext:纯 next build + 官方适配器,无 vercel)
bun run deploy
```

部署顺序很重要:**Agent Worker 先上**(拿到 URL)→ 主应用后上(`AGENT_URL` 指向它)。
别忘了在 Google / GitHub 控制台补上生产域名的 origins / redirect URIs(见「登录与注册」)。

---

## 免费额度与成本

| 组件 | 免费额度 | 说明 |
|---|---|---|
| Workers 静态资产请求 | 无限请求 | 随 Workers 计 |
| Workers 请求 | 10 万请求/天 | 超限报错,UTC 0 点重置 |
| D1 | 500 万行读/天、10 万行写/天、5GB | |
| Durable Objects(SQLite) | 10 万请求/天、13,000 GB-s/天、5GB | **KV 后端 DO 需付费计划** |
| Workers AI | 10,000 Neurons/天 | 约每天几十~几百次带工具对话 |
| Google OAuth / Slack API / AI Gateway | 免费 | |

本模板全链路(含聊天 Agent)在免费计划可完整运行,月成本 **$0**。首个付费触发点($5/月 Workers Paid):流量超限、真实浏览器 Agent、对外发邮件、Queues。

---

## 常用命令

| 命令 | 说明 |
|---|---|
| `bun run dev` | 本地开发(next dev + 本地 bindings) |
| `bun run build` | 构建(next build + OpenNext 产物) |
| `bun run preview` | 构建并用 wrangler 本地预览 |
| `bun run deploy` | 构建并部署 Worker(OpenNext) |
| `bun run db:generate` / `db:migrate:dev` / `db:migrate:prod` | 数据库迁移三连 |
| `cd agent-worker && bun run dev` | 本地启动 Agent Worker(端口 8787) |
| `cd agent-worker && bun run deploy` | 部署 Agent Worker |
| `cd agent-worker && bun run typecheck` | Worker 类型检查 |
| `bunx wrangler tail cloudflare-saas-stack-agent` | 看 Worker 实时日志 |

---

## 目录结构

```
├── src/
│   ├── app/
│   │   ├── page.tsx              # 首页(登录/登出 + 用户计数 + AI Chat 入口)
│   │   ├── chat/                 # 🤖 AI 聊天页
│   │   │   ├── page.tsx          #   RSC:auth() → 签发 HMAC token
│   │   │   └── chat-client.tsx   #   useAgent + useAgentChat + 审批 UI
│   │   └── api/
│   │       ├── [...nextauth]/    # NextAuth 认证路由
│   │       └── hello/            # Bindings 示例 API
│   ├── lib/theme/                # 无闪烁主题系统
│   ├── server/                   # auth.ts(NextAuth)+ db/(Drizzle)
│   └── components/ui/            # Shadcn 组件
├── agent-worker/                 # 🤖 独立 Agent Worker
│   ├── src/server.ts             #   ChatAgent + 鉴权钩子 + 路由
│   ├── src/types.d.ts            #   secret 类型补充
│   └── wrangler.jsonc            #   DO(new_sqlite_classes)+ AI 绑定
├── shared/
│   └── agent-token.ts            # HMAC 令牌签发/验签(双端共享)
├── drizzle/                      # 迁移 SQL
├── scripts/setup.ts              # 交互式初始化向导(可选)
├── wrangler.jsonc                # Worker 配置(OpenNext)+ D1 绑定
├── drizzle.config.ts             # 迁移配置(已修复 Windows 兼容)
└── Agent整合工作计划.md           # 整合过程的设计文档
```

---

## 常见问题

**Q:部署后访问 workers.dev 地址超时?**
`*.workers.dev` 在部分地区(如中国大陆)无法直连。解决:给 Worker 绑定自定义域名(Cloudflare Zone 内),或通过代理访问。

**Q:`wrangler deploy` 报 Node 版本要求?**
wrangler 4.173+ 要求 Node ≥ 22.19。本仓库锁定 wrangler **4.172.0**(支持 ≥22.12)。升级 Node 后可自行解除锁定。

**Q:构建很慢或卡住?**
先确认没有遗留的 `next dev` 进程在同时运行(会与生产构建并发写 `.next` 导致假死)。迁移 OpenNext 后构建约为 20~60 秒,正常情况下不会再有卡住的问题。

**Q:登录报错 `MissingSecret`?**
本地缺 `.dev.vars` / `.env.local` 里的 `AUTH_SECRET`;生产缺 Worker secret。

**Q:聊天连不上(前端报连接失败)?**
检查三件事:`AGENT_URL` 是否指向正确的 Worker 地址、两端 `AUTH_SECRET` 是否一致、Worker 是否已部署(`wrangler tail` 看日志)。

**Q:本地改了 wrangler.jsonc 的 database_id 后本地库空了?**
正常现象——miniflare 按 database_id 哈希存本地 sqlite。重新执行 `bunx wrangler d1 execute DATABASE --local --file=drizzle/0000_setup.sql --yes` 即可。

---

## 致谢

- 原模板:[Dhravya/cloudflare-saas-stack](https://github.com/Dhravya/cloudflare-saas-stack)(Supermemory.ai 同款架构)
- Agents SDK:[cloudflare/agents](https://github.com/cloudflare/agents)
- 官方文档快照:《在 Cloudflare 上构建 Agents.md》(本仓库内)
- https://linux.do 社区支持

## License

MIT
