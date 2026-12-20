import { eq } from "drizzle-orm";
import { auth } from "@/server/auth";
import { getDb } from "@/server/db";
import { users } from "@/server/db/schema";
import { getBalance } from "@/server/points";
import { signAgentToken } from "@/lib/agent-token";
import { SiteHeader } from "@/components/site-header";
import { LoginCard } from "@/components/login-card";
import { DrawWorkspace } from "./draw-workspace";
import { logoutAction } from "./actions";

// request-dependent (session + D1) — never prerender at build time
export const dynamic = "force-dynamic";

export default async function DrawPage({
	searchParams,
}: {
	searchParams: Promise<{ drawing?: string }>;
}) {
	const session = await auth();

	if (!session?.user?.id) {
		const githubEnabled = Boolean(
			process.env.AUTH_GITHUB_ID && process.env.AUTH_GITHUB_SECRET,
		);
		const turnstileSiteKey = process.env.TURNSTILE_SITE_KEY || undefined;
		return (
			<div className="flex min-h-screen flex-col bg-background">
				<SiteHeader />
				<main className="flex flex-1 items-center justify-center px-4 py-10">
					<LoginCard githubEnabled={githubEnabled} turnstileSiteKey={turnstileSiteKey} />
				</main>
			</div>
		);
	}

	const userId = session.user.id;
	const isAdmin = isAdminEmail(session.user?.email);

	const db = getDb();
	const [user] = await db
		.select({ name: users.name, image: users.image })
		.from(users)
		.where(eq(users.id, userId))
		.limit(1);

	const balance = await getBalance(userId);

	// Sign a token so /api/llm-proxy can associate the browser AI loop with
	// this account (same HMAC bridge pattern as the chat agent).
	const secret = process.env.AUTH_SECRET ?? "";
	const token = secret ? await signAgentToken(userId, secret) : "";

	const sp = await searchParams;
	const initialDrawingId = typeof sp.drawing === "string" ? sp.drawing : undefined;

	return (
		<div className="flex h-screen flex-col overflow-hidden bg-background">
			<SiteHeader
				user={{ name: user?.name, email: session.user.email }}
				isAdmin={isAdmin}
				logoutAction={logoutAction}
			/>
			<DrawWorkspace
				userId={userId}
				userName={user?.name ?? session.user.email ?? "friend"}
				token={token}
				pointsBalance={balance}
				initialDrawingId={initialDrawingId}
			/>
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
