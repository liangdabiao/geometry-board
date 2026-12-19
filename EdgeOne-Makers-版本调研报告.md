# 调研报告:geometry-board(几何画板)的 EdgeOne Makers 版本可行性

> 调研日期:2026-12-19 | 结论:**可以做,且性价比很高**——但有一个合规前提(备案)和一个数据库决策需要你拍板。
> 本报告基于腾讯云官方文档、EdgeOne Pages 官方资源、社区实战文章与参考项目(GeoGebra-WebChat)在 EdgeOne 上的既有实践。

---

## 一、结论摘要(TL;DR)

1. **可行性:高。** EdgeOne Pages 已原生支持 **Next.js 全栈**(SSR/ISR/SSG/API 路由/middleware,支持 Next 13.5–16,本项目 Next 15.5.2 落在范围内),且参考项目 GeoGebra-WebChat 的核心机制(大静态资源托管、SSE 流式代理、Makers AI 网关图片读题)**已经在 EdgeOne 上被验证过**。
2. **最大的改造点只有一个:数据库。** D1 是 Cloudflare 专属,EdgeOne 上没有。推荐用 **Turso(libSQL,SQLite 亲儿子,HTTP 直连)** 替换——Drizzle ORM 只换连接驱动,全部迁移 SQL 原样复用,代码改动集中在 `src/server/db/index.ts` 一个文件。
3. **额外红利:** 走 EdgeOne Makers 内置 AI 网关(`@makers/deepseek-v4-flash`,**每月 50 万 token 限时免费**)可以让 AI 作图零成本,替代/兜底你的 DeepSeek 付费 Key;且 EdgeOne 节点对**国内用户访问速度**显著优于 Cloudflare。
4. **两个必须拍板的点:** ① 自定义域名在国内 EdgeOne 节点加速通常要求 **ICP 备案**(348349.xyz 是否备案?);② 数据策略选「Turso 统一库(双平台账号互通)」还是「双库独立(国内/海外数据分离)」。

---

## 二、EdgeOne Makers 平台能力盘点(调研所得)

| 能力 | 现状 | 来源 |
|---|---|---|
| Next.js 全栈 | 原生支持 **SSG/SSR/ISR/CSR + API 路由**,零配置部署,支持 **Next 13.5–16** | EdgeOne 官方框架指南 |
| 函数形态 | **Node Functions**(完整 Node.js 运行时,可用 npm 生态)+ **Edge Functions**(边缘 V8) | Pages Functions 概览 |
| Middleware | 支持 Next.js 12+ Middleware 与 Next 16 Proxy 两种写法,边缘执行 | 官方更新日志 |
| Makers 免费配额 | Cloud Functions **100 万次/月**;Agents/Sandbox **10 万 GB-s/月**;**内置模型 50 万 token/月**;KV 存储配额 | 免费版配额详解 |
| Makers AI 网关 | `https://ai-gateway.edgeone.link/v1` + `MAKERS_MODELS_KEY`,内置模型 `@makers/deepseek-v4-flash`(**限时免费**,参考项目默认用它做图片读题) | 腾讯云文档 + 参考项目实践 |
| KV 存储 | 边缘 KV(服务绑定方式访问,变量名绑定后需重新部署) | 官方文档 |
| CLI | `edgeone makers dev`(前端+云函数一体,8088)/ `makers deploy` / `makers env set KEY VALUE -e production` | 参考项目实践 |
| SSE 流式 | 参考项目的 LLM 代理已在 EdgeOne 线上验证过 SSE 流式透传可行(有已知的 hop-by-hop 头坑,参考项目已解决并沉淀) | 参考项目 CLAUDE.md |

**已有的最强证据:参考项目 GeoGebra-WebChat 本身就是"EdgeOne 架构"的成功案例**——纯静态 SPA + 云函数代理 + 50MB 级静态资源 + Makers 网关图片读题,全部在 EdgeOne 上跑通并已绑定自定义域名。

---

## 三、本项目(geometry-board)硬依赖 × EdgeOne 对照

| 本项目依赖 | EdgeOne 对应方案 | 可行性 | 改造量 |
|---|---|---|---|
| Next.js 15.5.2 SSR + API 路由(force-dynamic 页面) | Next.js 全栈原生支持(13.5–16) | ✅ 高 | 几乎为零 |
| D1(用户/积分/作品 7 张表) | **Turso**(libSQL HTTP 模式,drizzle 换驱动)或 EdgeOne KV(不推荐做关系数据) | ✅ 高 | 小(单文件) |
| Drizzle ORM + 迁移 SQL | Turso 兼容 SQLite 语法,迁移 SQL **原样复用** | ✅ 高 | 近零 |
| NextAuth v5(JWT cookie + route handlers) | Node Functions 完整 Node 运行时 | ✅ 高(需 M1 实测) | 几乎为零 |
| Web Crypto(PBKDF2/HMAC) | Node/Edge 运行时均内置 crypto.webcrypto | ✅ 高 | 零 |
| Resend 邮件 / Turnstile 校验 | 纯 HTTP 出站调用 | ✅ 高 | 零 |
| GeoGebra 5.0 内嵌资源(50MB 静态) | EdgeOne Pages 静态托管 | ✅ 高 | 零 |
| SSE 流式代理(/api/llm-proxy) | Node Functions / 云函数,参考项目已验证 | ✅ 高 | 小 |
| 图片读题(deepseek-flash) | 自带 DeepSeek Key 原样可用;**或切 Makers 网关内置模型**(免费 token) | ✅ 高 | 可选 |
| wrangler 部署流水线 | `edgeone makers deploy` CLI(参考项目已有部署日志可循) | ✅ 高 | 换命令 |

**结论:没有任何一个硬依赖在 EdgeOne 上无解。**

---

## 四、可选方案对比

### 方案 A:同代码双平台部署,数据库统一用 Turso(推荐)

```
一份代码(geometry-board)
├── Cloudflare Workers 版(cf-stack 之外的 geometry-board Worker,已上线)
│     └── D1 ❌ 改连 Turso(HTTP 模式,Workers 上可用)
└── EdgeOne Pages 版(edgeone makers deploy,国内访问快)
      └── Turso ✅
数据:两个平台共用同一个 Turso 库 → 账号/积分/作品完全互通
```

- 优点:一个代码库、一份用户数据、双平台互为容灾;国内用户走 EdgeOne 快,海外走 CF。
- 代价:D1 → Turso 迁移(导出 D1 数据导入 Turso,一次性脚本);数据库抽象层按 `process.env.DB_DRIVER` 切换 drizzle 驱动(`drizzle-orm/d1` ↔ `drizzle-orm/libsql`),业务代码零改动(都走 `getDb()` 封装)。
- 额外收益:EdgeOne Makers 内置模型 50 万 token/月免费 → 可把 AI 推理配置成"Makers 免费 → DeepSeek 兜底"两级。

### 方案 B:双库独立运营(国内版/海外版数据分离)

- EdgeOne 版连 Turso(独立库),CF 版继续 D1——不迁移数据,改动最小。
- 缺点:同一用户在两个站的账号/积分/作品互不相通,运营上是两个产品。

### 方案 C:CF 主站不变,EdgeOne 只做静态镜像

- 仅把构建产物(含 50MB GeoGebra)镜像到 EdgeOne 做 CDN 加速,AI/账户仍走 CF。
- 缺点:国内访问 API 仍受 Cloudflare 连通性影响,收益打折。

**推荐:方案 A**。理由:数据库抽象层本项目已就位(`getDb()` 单点封装),Turso 免费档(500 库/5GB/10 亿行读·月)绰绰有余,且"账号互通"是双平台部署的正确语义。

---

## 五、迁移工作清单(方案 A)

| # | 任务 | 说明 | 工作量 |
|---|---|---|---|
| 1 | Turso 建库 | turso CLI 创建 + 生成 auth token;或用 Turso 平台 | 10 分钟 |
| 2 | 数据迁移脚本 | 从 D1 导出(`wrangler d1 export`)→ 转换为 Turso 可执行的 SQL(libSQL 兼容)→ 导入 | 30 分钟 |
| 3 | 数据库驱动抽象 | `db/index.ts` 按 `DB_DRIVER=d1|libsql` 选择 `drizzle-orm/d1`(绑定时)或 `drizzle-orm/libsql`(HTTP);`db:generate/migrate` 流程不变 | 30 分钟 |
| 4 | NextAuth 复核 | JWT 会话策略与 adapter 在 EdgeOne Node Functions 下的端到端实测(注册/登录/验证码) | 30 分钟 |
| 5 | EdgeOne 项目配置 | `edgeone.json`、Next.js 构建接入(`opennextjs` 不用于 EdgeOne,走其原生 Next 适配)、`makers env set` 写入全部 vars/secrets | 30 分钟 |
| 6 | llm-proxy 双网关 | AI 网关配置化:`AI_PROVIDER=deepseek|edgeone-makers`;Makers 模式下 baseURL/Key 用 `MAKERS_MODELS_KEY` + 内置网关(免费 token) | 30 分钟 |
| 7 | 部署 + 域名 | `edgeone makers deploy`;自定义域名 `geogebra-edge.348349.xyz`(注意备案前提) | 15 分钟 |
| 8 | 端到端验收 | 注册(邮箱验证码)→ 登录 → 画图(积分扣减)→ 作品库 → 管理后台 | 30 分钟 |

**总计约 3–4 小时**(含实测排错余量)。

---

## 六、风险与合规(必读)

| 风险 | 等级 | 说明/对策 |
|---|---|---|
| **ICP 备案** | 🔴 高 | 腾讯云 EdgeOne **国内节点**加速自定义域名通常要求域名已 ICP 备案;`348349.xyz` 若未备案:① 使用 EdgeOne Pages 默认域名(`*.edgeone.app`)无需备案但品牌感弱;② 或走 EdgeOne 国际可用区(速度仍优于 CF 在国内的表现,但非国内最优)。**请先确认 348349.xyz 的备案状态再定域名策略。** |
| Auth.js 兼容细节 | 🟡 中 | NextAuth v5 beta 在非 Vercel 平台偶有 cookie/流式行为差异;M1 首要任务就是端到端实测登录。参考项目证明 SSE/大请求没问题,Auth.js 风险集中在少数边缘运行时行为 |
| Makers 网关视觉能力 | 🟡 中 | `@makers/deepseek-v4-flash` 的图片读题能力以参考项目实践为准(README 声称可用);若切网关后读题异常,回退自带 DeepSeek Key(`deepseek-flash`) |
| 免费额度共享 | 🟡 中 | Makers 内置模型 50 万 token/月**按账号共享所有项目**——参考项目与你其它 EdgeOne 项目的用量会互相挤占 |
| 双部署漂移 | 🟢 低 | 同代码双平台,后续发版需同时部署两边(CI 可自动化) |

---

## 七、成本对比(迁移后)

| 资源 | Cloudflare 版(现状) | EdgeOne 版(新增) |
|---|---|---|
| 托管/请求 | Workers 免费档:10 万请求/天 | Makers 免费:函数 100 万次/**月** |
| 数据库 | D1:500 万行读/天 | Turso 免费档:10 亿行读/月 |
| AI 推理 | Workers AI:10,000 Neurons/天;DeepSeek Key 按量付费 | Makers 网关:**50 万 token/月免费**;DeepSeek Key 兜底 |
| 邮件/验证码 | Resend 3000 封/月 | 同一份 Resend 配置复用 |
| 访问速度 | 国内一般(workers.dev 不可达,自定义域可用) | **国内显著更快**(EdgeOne 国内节点,备案前提下) |

**结论:双平台合计仍是 $0/月,且资源池翻倍。**

---

## 八、建议实施步骤(确认后执行)

1. **M1 平台适配**:Turso 建库迁移数据 → `DB_DRIVER` 抽象 → `edgeone` CLI 初始化 → NextAuth 端到端实测
2. **M2 AI 网关**:llm-proxy 加 Makers 网关支持(免费 token 优先,DeepSeek 兜底)→ 作图实测(含图片读题)
3. **M3 域名上线**:确认备案状态 → 绑定 `geogebra-edge.348349.xyz`(或默认域)→ 双平台验收
4. **M4 收尾**:README 双平台部署说明、CI 自动双部署(可选)

---

## 附:信息来源

- [EdgeOne Pages Next.js 全栈最佳实践(官方)](https://pages.edgeone.ai/zh/resources/next-full-stack-deploy-guide)
- [EdgeOne Pages 全面增强全栈部署能力](https://pages.edgeone.ai/zh/resources/pages-support-full-stack-deployment)
- [EdgeOne Pages 新增四大框架支持(Next.js 13.5–16)](https://pages.edgeone.ai/zh/resources/news)
- [Next.js 框架指南(中间件/API 路由)](https://pages.edgeone.ai/zh/document/framework-nextjs)
- [Pages Functions 概览(Node Functions / Edge Functions)](https://pages.edgeone.ai/zh/document/pages-functions-overview)
- [EdgeOne Makers 免费版配额详解](https://pages.edgeone.ai/zh/document/limits-and-quotas)
- [KV 边缘存储](https://pages.edgeone.ai/zh/document/kv-storage)
- [Makers Models 统一模型接入(腾讯云文档)](https://cloud.tencent.com/document/product/1552/127427)
- [Auth.js Drizzle Adapter 官方文档](https://authjs.dev/getting-started/adapters/drizzle)
- [Turso 官方(边缘友好 SQLite)](https://docs.turso.tech/)
- [EdgeOne Pages/KV/Functions 实战笔记](https://blog.yanqingshan.com/232.html)
- [EdgeOne Makers 零成本上线案例(CSDN)](https://blog.csdn.net/Mrxiao_bo/article/details/163158948)
- 本仓库参考项目实践:`Geogebra-WebChat` CLAUDE.md / 部署日志 / EdgeOne 线上站点


---

## 🔔 结论修正(2026-12-19 深入核实后)

原报告第三节曾建议用 EdgeOne 内置 PostgreSQL。**深入核实后发现不可行**:内置 PG 的
`@edgeone/makers-pg` SDK 是 **PostgREST 风格的实体 API**(`db.from(table).select(cols)`),不支持原生 SQL、无参数绑定、无事务文档——**Drizzle ORM(以及 NextAuth 的 DrizzleAdapter)无法对接**。

**最终选定:Turso(libSQL HTTP 模式)**——SQLite 亲兄弟,优势:
- `schema.ts` 与全部迁移 SQL **原样复用**(SQLite 方言不变)
- Drizzle 官方驱动 `drizzle-orm/libsql`(HTTP 模式)在 Cloudflare Workers 与 EdgeOne Node
  Functions 上都可用
- Auth.js DrizzleAdapter 直接认它是 SQLite
- 免费档(500 库/5GB/10 亿行读·月)绰绰有余

代码已落地:src/server/db/index.ts 按 `DB_DRIVER` 环境变量切换 d1 / libsql 双驱动;
EdgeOne 版使用**独立的 Turso 数据库**(与 CF 版 D1 数据完全隔离,符合既定策略)。
EdgeOne 内置 PostgreSQL 仍可用于未来需要关系型高级特性(行级权限等)的场景,届时可单独评估。
