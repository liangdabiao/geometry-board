import NextAuth from "next-auth";
import type { Session } from "next-auth";
import Google from "next-auth/providers/google";
import GitHub from "next-auth/providers/github";
import Credentials from "next-auth/providers/credentials";
import { DrizzleAdapter } from "@auth/drizzle-adapter";
import { eq } from "drizzle-orm";
import { getDb } from "./db";
import { users } from "./db/schema";
import { verifyPassword } from "@/lib/password";

// NextAuth is initialized lazily on first use so that the D1 binding (which
// needs a request context via getCloudflareContext) is resolved at request
// time, not at module load. The beta's own types are strict/overloaded, so
// the thin wrappers below are typed pragmatically.
let cached: ReturnType<typeof init> | undefined;
function init() {
	const providers: any[] = [Google];

	// GitHub sign-in is only offered when its credentials are configured
	if (process.env.AUTH_GITHUB_ID && process.env.AUTH_GITHUB_SECRET) {
		providers.push(GitHub);
	}

	// email + password sign-in (registration handled by /api/auth/register)
	providers.push(
		Credentials({
			credentials: {
				email: { label: "邮箱", type: "email" },
				password: { label: "密码", type: "password" },
			},
			authorize: async (credentials) => {
				const email = String(credentials?.email ?? "")
					.trim()
					.toLowerCase();
				const password = String(credentials?.password ?? "");
				if (!email || !password) return null;

				const [user] = await getDb()
					.select()
					.from(users)
					.where(eq(users.email, email))
					.limit(1);

				if (!user?.passwordHash) return null; // OAuth-only account
				const ok = await verifyPassword(password, user.passwordHash);
				if (!ok) return null;

				return {
					id: user.id,
					name: user.name,
					email: user.email,
					image: user.image,
				};
			},
		}),
	);

	return NextAuth({
		trustHost: true,
		adapter: DrizzleAdapter(getDb()),
		providers,
		// credentials 登录只支持 JWT 会话;OAuth 用户仍会通过 adapter 落库
		session: { strategy: "jwt" },
		// 每日登录奖励:三种登录方式统一在真实 sign-in 事件发放(按天去重)
		events: {
			signIn: async ({ user }) => {
				if (!user?.id) return;
				try {
					const { grantDailyLoginBonus } = await import("@/server/points");
					await grantDailyLoginBonus(user.id);
				} catch (e) {
					console.error("daily login bonus failed:", e);
				}
			},
		},
	});
}

function instance() {
	if (!cached) cached = init();
	return cached;
}

export const handlers = {
	GET: (...args: any[]) => (instance().handlers.GET as any)(...args),
	POST: (...args: any[]) => (instance().handlers.POST as any)(...args),
};

export const auth = (...args: any[]) =>
	(instance().auth as any)(...args) as Promise<Session | null>;

export const signIn = (...args: any[]) => (instance().signIn as any)(...args);

export const signOut = (...args: any[]) => (instance().signOut as any)(...args);
