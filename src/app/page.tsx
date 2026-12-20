import Link from "next/link";
import { sql } from "drizzle-orm";
import {
	ArrowUpRight,
	Bot,
	FileDown,
	Globe,
	Image as ImageIcon,
	Mail,
	MessageCircle,
	MessageSquare,
	MemoryStick,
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
		icon: ImageIcon,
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
		icon: FileDown,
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
	// 落地页对所有访客开放(登录用户也能看功能介绍与联系方式),不强制跳转
	const loggedIn = Boolean(session?.user);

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
							说人话,画数学
							<span className="bg-gradient-to-r from-indigo-500 via-violet-500 to-fuchsia-500 bg-clip-text text-transparent">
								{" "}
								AI 几何画板
							</span>
						</h1>
						<p className="mx-auto mt-6 max-w-2xl text-balance text-base leading-relaxed text-muted-foreground sm:text-lg">
							输入「画一个直角三角形,标出三个角的度数」,几秒后画板上出现标准图形,
							右侧同步给出解题思路与推导过程。支持上传题目照片读题,
							一键导出 .ggb / TikZ / SVG / PNG。
						</p>
						<div className="mt-10 flex flex-col items-center justify-center gap-3 sm:flex-row">
							<Button
								size="lg"
								asChild
								className="bg-gradient-to-r from-indigo-500 via-violet-500 to-fuchsia-500 text-white shadow-lg shadow-violet-500/25 hover:opacity-90"
							>
								<a href="/draw">
									<Sparkles className="h-4 w-4" />
									{loggedIn ? "进入画板" : "免费开始作图"}
								</a>
							</Button>
							<Button size="lg" variant="outline" asChild>
								<a href="#features">了解功能</a>
							</Button>
						</div>
						<p className="mt-4 text-xs text-muted-foreground">
							{loggedIn
								? `欢迎回来,点击「进入画板」继续创作`
								: "注册送 100 积分 · 每日登录再得 10 积分 · 无需信用卡"}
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
							<div className="text-3xl font-bold">10 积分</div>
							<div className="mt-1 text-sm text-muted-foreground">每次 AI 作图</div>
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
						<h2 className="text-3xl font-bold tracking-tight">为数学学习与教学而生</h2>
						<p className="mt-3 text-muted-foreground">
							作图、读题、讲解、导出,一个页面全部完成。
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
				{/* Contact */}
				<section id="contact" className="border-t border-border/60 bg-muted/40">
					<div className="mx-auto max-w-6xl px-4 py-24">
						<div className="mx-auto max-w-2xl text-center">
							<h2 className="text-3xl font-bold tracking-tight">联系我们</h2>
							<p className="mt-3 text-muted-foreground">
								使用问题、合作洽谈、功能建议,欢迎随时联系。
							</p>
						</div>
						<div className="mx-auto mt-10 max-w-2xl rounded-xl border border-border/60 bg-card p-8">
							<p className="text-sm leading-relaxed text-muted-foreground">
								本人梁工精心打造的开源 AI 工具与 Agent,覆盖 AI 视频生成、智能数据分析、
								电商优化、教育工具、GEO 搜索优化、Remotion 动画、HTML 加密、自动化客服
								等十余个领域,让 AI 技术真正赋能您的创意表达与工作效率提升。
							</p>
							<div className="mt-6 grid grid-cols-1 gap-3 sm:grid-cols-2">
								<a
									href="mailto:497070928@qq.com"
									className="group flex items-center gap-3 rounded-lg border border-border/60 bg-background p-4 transition-colors hover:border-violet-500/40"
								>
									<span className="flex h-9 w-9 items-center justify-center rounded-lg bg-violet-500/10 text-violet-600 dark:text-violet-300">
										<Mail className="h-4 w-4" />
									</span>
									<span className="min-w-0">
										<span className="block text-xs text-muted-foreground">邮箱</span>
										<span className="block truncate text-sm font-medium">497070928@qq.com</span>
									</span>
								</a>
								<div className="flex items-center gap-3 rounded-lg border border-border/60 bg-background p-4">
									<span className="flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-300">
										<MessageCircle className="h-4 w-4" />
									</span>
									<span className="min-w-0">
										<span className="block text-xs text-muted-foreground">微信</span>
										<span className="block truncate text-sm font-medium">nobodyhealme</span>
									</span>
								</div>
							</div>
							<div className="mt-6 text-center">
								<Button variant="outline" asChild>
									<a href="https://agents.liangdabiao.com/" target="_blank" rel="noopener noreferrer">
										了解更多开源 AI 工具与 Agent
										<ArrowUpRight className="h-4 w-4" />
									</a>
								</Button>
							</div>
						</div>
					</div>
				</section>
			</main>

			{/* Footer */}
			<footer className="border-t border-border/60 py-8">
				<div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-3 px-4 text-sm text-muted-foreground sm:flex-row">
					<span>© 2026 Geometry Board</span>
					<div className="flex gap-4">
						<Link href="/draw" className="transition-colors hover:text-foreground">
							开始作图
						</Link>
						<Link href="/#features" className="transition-colors hover:text-foreground">
							功能
						</Link>
						<Link href="/#contact" className="transition-colors hover:text-foreground">
							联系我们
						</Link>
						<Link href="/settings" className="transition-colors hover:text-foreground">
							设置
						</Link>
					</div>
				</div>
			</footer>
		</div>
	);
}
