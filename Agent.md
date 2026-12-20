# Agent.md — AI 几何画板(Cloudflare Workers 版)

> AI 编码助手上下文文档。按本文档操作即可立即上手,无需重新调研。

## 一句话概述

AI 驱动的几何画板 SaaS:用户注册/登录后,用自然语言让 AI 在 GeoGebra 画板上作图,同步讲解推导,支持导出 .ggb/TikZ/SVG/PNG。

## 部署平台

**Cloudflare Workers**(@opennextjs/cloudflare 适配器)
- 线上:`https://geogebra.348349.xyz`(zone `348349.xyz` 托管在 CF)
- D1:`geometry-board-db` = `f58de5ef-9e55-4da5-89e2-5dd36f4cd8d3`
- 独立 Agent Worker:`https://agent-cf-stack.348349.xyz`(画板 AI 推理)

## 技术栈(版本锁定)

| 层 | 技术 | 版本 | 锁定原因 |
|---|---|---|---|
| 前端 | Next.js 15 + React 19 | 15.5.2 / 19.3.1 | @opennextjs 上限 15.5.2,Next 16 不支持 |
| 认证 | NextAuth v5 beta | 5.0.0-beta.32 | JWT 会话;credentials 仅支持 JWT |
| 数据库 | D1 + Drizzle ORM | 0.45.4 | SQLite 方言,7 张表 |
| AI | DeepSeek 官方 API(deepseek-flash) | — | 与 EdgeOne 网关 @makers/deepseek-v4-flash 是同一模型;官方 API 没有 deepseek-chat(见关键约定 #14) |
| 部署 | @opennextjs/cloudflare 1.13.16 + Wrangler | 4.172.0 | ≥4.173 需 Node ≥22.19,本机 22.18 |
| 包管理 | Bun | — | bun.lock |

## 架构要点

```
主应用 Worker(geogebra.348349.xyz)
  ├─ 落地页 / 登录注册(Turnstile 可选)/ 设置 / 管理后台 / 作品库
  ├─ /draw 画板页(auth 门禁 → LoginCard 或 DrawWorkspace)
  └─ D1:7 张表(users/accounts/sessions/verificationTokens/authenticators/drawings/points_ledger)

Agent Worker(agent-cf-stack.348349.xyz)【独立部署】
  ├─ ChatAgent(AIChatAgent)每用户独立 DO 实例
  ├─ HMAC 身份桥:shared/agent-token.ts(主应用签发→Agent 验签)
  └─ 消息持久化在 DO 内部 SQLite(非 D1)
```

### 关键设计约定(改代码前必读)

1. **NextAuth 惰性初始化**(src/server/auth.ts):不能在模块顶层创建(需请求上下文);用 `instance()` 惰性单例。
2. **getDb() 惰性**(src/server/db/index.ts):同理,`DB_DRIVER` 环境变量切换 d1/libsql。
3. **force-dynamic**:所有调用 auth()/getDb() 的页面必须 `export const dynamic = "force-dynamic"`。
4. **HMAC 身份桥**(shared/agent-token.ts):主应用签发 → Agent 验签;两端 `AUTH_SECRET` 必须相同。
5. **积分原子性**:通过 PG RPC(`grant_once`/`spend_points`)实现,不用应用层先查后改。
6. **edge runtime 已移除**:OpenNext 后所有路由默认 Node.js 兼容运行时。
7. **credentials 仅支持 JWT**:NextAuth credentials + database sessions 不兼容,已切 JWT。
8. **登录/退出必须绕开 server action 的 Auth.js 调用**:server action 内 `signIn("credentials")`
   在 OpenNext/Workers 下会永久挂起。登录由客户端 fetch `/api/auth/callback/credentials`
   (login-card.tsx `httpCredentialsSignIn`);OAuth 用 native form POST `/api/auth/signin/*`;
   退出用自建 `logoutAction`(直接 set 过期 cookie;`cookies().delete()` 对 `__Secure-` 前缀无效)。
9. **AUTH_URL 必须显式设置**(wrangler.jsonc):RSC `auth()` 与 route handler 需对同一 URL 计算
   cookie 名,缺失时 RSC 合成 http URL → `__Secure-` 前缀不一致 → 会话读不到(登录后跳回登录页)。
10. **session.user.id 必须映射**:Auth.js v5 JWT 会话默认只有 name/email/image;
    auth.ts callbacks 已把 token.sub 映射为 session.user.id(全站用户主键),勿删。
11. **积分部分唯一索引的 ON CONFLICT**:points_ledger_earn_unique 带 WHERE 子句,
    `onConflictDoNothing()` 必须不带 target,否则 SQLite 报 conflict-target 不匹配,
    注册/登录奖励永远发放失败(points.ts,勿回退)。
12. **邮件**:Workers 禁止连 25/465/587 端口,裸 SMTP(nodemailer)在 Workers 上不可用;
    用 Cloudflare Email Service(send_email 绑定,MAIL_PROVIDER=cloudflare)。
    ⚠️ 免费版只能发给你 CF 账号里"已验证的收件地址"; arbitrary 收件需 Workers Paid 或 Resend。
13. **REQUIRE_EMAIL_VERIFICATION**:当前 "false"(注册即视为已验证并自动登录)。
    邮件通道就绪后改 "true" 可开启验证码注册(代码两条路径都已实现)。
14. **模型名必须是 `deepseek-flash`,且必须开推理**:官方 `/v1/models` 只有 `deepseek-flash`
    (DeepSeek-V4.1-Flash,带视觉)与 `deepseek-v4-pro`;`@makers/deepseek-v4-flash`(EdgeOne 网关)
    与 `deepseek-flash` 是同一个模型(原版用的就是它)。**`deepseek-chat` 是"关闭推理"的旧别名**:
    请求照样 200、响应里 model 也回显 deepseek-flash,但推理 token 恒为 0,复杂证明题的作图与解释
    会错得离谱且毫无报错(2026-12-20 事故根因)。llm-proxy 对 `DEEPSEEK_MODEL=deepseek-chat` 直接 500,
    并给每个发往官方 API 的请求体强制写入 `reasoning_effort`(`DEEPSEEK_REASONING_EFFORT`,默认 high)。
    验证推理是否真的开了:看流末 usage 的 `completion_tokens_details.reasoning_tokens > 0`,
    **不要**用"响应回显的 model 名"判断(关推理时回显的名字一样)。
15. **KaTeX 样式必须在 `src/app/layout.tsx` 导入**(`import "katex/dist/katex.min.css"`,
    与 katex JS 同版本、字体随构建打包)。漏掉时公式 HTML 仍在但没有排版样式,分数/根号显示错乱。
    原版在入口 `src/main.tsx` 有同一行;迁移到 Next.js 时曾漏掉。
16. **`Angle(B,A,C)` 的点顺序**:GeoGebra 从射线 AB **逆时针**转到 AC 度量;三点按顺时针写才是内角,
    按逆时针写会得到优角(315°)。提示词速查表已注明,勿删。
17. **`SCRIPT_COMMAND` 正则**(src/geogebra.ts):样式/脚本命令(SetColor、SetLineStyle、ShowLabel、ZoomIn…)
    的 evalCommand 返回 false 但副作用生效,控制器靠这个正则把 false 当作正常。前缀后必须写
    `[A-Za-z]*(?:\s*\(|$)`,**不能写 `\b`**——前缀后紧跟字母没有单词边界,会让所有样式命令被判成失败、
    模型反复重发。回归测试:`node scripts/test-script-command.mjs`(改正则必须同步)。
18. **聊天消息的 Markdown 排版在 `src/app/globals.css` 的 `.markdown` 规则里**:marked 已把
    `##`/`**`/`-` 解析成 `<h2>`/`<strong>`/`<ul>`,但 Tailwind preflight 会把这些标签的
    浏览器默认样式全部重置(字号继承、字重继承、去掉圆点),不显式补回就"看起来没渲染"。
    原版靠浏览器默认样式,没有这段;别把标题/列表样式写回任意变体类里。

### 双 Worker 部署拓扑

```
主应用 Worker(geogebra.348349.xyz)     ← 用户看到的一切
agent-worker(agent-cf-stack.348349.xyz) ← AI 推理(独立 D1 绑定+DO)
    两端通过 HMAC Cookie(gb_token)共享身份
    两端 AUTH_SECRET 必须完全相同
```

## 开发与部署

```bash
# 构建(必须先杀掉所有 next dev 进程!)
NODE_OPTIONS="--max-old-space-size=2048" bun run build

# 部署
bun run deploy    # opennextjs-cloudflare build && opennextjs-cloudflare deploy
```

⚠️ wrangler 锁定 4.172.0(≥4.173 需 Node ≥22.19,本机 22.18)

## 环境变量(.env.local 本地 / wrangler.jsonc vars + secrets 生产)

| 变量 | 用途 |
|---|---|
| `AUTH_SECRET` | JWT 签名(与 agent-worker 共享值) |
| `AUTH_URL` | 必须显式设置(见关键约定 #9),生产 https://geogebra.348349.xyz / 本地 http://localhost:3000 |
| `AUTH_GOOGLE_ID` / `AUTH_GOOGLE_SECRET` | Google OAuth |
| `AUTH_GITHUB_ID` / `AUTH_GITHUB_SECRET` | GitHub OAuth |
| `DEEPSEEK_API_KEY` | AI 推理(官方 API,模型 deepseek-flash,由 `DEEPSEEK_MODEL` 指定) |
| `AGENT_URL` | Agent Worker 地址 |
| `TURNSTILE_SITE_KEY` / `TURNSTILE_SECRET` | 可选 |
| `ADMIN_EMAILS` | 管理员白名单 |
| `REQUIRE_EMAIL_VERIFICATION` | "true" 才强制邮箱验证码注册,默认关闭 |
| `MAIL_PROVIDER` / `MAIL_FROM` | cloudflare / no-reply@348349.xyz |
| `MAIL_SMTP_*` | 仅供自托管(WORKERS 上不可用,见关键约定 #12) |

## 常见坑

- **残留 `next dev` 进程并发写 `.next`** → 构建假死:构建前必须 `Get-Process node | Stop-Process -Force`
- **`NODE_OPTIONS=4096` 超配** → 用 2048
- **`data?.length` on makers-pg** → SDK 的 data 类型是 {},需要 `as unknown as Array<>` 双重断言
- **partial unique index**:points_ledger 的 `(user_id,reason,day)` WHERE 子句去重——勿删
- **drizzle.config.ts Windows 修复**:只扫 `.wrangler/state/v3/d1` 且排除 `metadata.sqlite`,路径用 `pathToFileURL`

## 已知限制

- `@edgeone/makers-pg` 是 PostgREST 风格 API,不是 SQL 驱动(EdgeOne 版)
- deepseek-flash 在 Workers AI 流式输出有逐词重复问题(已切 GLM-4.7-Flash)
- Turso 免费档 10 亿行读/月 — 足够但非无限
