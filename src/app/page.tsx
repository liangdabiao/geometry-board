import Link from "next/link";
import { redirect } from "next/navigation";
import { sql } from "drizzle-orm";
import {
	Bot,
	Globe,
	MemoryStick,
	MessageSquare,
	ShieldCheck,
	Sparkles,
} from "lucide-react";
import { auth } from "@/server/auth";
import { getDb } from "@/server/db";
import { users } from "@/server/db/schema";
import { SiteHeader } from "@/components/site-header";
import { Button } from "@/components/ui/button";

// request-dependent (session + D1) — never prerender at build time
export const dynamic = "force-dynamic";

const features = [
	{
		icon: MessageSquare,
		title: "自然语言作图",
		description: "说人话就能画:AI 把「画一个直角三角形标出角度」翻译成 GeoGebra 命令,当场成图。",
	},
	{
		icon: ShieldCheck,
		title: "图片读题",
		description: "上传题目照片,DeepSeek 视觉模型读图识条件,直接转化为标准图形。",
	},
	{
		icon: MemoryStick,
		title: "作品持久化",
		description: "画板内容自动保存到你的账号,换设备登录即可继续编辑。",
	},
	{
		icon: Bot,
		title: "讲解与推导",
		description: "不只是画图:AI 同步输出解题思路,数学公式用 KaTeX 精美渲染。",
	},
	{
		icon: Sparkles,
		title: "导出全家桶",
		description: "一键导出 .ggb / TikZ / SVG / PNG,直接放进 GeoGebra、LaTeX 或课件。",
	},
	{
		icon: Globe,
		title: "全球边缘网络",
		description: "Cloudflare Workers 驱动,300+ 节点就近响应,免运维免扩容。",
	},
];

export default async function Page() {
	const session = await auth();

	// 已登录用户直接进入工作台
	if (session?.user) {
		redirect("/chat");
	}

	const userCount = await getDb()
		.select({ count: sql<number>`count(*)`.mapWith(Number) })
		.from(users);

	return (
		<div className="flex min-h-screen flex-col bg-background">
			<SiteHeader />

			{/* Hero */}
			<main className="flex-1">
				<section className="relative overflow-hidden">
					<div
						aria-hidden
						className="pointer-events-none absolute inset-0 -z-10 bg-[radial-gradient(60%_50%_at_50%_0%,rgba(139,92,246,0.15),transparent)]"
					/>
					<div className="mx-auto max-w-6xl px-4 pb-20 pt-24 text-center sm:pt-32">
						<span className="inline-flex items-center gap-2 rounded-full border border-violet-500/30 bg-violet-500/10 px-3 py-1 text-xs font-medium text-violet-600 dark:text-violet-300">
							<Globe className="h-3.5 w-3.5" />
							GeoGebra 画板 · DeepSeek 驱动
						</span>
						<h1 className="mx-auto mt-6 max-w-3xl text-balance text-4xl font-bold leading-tight tracking-tight sm:text-6xl">
							你的专属
							<span className="bg-gradient-to-r from-indigo-500 via-violet-500 to-fuchsia-500 bg-clip-text text-transparent">
								{" "}
								AI Agent
							</span>
							,一步到位
						</h1>
						<p className="mx-auto mt-6 max-w-2xl text-balance text-base leading-relaxed text-muted-foreground sm:text-lg">
							输入「画一个直角三角形,标出三个角的度数」,几秒后画板上出现标准图形,
							右侧同步给出解题思路与推导过程。支持上传题目照片读题。
						</p>
						<div className="mt-10 flex flex-col items-center justify-center gap-3 sm:flex-row">
							<Button
								size="lg"
								asChild
								className="bg-gradient-to-r from-indigo-500 via-violet-500 to-fuchsia-500 text-white shadow-lg shadow-violet-500/25 hover:opacity-90"
							>
								<a href="/chat">
									<Sparkles className="h-4 w-4" />
									立即开始
								</a>
							</Button>
							<Button size="lg" variant="outline" asChild>
								<a href="#features">了解功能</a>
							</Button>
						</div>
						<p className="mt-4 text-xs text-muted-foreground">
							免费计划即可运行 · 无需信用卡
						</p>
					</div>
				</section>

				{/* Stats */}
				<section className="border-y border-border/60 bg-muted/40">
					<div className="mx-auto grid max-w-6xl grid-cols-1 gap-6 px-4 py-10 text-center sm:grid-cols-3">
						<div>
							<div className="text-3xl font-bold">{userCount[0]?.count ?? 0}</div>
							<div className="mt-1 text-sm text-muted-foreground">注册用户</div>
						</div>
						<div>
							<div className="text-3xl font-bold">1 : 1</div>
							<div className="mt-1 text-sm text-muted-foreground">每次作图 10 积分</div>
						</div>
						<div>
							<div className="text-3xl font-bold">300+</div>
							<div className="mt-1 text-sm text-muted-foreground">全球边缘节点</div>
						</div>
					</div>
				</section>

				{/* Features */}
				<section id="features" className="mx-auto max-w-6xl px-4 py-24">
					<div className="mx-auto max-w-2xl text-center">
						<h2 className="text-3xl font-bold tracking-tight">为 SaaS 而生的完整底座</h2>
						<p className="mt-3 text-muted-foreground">
							认证、数据库、AI Agent、边缘部署,开箱即用。
						</p>
					</div>
					<div className="mt-12 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
						{features.map(({ icon: Icon, title, description }) => (
							<div
								key={title}
								className="group rounded-xl border border-border/60 bg-card p-6 transition-all hover:-translate-y-1 hover:border-violet-500/40 hover:shadow-lg hover:shadow-violet-500/10"
							>
								<div className="flex h-10 w-10 items-center justify-center rounded-lg bg-violet-500/10 text-violet-600 transition-colors group-hover:bg-violet-500 group-hover:text-white dark:text-violet-300">
									<Icon className="h-5 w-5" />
								</div>
								<h3 className="mt-4 font-semibold">{title}</h3>
								<p className="mt-2 text-sm leading-relaxed text-muted-foreground">
									{description}
								</p>
							</div>
						))}
					</div>
				</section>
			</main>

			{/* Footer */}
			<footer className="border-t border-border/60 py-8">
				<div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-3 px-4 text-sm text-muted-foreground sm:flex-row">
					<span>© 2026 Cloudflare SaaS Stack</span>
					<div className="flex gap-4">
						<a
							href="https://github.com/liangdabiao/cloudflare-saas-stack"
							target="_blank"
							rel="noreferrer"
							className="transition-colors hover:text-foreground"
						>
							GitHub
						</a>
						<Link href="/chat" className="transition-colors hover:text-foreground">
							AI 聊天
						</Link>
					</div>
				</div>
			</footer>
		</div>
	);
}
