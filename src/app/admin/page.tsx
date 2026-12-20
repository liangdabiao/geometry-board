import Link from "next/link";
import { and, desc, eq, sql } from "drizzle-orm";
import { auth } from "@/server/auth";
import { getDb } from "@/server/db";
import { pointsLedger, users } from "@/server/db/schema";
import { getPointsConfig, listLedgerPaged, listUsersDetailed } from "@/server/points";
import { SiteHeader } from "@/components/site-header";
import { AdjustPointsCard, PointsAdminCard } from "./points-admin";

// request-dependent (session + D1) — never prerender at build time
export const dynamic = "force-dynamic";

const LEDGER_PAGE_SIZE = 30;

const TABS = [
	{ key: "overview", label: "概览" },
	{ key: "users", label: "用户" },
	{ key: "ledger", label: "积分流水" },
	{ key: "settings", label: "设置" },
] as const;

type TabKey = (typeof TABS)[number]["key"];

function fmtUtc(ms: number | Date | null): string {
	if (!ms) return "—";
	const d = typeof ms === "number" ? new Date(ms) : ms;
	return `${d.toISOString().slice(0, 16).replace("T", " ")} UTC`;
}

export default async function AdminPage({
	searchParams,
}: {
	searchParams: Promise<{ tab?: string; page?: string }>;
}) {
	const session = await auth();
	const isAdmin = isAdminEmail(session?.user?.email);

	if (!session?.user?.id) {
		return (
			<div className="flex min-h-screen flex-col items-center justify-center bg-background text-muted-foreground">
				请先从首页登录
			</div>
		);
	}
	if (!isAdmin) {
		return (
			<div className="flex min-h-screen flex-col bg-background">
				<SiteHeader user={{ name: session.user.name, email: session.user.email }} />
				<main className="flex flex-1 items-center justify-center text-muted-foreground">
					403 — 此页面仅管理员可见
				</main>
			</div>
		);
	}

	const sp = await searchParams;
	const tab: TabKey = TABS.some((t) => t.key === sp.tab) ? (sp.tab as TabKey) : "overview";
	const page = Math.max(1, Number.parseInt(sp.page ?? "1", 10) || 1);

	return (
		<div className="flex min-h-screen flex-col bg-background">
			<SiteHeader
				user={{ name: session.user.name, email: session.user.email }}
				isAdmin
			/>
			<main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8">
				<div className="flex flex-wrap items-end justify-between gap-3">
					<div>
						<h1 className="text-2xl font-bold tracking-tight">管理后台</h1>
						<p className="mt-1 text-sm text-muted-foreground">
							数据实时来自 Cloudflare D1 · 用量按 UTC 日期统计
						</p>
					</div>
					{/* 页签导航(URL 驱动,可分享/刷新保持) */}
					<nav className="flex gap-1 rounded-lg border border-border/60 bg-card p-1">
						{TABS.map((t) => (
							<Link
								key={t.key}
								href={`/admin?tab=${t.key}`}
								className={`rounded-md px-4 py-1.5 text-sm transition-colors ${
									tab === t.key
										? "bg-gradient-to-r from-indigo-500 via-violet-500 to-fuchsia-500 font-medium text-white"
										: "text-muted-foreground hover:bg-muted hover:text-foreground"
								}`}
							>
								{t.label}
							</Link>
						))}
					</nav>
				</div>

				<div className="mt-8">
					{tab === "overview" && <OverviewTab />}
					{tab === "users" && <UsersTab />}
					{tab === "ledger" && <LedgerTab page={page} />}
					{tab === "settings" && <SettingsTab />}
				</div>
			</main>
		</div>
	);
}

/* ─────────────── 概览 ─────────────── */

async function OverviewTab() {
	const db = getDb();
	const day = new Date().toISOString().slice(0, 10);

	const [totals] = await db
		.select({ totalUsers: sql<number>`count(*)`.mapWith(Number) })
		.from(users);
	const [todayUsage] = await db
		.select({
			draws: sql<number>`count(*)`.mapWith(Number),
			activeUsers: sql<number>`count(distinct ${pointsLedger.userId})`.mapWith(Number),
		})
		.from(pointsLedger)
		.where(sql`${pointsLedger.reason} = 'draw_spend' AND ${pointsLedger.day} = ${day}`);
	const [todayBonus] = await db
		.select({
			registered: sql<number>`count(distinct ${pointsLedger.userId})`.mapWith(Number),
			granted: sql<number>`coalesce(sum(${pointsLedger.amount}), 0)`.mapWith(Number),
		})
		.from(pointsLedger)
		.where(sql`${pointsLedger.reason} IN ('register_bonus', 'daily_login') AND ${pointsLedger.day} = ${day}`);
	const [pool] = await db
		.select({ total: sql<number>`coalesce(sum(${pointsLedger.amount}), 0)`.mapWith(Number) })
		.from(pointsLedger);

	// 今日注册名单(注册奖励按天去重,即今日新用户)
	const regToday = await db
		.select({
			name: users.name,
			email: users.email,
			at: pointsLedger.createdAt,
		})
		.from(pointsLedger)
		.innerJoin(users, eq(users.id, pointsLedger.userId))
		.where(and(eq(pointsLedger.reason, "register_bonus"), eq(pointsLedger.day, day)))
		.orderBy(desc(pointsLedger.createdAt))
		.limit(50);

	return (
		<div className="space-y-8">
			<div className="grid grid-cols-2 gap-4 lg:grid-cols-3">
				<StatCard label="注册用户" value={totals?.totalUsers ?? 0} />
				<StatCard label="今日注册" value={todayBonus?.registered ?? 0} accent />
				<StatCard label="今日活跃用户" value={todayUsage?.activeUsers ?? 0} accent />
				<StatCard label="今日作图次数" value={todayUsage?.draws ?? 0} />
				<StatCard label="今日发放积分" value={todayBonus?.granted ?? 0} />
				<StatCard label="积分总池(未消耗)" value={pool?.total ?? 0} />
			</div>

			<div className="overflow-x-auto rounded-xl border border-border/60 bg-card">
				<div className="flex items-center justify-between border-b border-border/60 px-4 py-3 text-sm font-semibold">
					<span>今日注册用户({regToday.length})</span>
					<Link href="/admin?tab=users" className="text-xs font-normal text-violet-500 hover:underline">
						查看全部用户 →
					</Link>
				</div>
				<table className="w-full min-w-[560px] text-left text-sm">
					<thead className="border-b border-border/60 text-xs text-muted-foreground">
						<tr>
							<th className="px-4 py-2.5">昵称</th>
							<th className="px-4 py-2.5">邮箱</th>
							<th className="px-4 py-2.5">注册时间(UTC)</th>
						</tr>
					</thead>
					<tbody>
						{regToday.map((r, i) => (
							<tr key={i} className="border-b border-border/40 last:border-0">
								<td className="px-4 py-2.5">{r.name ?? "—"}</td>
								<td className="px-4 py-2.5 text-muted-foreground">{r.email ?? "—"}</td>
								<td className="px-4 py-2.5 text-xs text-muted-foreground">{fmtUtc(r.at)}</td>
							</tr>
						))}
						{regToday.length === 0 && (
							<tr>
								<td colSpan={3} className="px-4 py-8 text-center text-muted-foreground">
									今天还没有新注册
								</td>
							</tr>
						)}
					</tbody>
				</table>
			</div>
		</div>
	);
}

/* ─────────────── 用户 ─────────────── */

async function UsersTab() {
	const rows = await listUsersDetailed();

	return (
		<div className="overflow-x-auto rounded-xl border border-border/60 bg-card">
			<div className="flex items-center justify-between border-b border-border/60 px-4 py-3 text-sm font-semibold">
				<span>用户列表({rows.length})</span>
				<span className="text-xs font-normal text-muted-foreground">
					注册日期来自积分账本(UTC);显示前 500 条
				</span>
			</div>
			<table className="w-full min-w-[860px] text-left text-sm">
				<thead className="border-b border-border/60 text-xs text-muted-foreground">
					<tr>
						<th className="px-4 py-2.5">昵称</th>
						<th className="px-4 py-2.5">邮箱</th>
						<th className="px-4 py-2.5">登录方式</th>
						<th className="px-4 py-2.5">注册日期</th>
						<th className="px-4 py-2.5">积分余额</th>
						<th className="px-4 py-2.5">今日作图</th>
						<th className="px-4 py-2.5">最近活跃(UTC)</th>
					</tr>
				</thead>
				<tbody>
					{rows.map((u) => (
						<tr key={u.id} className="border-b border-border/40 last:border-0">
							<td className="px-4 py-2.5">{u.name ?? "—"}</td>
							<td className="px-4 py-2.5 text-muted-foreground">{u.email ?? "—"}</td>
							<td className="px-4 py-2.5">
								<div className="flex flex-wrap gap-1">
									{u.loginMethods.length > 0 ? (
										u.loginMethods.map((m) => (
											<span
												key={m}
												className="rounded-full bg-muted px-2 py-0.5 text-[11px]"
											>
												{m}
											</span>
										))
									) : (
										<span className="text-xs text-muted-foreground">—</span>
									)}
								</div>
							</td>
							<td className="px-4 py-2.5 text-xs text-muted-foreground">
								{u.registeredDay ?? "—"}
							</td>
							<td className="px-4 py-2.5 font-bold tabular-nums">{u.balance}</td>
							<td className="px-4 py-2.5 tabular-nums">
								{u.drawsToday > 0 ? (
									<span className="rounded-full bg-violet-500/10 px-2 py-0.5 text-xs font-medium text-violet-600 dark:text-violet-300">
										{u.drawsToday}
									</span>
								) : (
									<span className="text-muted-foreground">0</span>
								)}
							</td>
							<td className="px-4 py-2.5 text-xs text-muted-foreground">
								{fmtUtc(u.lastActiveAt)}
							</td>
						</tr>
					))}
					{rows.length === 0 && (
						<tr>
							<td colSpan={7} className="px-4 py-8 text-center text-muted-foreground">
								暂无用户
							</td>
						</tr>
					)}
				</tbody>
			</table>
		</div>
	);
}

/* ─────────────── 积分流水(分页) ─────────────── */

const REASON_LABELS: Record<string, string> = {
	register_bonus: "注册奖励",
	daily_login: "每日登录",
	admin_adjust: "管理员调整",
	draw_spend: "AI 作图",
};

async function LedgerTab({ page }: { page: number }) {
	const { rows, total } = await listLedgerPaged(page, LEDGER_PAGE_SIZE);
	const totalPages = Math.max(1, Math.ceil(total / LEDGER_PAGE_SIZE));

	return (
		<div className="space-y-4">
			<div className="overflow-x-auto rounded-xl border border-border/60 bg-card">
				<div className="flex items-center justify-between border-b border-border/60 px-4 py-3 text-sm font-semibold">
					<span>积分流水</span>
					<span className="text-xs font-normal text-muted-foreground">
						共 {total} 条 · 第 {page}/{totalPages} 页
					</span>
				</div>
				<table className="w-full min-w-[640px] text-left text-sm">
					<thead className="border-b border-border/60 text-xs text-muted-foreground">
						<tr>
							<th className="px-4 py-2.5">用户</th>
							<th className="px-4 py-2.5">类型</th>
							<th className="px-4 py-2.5">备注</th>
							<th className="px-4 py-2.5">变动</th>
							<th className="px-4 py-2.5">时间(UTC)</th>
						</tr>
					</thead>
					<tbody>
						{rows.map((r) => (
							<tr key={r.id} className="border-b border-border/40 last:border-0">
								<td className="px-4 py-2.5">
									{r.userName ?? "—"}
									<span className="ml-1 text-xs text-muted-foreground">{r.userEmail ?? ""}</span>
								</td>
								<td className="px-4 py-2.5">
									<span
										className={`rounded-full px-2 py-0.5 text-[11px] ${
											r.amount >= 0 ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400" : "bg-muted"
										}`}
									>
										{REASON_LABELS[r.reason] ?? r.reason}
									</span>
								</td>
								<td className="px-4 py-2.5 text-muted-foreground">{r.description ?? "—"}</td>
								<td
									className={`px-4 py-2.5 font-bold tabular-nums ${
										r.amount >= 0 ? "text-emerald-600 dark:text-emerald-400" : "text-destructive"
									}`}
								>
									{r.amount >= 0 ? "+" : ""}
									{r.amount}
								</td>
								<td className="px-4 py-2.5 text-xs text-muted-foreground">{fmtUtc(r.createdAt)}</td>
							</tr>
						))}
						{rows.length === 0 && (
							<tr>
								<td colSpan={5} className="px-4 py-8 text-center text-muted-foreground">
									暂无积分流水
								</td>
							</tr>
						)}
					</tbody>
				</table>
			</div>
			{/* 翻页 */}
			<div className="flex items-center justify-center gap-3 text-sm">
				{page > 1 ? (
					<Link
						href={`/admin?tab=ledger&page=${page - 1}`}
						className="rounded-md border border-border/60 px-3 py-1.5 transition-colors hover:border-violet-500/40"
					>
						← 上一页
					</Link>
				) : (
					<span className="rounded-md border border-border/40 px-3 py-1.5 text-muted-foreground/50">
						← 上一页
					</span>
				)}
				<span className="text-muted-foreground">
					{page} / {totalPages}
				</span>
				{page < totalPages ? (
					<Link
						href={`/admin?tab=ledger&page=${page + 1}`}
						className="rounded-md border border-border/60 px-3 py-1.5 transition-colors hover:border-violet-500/40"
					>
						下一页 →
					</Link>
				) : (
					<span className="rounded-md border border-border/40 px-3 py-1.5 text-muted-foreground/50">
						下一页 →
					</span>
				)}
			</div>
		</div>
	);
}

/* ─────────────── 设置 ─────────────── */

async function SettingsTab() {
	const config = await getPointsConfig();
	return (
		<div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
			<PointsAdminCard config={config} />
			<AdjustPointsCard />
		</div>
	);
}

function StatCard({
	label,
	value,
	accent,
}: {
	label: string;
	value: number;
	accent?: boolean;
}) {
	return (
		<div
			className={`rounded-xl border p-5 text-center ${
				accent
					? "border-violet-500/40 bg-violet-500/5"
					: "border-border/60 bg-card"
			}`}
		>
			<div className="text-3xl font-bold">{value}</div>
			<div className="mt-1 text-sm text-muted-foreground">{label}</div>
		</div>
	);
}

function isAdminEmail(email?: string | null): boolean {
	const list = (process.env.ADMIN_EMAILS ?? "")
		.split(",")
		.map((e) => e.trim().toLowerCase())
		.filter(Boolean);
	return Boolean(email) && list.includes(email!.toLowerCase());
}
