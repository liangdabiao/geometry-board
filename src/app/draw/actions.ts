"use server";

import { eq, sql } from "drizzle-orm";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { auth } from "@/server/auth";
import { getDb } from "@/server/db";
import { pointsLedger, users } from "@/server/db/schema";
import { hashPassword } from "@/lib/password";
import { sendCode, verifyCode } from "@/server/verification";

const registerSchema = z.object({
	name: z.string().trim().min(1, "昵称不能为空").max(50),
	email: z.string().trim().toLowerCase().email("邮箱格式不正确"),
	password: z.string().min(8, "密码至少 8 位").max(100),
});

// 邮箱验证码总开关:仅当 REQUIRE_EMAIL_VERIFICATION=true 时强制验证。
// 邮件服务未就绪(如 Resend 域名未通过)期间保持关闭,注册即视为已验证。
function verificationRequired(): boolean {
	return process.env.REQUIRE_EMAIL_VERIFICATION === "true";
}

// 退出登录:直接清除 Auth.js 会话 cookie(不走 signOut() action,
// 与 credentials 的 signIn 一样在 OpenNext 下会挂起;纯 cookie 操作可靠)。
// 注意: __Secure- 前缀 cookie 必须用带 secure:true 的 set 过期才能删除,
// cookies().delete() 在 Next 15 下会被浏览器拒绝。
export async function logoutAction(): Promise<void> {
	const jar = await cookies();
	const expiredSecure = {
		path: "/",
		expires: new Date(0),
		httpOnly: true,
		secure: true,
		sameSite: "lax" as const,
	};
	jar.set("__Secure-authjs.session-token", "", expiredSecure);
	jar.set("__Secure-authjs.callback-url", "", expiredSecure);
	jar.set("authjs.session-token", "", { ...expiredSecure, secure: false });
	redirect("/draw");
}

// 注册奖励(按用户+原因+日期唯一索引去重,天然幂等);失败不阻塞注册
async function grantRegisterBonusSafe(email: string): Promise<void> {
	try {
		const [row] = await getDb()
			.select({ id: users.id })
			.from(users)
			.where(eq(users.email, email))
			.limit(1);
		if (row) {
			const { grantRegisterBonus } = await import("@/server/points");
			await grantRegisterBonus(row.id);
		}
	} catch (e) {
		console.error("register bonus failed:", e);
	}
}

// Turnstile 人机验证:未配置 SECRET 时自动跳过(本地开发友好)。
// 每个一次性 token 会被 siteverify 消费,提交失败后前端需 reset 重验。
async function verifyTurnstile(
	token: FormDataEntryValue | null,
): Promise<string | null> {
	const secret = process.env.TURNSTILE_SECRET_KEY;
	if (!secret) return null; // not configured → skip
	if (!token) return "请先完成人机验证";
	const res = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
		method: "POST",
		headers: { "content-type": "application/x-www-form-urlencoded" },
		body: new URLSearchParams({ secret, response: String(token) }),
	});
	const data = (await res.json()) as { success?: boolean };
	return data.success ? null : "人机验证未通过,请刷新重试";
}

// 邮箱密码登录走 HTTP 端点(Auth.js 回调无 Turnstile 钩子),因此在调用前
// 用本 action 单独消费 token 完成校验;未启用 Turnstile(无 SECRET)时直通。
export async function turnstileGate(
	token: string,
): Promise<{ error?: string }> {
	const err = await verifyTurnstile(token);
	return err ? { error: err } : {};
}

// 发送作图请求前的计费+票据:一次用户发送只扣一次费。工具循环内的
// 后续 LLM 请求凭本票据在 llm-proxy 免扣放行(修复:此前每个 step 都扣
// 10 分,余额不足时循环中途 402,图形画完但解释文字丢失)。
export async function beginDrawRun(): Promise<{
	error?: string;
	ticket?: string;
	balance?: number;
}> {
	const session = await auth();
	const userId = session?.user?.id;
	if (!userId) return { error: "请先登录后再使用 AI 作图" };

	const cost = Number(process.env.DRAW_COST ?? "10");
	if (!Number.isInteger(cost) || cost <= 0) {
		return { error: "DRAW_COST 配置非法" };
	}
	const day = new Date().toISOString().slice(0, 10);
	const db = getDb();
	const [user] = await db
		.select({ id: users.id })
		.from(users)
		.where(eq(users.id, userId))
		.limit(1);
	if (!user) return { error: "用户不存在" };

	const [balanceRow] = await db
		.select({
			balance: sql<number>`coalesce(sum(${pointsLedger.amount}), 0)`.mapWith(Number),
		})
		.from(pointsLedger)
		.where(eq(pointsLedger.userId, userId));
	const balance = balanceRow?.balance ?? 0;
	if (balance < cost) {
		return {
			error: `积分不足:本次作图需要 ${cost} 积分,当前余额 ${balance}。每日登录可领取积分。`,
			balance,
		};
	}
	await db.insert(pointsLedger).values({
		userId,
		amount: -cost,
		reason: "draw_spend",
		day,
		description: "AI 几何作图",
	});

	const { issueRunTicket } = await import("@/server/draw-run");
	const ticket = (process.env.AUTH_SECRET ?? "") ? await issueRunTicket(userId) : "";
	return { ticket, balance: balance - cost };
}

// 注册:校验表单 → 创建账号 → (视开关)发验证码或直接视为已验证。
// 登录由客户端走 Auth.js HTTP 端点(server action 内 signIn 在 OpenNext 下会挂起)。
export async function startRegister(
	formData: FormData,
): Promise<{ error?: string; ok?: boolean; email?: string; verified?: boolean }> {
	const tsError = await verifyTurnstile(formData.get("turnstileToken"));
	if (tsError) return { error: tsError };

	const parsed = registerSchema.safeParse({
		name: formData.get("name"),
		email: formData.get("email"),
		password: formData.get("password"),
	});
	if (!parsed.success) {
		return { error: parsed.error.issues[0]?.message ?? "输入不合法" };
	}
	const { name, email, password } = parsed.data;

	const db = getDb();
	const [existing] = await db
		.select({
			id: users.id,
			emailVerified: users.emailVerified,
		})
		.from(users)
		.where(eq(users.email, email))
		.limit(1);

	if (existing?.emailVerified) {
		return { error: "该邮箱已被注册,请直接登录" };
	}

	// 验证开关关闭:注册即视为已验证;开启:置 NULL 走验证码流程
	const emailVerified = verificationRequired() ? null : new Date();
	const hash = await hashPassword(password);
	if (existing) {
		await db
			.update(users)
			.set({ name, passwordHash: hash, emailVerified })
			.where(eq(users.id, existing.id));
	} else {
		await db
			.insert(users)
			.values({ name, email, passwordHash: hash, emailVerified });
	}

	if (verificationRequired()) {
		const sendRes = await sendCode("register", email);
		if (sendRes.error) return { error: sendRes.error };
		return { ok: true, email };
	}

	await grantRegisterBonusSafe(email);
	return { ok: true, email, verified: true };
}

// 重发验证码(不重复创建账号)
export async function resendEmailCode(
	formData: FormData,
): Promise<{ error?: string; ok?: boolean }> {
	const email = String(formData.get("email") ?? "").trim().toLowerCase();
	if (!email) return { error: "缺少邮箱" };
	const sendRes = await sendCode("register", email);
	if (sendRes.error) return { error: sendRes.error };
	return { ok: true };
}

// 验证码校验 + 标记已验证;登录同样由客户端走 HTTP 端点完成
export async function verifyRegisterCode(
	formData: FormData,
): Promise<{ error?: string; ok?: boolean }> {
	const email = String(formData.get("email") ?? "").trim().toLowerCase();
	const code = String(formData.get("code") ?? "");
	if (!email || !code) return { error: "参数不完整" };

	const check = await verifyCode("register", email, code);
	if (!check.ok) return { error: "验证码错误或已过期" };

	const db = getDb();
	await db
		.update(users)
		.set({ emailVerified: new Date() })
		.where(eq(users.email, email));

	await grantRegisterBonusSafe(email);
	return { ok: true };
}
