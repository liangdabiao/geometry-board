import { desc, eq, sql } from "drizzle-orm";
import { auth } from "@/server/auth";
import { getDb } from "@/server/db";
import { accounts, pointsLedger, users } from "@/server/db/schema";
import { getPointsConfig, listRecentLedger } from "@/server/points";
import { SiteHeader } from "@/components/site-header";
import { AdjustPointsCard, PointsAdminCard } from "./points-admin";

// request-dependent (session + D1) — never prerender at build time
export const dynamic = "force-dynamic";

export default async function AdminPage() {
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

	const db = getDb();
	const day = new Date().toISOString().slice(0, 10);

	const [totals] = await db
		.select({ totalUsers: sql<number>`count(*)`.mapWith(Number) })
		.from(users);
	const [todayUsage] = await db
		.select({
			messages: sql<number>`count(*)`.mapWith(Number),
			activeUsers: sql<number>`count(distinct ${pointsLedger.userId})`.mapWith(Number),
		})
		.from(pointsLedger)
		.where(sql`${pointsLedger.reason} = 'draw_spend' AND ${pointsLedger.day} = ${day}`);

	// 用户列表:基本信息 + 登录方式 + 今日用量
	const userRows = await db
		.select({
			id: users.id,
			name: users.name,
			email: users.email,
			hasPassword: users.passwordHash,
			todayCount: pointsLedger.id,
			provider: accounts.provider,
		})
		.from(users)
		.leftJoin(
			pointsLedger,
			sql`${pointsLedger.userId} = ${users.id} AND ${pointsLedger.reason} = 'draw_spend' AND ${pointsLedger.day} = ${day}`,
		)
		.leftJoin(accounts, sql`${accounts.userId} = ${users.id}`)
		.orderBy(desc(users.id))
		.limit(200);

	return (
		<div className="flex min-h-screen flex-col bg-background">
			<SiteHeader
				user={{ name: session.user.name, email: session.user.email }}
				isAdmin
			/>
			<main className="mx-auto w-full max-w-5xl flex-1 px-4 py-10">
				<h1 className="text-2xl font-bold tracking-tight">管理后台</h1>
				<p className="mt-1 text-sm text-muted-foreground">
					数据实时来自 Cloudflare D1 · 用量按 UTC 日期统计
				</p>

				<div className="mt-8 grid grid-cols-1 gap-4 sm:grid-cols-3">
					<StatCard label="注册用户" value={totals?.totalUsers ?? 0} />
					<StatCard label="今日作图次数" value={todayUsage?.messages ?? 0} />
					<StatCard label="今日活跃用户" value={todayUsage?.activeUsers ?? 0} />
				</div>

				<div className="mt-8 space-y-6">
					<PointsAdminCard config={await getPointsConfig()} />
					<AdjustPointsCard />
					<LedgerTable />
				</div>

				<div className="mt-8 overflow-x-auto rounded-xl border border-border/60 bg-card">
					<table className="w-full min-w-[640px] text-left text-sm">
						<thead className="border-b border-border/60 text-xs text-muted-foreground">
							<tr>
								<th className="px-4 py-3">用户</th>
								<th className="px-4 py-3">邮箱</th>
								<th className="px-4 py-3">登录方式</th>
								<th className="px-4 py-3">今日作图</th>
							</tr>
						</thead>
						<tbody>
							{userRows.map((u) => (
								<tr key={u.id} className="border-b border-border/40 last:border-0">
									<td className="px-4 py-3">{u.name ?? "—"}</td>
									<td className="px-4 py-3 text-muted-foreground">{u.email ?? "—"}</td>
									<td className="px-4 py-3">
										<span className="rounded-full bg-muted px-2 py-0.5 text-[11px]">
											{[...new Set([u.provider].filter(Boolean).map(String))].join("/") ||
												(u.hasPassword ? "email" : "—")}
										</span>
									</td>
									<td className="px-4 py-3">{u.todayCount ?? 0}</td>
								</tr>
							))}
							{userRows.length === 0 && (
								<tr>
									<td colSpan={4} className="px-4 py-8 text-center text-muted-foreground">
										暂无用户
									</td>
								</tr>
							)}
						</tbody>
					</table>
				</div>
			</main>
		</div>
	);
}

function StatCard({ label, value }: { label: string; value: number }) {
	return (
		<div className="rounded-xl border border-border/60 bg-card p-5 text-center">
			<div className="text-3xl font-bold">{value}</div>
			<div className="mt-1 text-sm text-muted-foreground">{label}</div>
		</div>
	);
}

async function LedgerTable() {
	const rows = await listRecentLedger(30);
	const reasonLabels: Record<string, string> = {
		register_bonus: "注册奖励",
		daily_login: "每日登录",
		admin_adjust: "管理员调整",
	};
	return (
		<div className="overflow-x-auto rounded-xl border border-border/60 bg-card">
			<div className="border-b border-border/60 px-4 py-3 text-sm font-semibold">
				积分流水(最近 30 条)
			</div>
			<table className="w-full min-w-[640px] text-left text-sm">
				<thead className="border-b border-border/60 text-xs text-muted-foreground">
					<tr>
						<th className="px-4 py-2.5">用户</th>
						<th className="px-4 py-2.5">类型</th>
						<th className="px-4 py-2.5">备注</th>
						<th className="px-4 py-2.5">变动</th>
						<th className="px-4 py-2.5">时间</th>
					</tr>
				</thead>
				<tbody>
					{rows.map((r) => (
						<tr key={r.id} className="border-b border-border/40 last:border-0">
							<td className="px-4 py-2.5">
								{r.userName ?? "—"}
								<span className="ml-1 text-xs text-muted-foreground">
									{r.userEmail ?? ""}
								</span>
							</td>
							<td className="px-4 py-2.5">
								<span className="rounded-full bg-muted px-2 py-0.5 text-[11px]">
									{reasonLabels[r.reason] ?? r.reason}
								</span>
							</td>
							<td className="px-4 py-2.5 text-muted-foreground">
								{r.description ?? "—"}
							</td>
							<td
								className={`px-4 py-2.5 font-bold tabular-nums ${
									r.amount >= 0 ? "text-emerald-600 dark:text-emerald-400" : "text-destructive"
								}`}
							>
								{r.amount >= 0 ? "+" : ""}
								{r.amount}
							</td>
							<td className="px-4 py-2.5 text-xs text-muted-foreground">
								{new Date(r.createdAt).toLocaleString()}
							</td>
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
	);
}

function isAdminEmail(email?: string | null): boolean {
	const list = (process.env.ADMIN_EMAILS ?? "")
		.split(",")
		.map((e) => e.trim().toLowerCase())
		.filter(Boolean);
	return Boolean(email) && list.includes(email!.toLowerCase());
}
