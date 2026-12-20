import { eq } from "drizzle-orm";
import { auth } from "@/server/auth";
import { getDb } from "@/server/db";
import { users } from "@/server/db/schema";
import { getBalance, listUserLedger } from "@/server/points";
import { SiteHeader } from "@/components/site-header";
import { logoutAction } from "@/app/draw/actions";
import { SettingsClient } from "./settings-client";
import { PointsCard } from "./points-card";

// request-dependent (session + D1) — never prerender at build time
export const dynamic = "force-dynamic";

export default async function SettingsPage() {
	const session = await auth();
	if (!session?.user?.id) {
		return (
			<div className="flex min-h-screen flex-col items-center justify-center bg-background text-muted-foreground">
				请先从首页登录
			</div>
		);
	}

	const db = getDb();
	const [user] = await db
		.select({
			name: users.name,
			image: users.image,
			email: users.email,
			passwordHash: users.passwordHash,
		})
		.from(users)
		.where(eq(users.id, session.user.id))
		.limit(1);

	const isAdmin = isAdminEmail(session.user?.email);

	return (
		<div className="flex min-h-screen flex-col bg-background">
			<SiteHeader
				user={{ name: user?.name, email: user?.email ?? session.user.email }}
				isAdmin={isAdmin}
				logoutAction={logoutAction}
			/>
			<main className="mx-auto w-full max-w-2xl flex-1 px-4 py-10">
				<h1 className="text-2xl font-bold tracking-tight">个人设置</h1>
				<p className="mt-1 text-sm text-muted-foreground">
					邮箱:{user?.email ?? session.user.email}(不可修改)
				</p>
					<SettingsClient
					initialName={user?.name ?? ""}
					initialImage={user?.image ?? ""}
					hasPassword={Boolean(user?.passwordHash)}
					loginMethod={user?.passwordHash ? "password" : "oauth"}
				/>
				<PointsSection userId={session.user.id} isAdmin={isAdmin} />
			</main>
		</div>
	);
}

async function PointsSection({
	userId,
	isAdmin,
}: {
	userId: string;
	isAdmin: boolean;
}) {
	const balance = await getBalance(userId);
	const ledger = await listUserLedger(userId, 50);
	return (
		<div className="space-y-6">
			<PointsCard balance={balance} ledger={ledger} />
			{isAdmin && (
				<p className="text-xs text-muted-foreground">
					管理员提示:积分规则与单用户调整请前往 <a className="text-violet-500 hover:underline" href="/admin">管理后台</a>。
				</p>
			)}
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
