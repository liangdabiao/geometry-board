import { desc, eq } from "drizzle-orm";
import { auth } from "@/server/auth";
import { getDb } from "@/server/db";
import { drawings } from "@/server/db/schema";
import { SiteHeader } from "@/components/site-header";
import { logoutAction } from "@/app/draw/actions";
import { DrawingsClient } from "./drawings-client";

// request-dependent (session + D1) — never prerender at build time
export const dynamic = "force-dynamic";

export default async function DrawingsPage() {
	const session = await auth();
	if (!session?.user?.id) {
		return (
			<div className="flex min-h-screen flex-col items-center justify-center bg-background text-muted-foreground">
				请先从首页登录
			</div>
		);
	}

	const db = getDb();
	const rows = await db
		.select({
			id: drawings.id,
			title: drawings.title,
			thumb: drawings.thumb,
			createdAt: drawings.createdAt,
			updatedAt: drawings.updatedAt,
		})
		.from(drawings)
		.where(eq(drawings.userId, session.user.id))
		.orderBy(desc(drawings.updatedAt))
		.limit(200);

	const isAdmin = isAdminEmail(session.user?.email);

	return (
		<div className="flex min-h-screen flex-col bg-background">
			<SiteHeader
				user={{ name: session.user.name, email: session.user.email }}
				isAdmin={isAdmin}
				logoutAction={logoutAction}
			/>
			<main className="mx-auto w-full max-w-5xl flex-1 px-4 py-10">
				<div className="flex items-center justify-between">
					<div>
						<h1 className="text-2xl font-bold tracking-tight">我的作品</h1>
						<p className="mt-1 text-sm text-muted-foreground">
							共 {rows.length} 幅 · 在画板中的内容会自动保存到这里
						</p>
					</div>
					<a
						href="/draw"
						className="rounded-lg bg-gradient-to-r from-indigo-500 via-violet-500 to-fuchsia-500 px-4 py-2 text-sm font-medium text-white hover:opacity-90"
					>
						＋ 新建画板
					</a>
				</div>
				<DrawingsClient
					initial={rows.map((r) => ({
						id: r.id,
						title: r.title,
						thumb: r.thumb,
						updatedAt:
							r.updatedAt instanceof Date
								? r.updatedAt.toISOString()
								: String(r.updatedAt),
					}))}
				/>
			</main>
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
