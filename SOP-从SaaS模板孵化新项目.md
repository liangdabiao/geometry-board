# SOP:基于 SaaS 模板孵化新项目并部署到 Cloudflare

> 本文档是 `geometry-board`(geogebra.348349.xyz)项目从零到上线的**完整工作流程记录**,
> 目标读者:AI 编码助手(Claude Code / ZCode 等)或开发者。
> 按本 SOP 执行,可在一次会话内把本模板改造成任意主题的新 SaaS 产品并部署上线。
> 最后更新:2026-12-19(首个成功案例:AI 几何画板)

---

## 〇、总原则(先读,违反会走弯路)

1. **不做长时间排障静默战**:遇到连续 2 次修不好且越修越复杂的问题,停下来说清楚,让用户拍板方向("凡是麻烦肯定是搞错方向了")。
2. **不主动推 GitHub**:除非用户明确要求,新项目只做本地 git commit。
3. **构建前必杀后台进程**:`next dev` 等残留进程会与生产构建并发写 `.next`,导致静默假死。
4. **wrangler 锁定 4.172.0**:本机 Node 22.18,wrangler ≥4.173 要求 Node ≥22.19。
5. **所有中文内容走文件或 fetch 传参**:Windows 终端(GBK)会把 curl 命令行里的中文弄成乱码。
6. **需要用户提供的东西,一次性列清单要**;控制台类操作(Google/GitHub/Turnstile/DNS)用户自己做,API 可操作的自己动手(需用户授权)。

---

## 一、前置信息清单(开工前向用户收集)

| # | 信息 | 用途 | 缺失时的降级方案 |
|---|---|---|---|
| 1 | 参考项目路径 + 要移植的核心功能描述 | 移植蓝本 | 无参考则纯自研 |
| 2 | AI 服务的 API Key + Base URL + 模型名 | /api/llm-proxy 服务端注入 | 部署成功但 AI 不可用 |
| 3 | 生产域名(如 `xxx.348349.xyz`,zone 需托管在 CF) | wrangler routes custom_domain | 先用 `*.workers.dev` |
| 4 | 管理员邮箱 | ADMIN_EMAILS 白名单 | 留空,后补 |
| 5 | Resend API Key(注册验证码/忘记密码要用) | MAIL_RESEND_API_KEY secret | 邮箱验证码不可用,OAuth 登录不受影响 |

**关键域名/D1 常量(本机环境已就绪)**:
- Cloudflare 账户 ID:`704f672cd4a933c2da54af5de0d60849`(wrangler 已登录,OAuth 令牌在
  `C:/Users/49707/AppData/Roaming/xdg.config/.wrangler/config/default.toml`)
- zone `348349.xyz` 的 zone id:`957677267e77dfb5ced07b47ae583c79`
- wrangler OAuth 令牌**没有 DNS 记录写权限**——主机名若已有 A/CNAME 记录(挂在旧项目上),
  wrangler deploy 会报 `100117 already has externally managed DNS records`;让用户删记录,
  或直接**换一个全新子域名**更快。

---

## 二、阶段 0:研究参考项目(30 分钟)

### 读什么(按顺序)

1. `README.md` + `CLAUDE.md`(如有)——项目定位、架构约定、**"关键约定(改动时不要破坏)"必读**
2. `package.json` —— 技术栈、依赖版本、构建方式
3. 源码目录树(`find src -type f`)—— 模块清单
4. 核心文件逐个精读:AI 调用循环、领域核心模块(如画板控制器)、工具/规范化模块
5. 入口组件(通常最大)—— UI 结构,移植蓝本
6. 后端函数(如有)—— 代理/注入/流式逻辑

### 要提取的输出(写进解决方案)

- 架构图(前端/后端/外部依赖)
- **三个精华设计**(必须原样保留的机制,如:浏览器内工具循环、失败回滚、样式命令防御)
- 关键事实清单(资源体积、外部依赖、部署方式、域名占用情况)
- 与 SaaS 模板的映射表(参考的每个模块 → 新项目的落点)

### 向用户确认的决策(一次性问完)

- 新项目目录/名称;生产域名;积分/计费规则;API Key 是否现在提供;
  有疑问的能力(如模型视觉)**不要凭旧知识怀疑用户,用户实测可用即可用**。

---

## 三、阶段 1:脚手架(复制模板)

```bash
# Git Bash 下必须加 MSYS_NO_PATHCONV=1,否则反斜杠路径被转义,robocopy 报用法错误
MSYS_NO_PATHCONV=1 robocopy "D:\\<模板目录>" "D:\\<新项目目录>" /E \
  /XD node_modules .next .open-next .wrangler .git .vercel agent-worker \
  /XF package-lock.json /NFL /NDL /NJH /NJS /NP
# 退出码 1 = 复制成功(robocopy 语义);≥8 才是失败
```

排除说明:
- `agent-worker`:若新项目不需要独立 AI Agent(如浏览器侧工具循环的产品),整个目录不复制
- `.env.local` / `.dev.vars` 会被带过来(含密钥)——本地开发正好复用,**绝不 git add**

**本地开发依赖**(复制后第一时间):

```bash
cd <新项目目录>
bun add @ai-sdk/openai katex marked          # 按新项目需要
bun add -d @types/katex
bun install                                   # 装齐后 bunx 才会用本地 wrangler 4.172
```

⚠️ **没装依赖就跑 `bunx wrangler` 会拉最新版 → Node 版本报错**。

---

## 四、阶段 2:业务清理与品牌重塑

| 操作 | 命令/位置 |
|---|---|
| 删除旧业务路由 | `rm -rf src/app/<旧业务目录> src/app/api/<旧接口>` |
| 登录卡片移位 | `src/app/<旧业务>/login-card.tsx` → `src/components/login-card.tsx`,内部 `from "./actions"` 改 `from "@/app/<新业务>/actions"` |
| 品牌文案 | 落地页**整页重写**(不要用正则补丁,容易漏);导航栏品牌名;layout.tsx title;登录卡片副标题;页脚版权 |
| 导航栏 | 旧业务链接 → 新业务链接;没有 GitHub 仓库就删 GitHub 链接 |

落地页用整页重写时,**别忘 `import Link from "next/link"`**(页脚/CTA 用到),否则 build 报 `Cannot find name 'Link'`。

---

## 五、阶段 3:核心模块移植

### 5.1 纯 TS 工具模块 → 近乎原样复制

`lib/*.ts`、`geogebra.ts` 等**自包含模块直接 cp**,只改 import 路径。
经验:这类模块(SOLID 风格、零框架依赖)跨框架复制零成本。

### 5.2 入口组件(SolidJS → React 19)转换规则表

| SolidJS | React 19 |
|---|---|
| `createSignal(v)` | `useState(v)` |
| `createEffect(() => dep())` | `useEffect(() => {}, [dep])` |
| `onMount` | `useEffect(() => {}, [])` |
| `onCleanup(fn)` | useEffect 的 return fn |
| `<For each={xs}>{(x) => ...}</For>` | `xs.map(...)` |
| `<Show when={c}>` | `{c && ...}` / 三元 |
| `class=` | `className=` |
| `innerHTML={expr}` | `dangerouslySetInnerHTML={{ __html: expr }}` |
| `onInput` | `onChange` |
| signal 读取带 `()` | state 不带 `()`(注意回调闭包里用 setState 函数式更新) |
| `ref={el}`(直接赋值) | `ref={useRef}` / 受控 props |
| `style={{ "--x": v }}` | `style={{ ["--x" as string]: v }}` |

**移植铁律**:逻辑(状态流转/事件处理/错误降级)一行不改,只换视图语法。

### 5.3 AI 客户端(ai-client.ts)适配点

- 代理路径:`/llm-proxy` → `/api/llm-proxy`(Next App Router 路由)
- 去掉 `apiKey` 参数(Key 由服务端注入,前端传占位符 `server-injected`)
- AI SDK v6 → v7:`streamText/tools/stepCountIs/prepareStep/jsonSchema` 用法不变

---

## 六、阶段 4:服务端集成(/api/llm-proxy 路由)

移植 Pages Function 为 `app/api/llm-proxy/route.ts`,按序实现五段:

1. **登录门禁**:`auth()` 无 session → 401
2. **目标校验**:`x-target-url` 必须 https、host 白名单(含服务端 Base URL host)、正则拦内网
3. **积分扣费**:`DRAW_COST` 积分,余额不足 → 402 + 中文提示;通过则写流水
   (INSERT points_ledger,reason=`<业务>_spend`)
4. **Key 注入**:仅当目标 host === 服务端 Base URL host 时替换 `authorization`,否则透传
5. **SSE 惰性流透传**:只透传 `content-type/cache-control/x-request-id`,
   上游 body 包一层 `ReadableStream({ pull })`(直接透传在部分运行时 body 会为空);
   请求体限高 6MB(base64 图片会膨胀 1/3)

`json()` 辅助函数签名是 `(obj, status: number)`——**不要传 ResponseInit 对象**。

---

## 七、阶段 5:数据库

```bash
# 1. 新建独立 D1(每个新项目独立库,不与其它项目共用)
bunx wrangler d1 create <新库名>        # 记下 database_id 填入 wrangler.jsonc
# 2. 按序应用全部迁移(本地 + 远程)
for f in drizzle/000*.sql; do
  bunx wrangler d1 execute DATABASE --local  --file="$f" --yes
  bunx wrangler d1 execute <新库名> --remote --file="$f" -y
done
```

- 迁移文件若需**种子数据**(如积分规则默认值),直接把 `INSERT OR IGNORE` 追加到生成的 SQL 尾部再执行
- 生成新迁移:`bun run db:generate`(schema.ts 改完后)
- ⚠️ 全新库不要用 `drizzle-kit migrate` 走 journal(历史脏 journal 会报错),直接 wrangler 执行 SQL 文件
- ⚠️ miniflare 按 database_id 哈希存本地 sqlite——**改 database_id = 换新本地库**,需重跑迁移

---

## 八、阶段 6:配置

### wrangler.jsonc 要点

```jsonc
{
  "name": "<新项目名>",
  "routes": [{ "pattern": "<生产域名>", "custom_domain": true }],   // 全新子域名零冲突
  "vars": {
    "DRAW_COST": "10",                    // 业务计费
    "ADMIN_EMAILS": "<用户邮箱>",
    "TURNSTILE_SITE_KEY": "",             // 用户后续提供
    "MAIL_PROVIDER": "resend",
    "MAIL_FROM": "no-reply@<已验证域名>",
    "DEEPSEEK_BASE_URL": "https://api.deepseek.com/v1",
    "DEEPSEEK_MODEL": "deepseek-flash"
  },
  "send_email": [{ "name": "EMAIL" }],
  "d1_databases": [{ "binding": "DATABASE", "database_name": "...", "database_id": "..." }]
}
```

### secrets(一次性脚本,值从用户/旧项目取,不回显)

```bash
echo "<KEY>" | bunx wrangler secret put DEEPSEEK_API_KEY
echo "<KEY>" | bunx wrangler secret put MAIL_RESEND_API_KEY
openssl rand -base64 32 | bunx wrangler secret put AUTH_SECRET
# OAuth 凭据若同一 Google/GitHub 应用复用,直接抄旧项目 .dev.vars 的值
```

### 需要用户在控制台做的(部署后一次性告知)

| 平台 | 操作 |
|---|---|
| Google Console | 重定向 URI + JS 来源 加新域名 |
| GitHub OAuth App | 回调 URL 加新域名 |
| Turnstile(可选) | 站点 Hostnames 加新域名,然后提供两把 Key |
| DNS 冲突 | 目标主机名若挂在旧项目上:删旧 DNS 记录/移除旧项目自定义域,或换新子域名 |

---

## 九、阶段 7:构建与部署(踩坑速查表)

```bash
powershell -Command "Get-Process node,bun -ErrorAction SilentlyContinue | Stop-Process -Force"  # 先杀后台
NODE_OPTIONS="--max-old-space-size=2048" bun run deploy
```

| 症状 | 原因 | 解法 |
|---|---|---|
| 构建静默挂起几十分钟、CPU 满转 | 残留 `next dev` 并发写 `.next`;或(旧方案)next-on-pages 死循环 | 杀全部 node 再构建;换 OpenNext 后无此问题 |
| `heap out of memory` / `Re-embedded builtins: set permissions` / workerd `0x80000003` | 构建内存不足(4096 会超配) | `NODE_OPTIONS=--max-old-space-size=2048` |
| `bunx wrangler` 报 Node ≥22.19 | 拉了最新 wrangler | 先 `bun install` 用本地锁定的 4.172 |
| robocopy 用法报错 | Git Bash 转义了路径/参数 | 前缀 `MSYS_NO_PATHCONV=1`,路径用 `\\` |
| `Cannot find name 'Link'` 等缺导入 | 整页重写后漏 import | 补 `import Link from "next/link"` |
| `no-html-link-for-pages` lint 失败 | 内部跳转用了 `<a>` | 改 `next/link` 的 `<Link>` |
| 自定义域绑定报 `100117` | 主机名已有 DNS 记录(挂在旧项目) | 换全新子域名,或用户删记录后重部署 |
| 客户组件报 `inline "use server"` | 客户端组件里内联 Server Action | 移到 `actions.ts`(`"use server"` 文件) |
| eslint 报 `rule not found` | disable 注释引用未安装插件 | 删掉该注释 |
| `isolatedModules` 下类型重导出后本地不可用 | `export type {...} from` 不引入本地名 | 再补一行 `import type {...} from` |

---

## 十、阶段 8:验收

```bash
# 页面内容逐字验证(提取可见文本比对,不要只看 200)
curl -s https://<域名>/ | grep -oE ">[^<>]{4,60}<" | sed 's/^>//;s/<$//' | head -20
# 静态资源
curl -s -o /dev/null -w "%{http_code} %{size_download}B\n" https://<域名>/geogebra/deployggb.js
# 登录页三方式齐全
curl -s https://<域名>/draw | grep -oE "使用 Google 登录|使用 GitHub 登录|免费注册" | sort -u
```

**中文邮件测试不要用终端 curl 传中文**(GBK 乱码假阳性):
用 `bun -e` / Node `fetch` 发 JSON,或写临时文件 `curl --data-binary @file`。
若仍乱码:MIME body 改 **base64 编码**(`Content-Transfer-Encoding: base64`)——对所有中继最稳。

用户侧验收清单:登录(三种)→ 核心业务跑通 → 积分扣减 → 设置页改资料 → 管理后台统计。

---

## 十一、收尾

1. 本地 `git init -b main && git add -A && git commit`(先核对:`git ls-files | grep -iE "\.env\.local|\.dev\.vars"` 必须为空)
2. **不推 GitHub**(除非用户要求)
3. 更新 `README.md` 为新项目文档(技术栈表/架构图/部署指南)
4. 提醒用户控制台配置项(OAuth 回调/Turnstile/DNS)
5. 提醒密钥轮换:凡在聊天中明文出现过的 API Key,建议用户后续在服务商后台轮换

---

## 附:本次成功案例参数(几何画板)

- 目录 `D:\geometry-board` · Worker 名 `geometry-board`
- 域名 `geogebra.348349.xyz`(custom_domain,部署即绑)
- D1 `geometry-board-db` = `f58de5ef-9e55-4da5-89e2-5dd36f4cd8d3`(4 个迁移)
- 模型 `deepseek-flash` @ `https://api.deepseek.com/v1`(带视觉,可图片读题)
- 计费:每次 AI 发送扣 10 积分(`DRAW_COST`)
- 资产:public/geogebra 50MB(243 个文件)随 Worker 静态资产部署,上传约 4 分钟
- 构建耗时:next build 约 20~60 秒(需 2GB 堆),全量部署约 6 分钟
