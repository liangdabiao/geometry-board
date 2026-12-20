"use server";

import { AuthError } from "next-auth";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { signIn } from "@/server/auth";
import { getDb } from "@/server/db";
import { users } from "@/server/db/schema";
import { hashPassword } from "@/lib/password";
import { sendCode, verifyCode } from "@/server/verification";

const registerSchema = z.object({
	name: z.string().trim().min(1, "昵称不能为空").max(50),
	email: z.string().trim().toLowerCase().email("邮箱格式不正确"),
	password: z.string().min(8, "密码至少 8 位").max(100),
});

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

export async function googleSignIn(): Promise<void> {
	await signIn("google");
}

export async function githubSignIn(): Promise<void> {
	await signIn("github");
}

export async function credentialsSignIn(
	formData: FormData,
): Promise<{ error?: string }> {
	const tsError = await verifyTurnstile(formData.get("turnstileToken"));
	if (tsError) return { error: tsError };

	// 拦截未验证邮箱的账号,给出准确提示(Auth.js 只会返回笼统的凭证错误)
	const email = String(formData.get("email") ?? "").trim().toLowerCase();
	const [candidate] = await getDb()
		.select({ passwordHash: users.passwordHash, emailVerified: users.emailVerified })
		.from(users)
		.where(eq(users.email, email))
		.limit(1);
	if (candidate?.passwordHash && !candidate.emailVerified) {
		return { error: "邮箱尚未验证,请回到注册流程完成验证码校验" };
	}

	try {
		await signIn("credentials", {
			email: formData.get("email"),
			password: formData.get("password"),
			redirectTo: "/draw",
		});
	} catch (e) {
		// 登录失败(凭证错误)返回表单;NEXT_REDIRECT 必须继续抛出完成跳转
		if (e instanceof AuthError) return { error: "邮箱或密码不正确" };
		throw e;
	}
	return {};
}

// 第一步:校验表单 + 创建账号(emailVerified=null)+ 发送验证码
export async function startRegister(
	formData: FormData,
): Promise<{ error?: string; ok?: boolean; email?: string }> {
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
			passwordHash: users.passwordHash,
			emailVerified: users.emailVerified,
		})
		.from(users)
		.where(eq(users.email, email))
		.limit(1);

	if (existing) {
		if (existing.emailVerified) {
			return { error: "该邮箱已被注册,请直接登录" };
		}
		// 存在未验证的同邮箱账号:允许重走验证流程(覆盖资料与密码)
		await db
			.update(users)
			.set({ name, passwordHash: await hashPassword(password) })
			.where(eq(users.id, existing.id));
	} else {
		await db.insert(users).values({ name, email, passwordHash: await hashPassword(password) });
	}

	const sendRes = await sendCode("register", email);
	if (sendRes.error) return { error: sendRes.error };

	return { ok: true, email };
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

// 第二步:验证码校验 + 标记已验证 + 自动登录
export async function verifyRegisterCode(
	formData: FormData,
): Promise<{ error?: string }> {
	const email = String(formData.get("email") ?? "").trim().toLowerCase();
	const password = String(formData.get("password") ?? "");
	const code = String(formData.get("code") ?? "");
	if (!email || !password || !code) return { error: "参数不完整" };

	const check = await verifyCode("register", email, code);
	if (!check.ok) return { error: "验证码错误或已过期" };

	const db = getDb();
	await db
		.update(users)
		.set({ emailVerified: new Date() })
		.where(eq(users.email, email));

	// 注册奖励(按用户+原因+日期唯一索引去重,天然幂等)
	try {
		const [row] = await db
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

	try {
		await signIn("credentials", { email, password, redirectTo: "/draw" });
	} catch (e) {
		if (e instanceof AuthError) {
			return { error: "验证成功,但自动登录失败,请手动登录" };
		}
		throw e;
	}
	return {};
}
