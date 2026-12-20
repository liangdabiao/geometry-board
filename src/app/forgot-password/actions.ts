"use server";

import { AuthError } from "next-auth";
import { eq } from "drizzle-orm";
import { signIn } from "@/server/auth";
import { getDb } from "@/server/db";
import { users } from "@/server/db/schema";
import { hashPassword } from "@/lib/password";
import { sendCode, verifyCode } from "@/server/verification";

// 第一步:发送重置验证码。邮箱不存在或未设置密码时给出明确提示(自用项目,
// 优先可用性而非严格防枚举)。
export async function requestReset(
	formData: FormData,
): Promise<{ error?: string; ok?: boolean; email?: string }> {
	const email = String(formData.get("email") ?? "").trim().toLowerCase();
	if (!email) return { error: "请输入邮箱" };

	const db = getDb();
	const [user] = await db
		.select({ passwordHash: users.passwordHash })
		.from(users)
		.where(eq(users.email, email))
		.limit(1);

	if (!user) return { error: "该邮箱未注册" };
	if (!user.passwordHash) {
		return { error: "该账号使用 Google/GitHub 登录,无需重置密码" };
	}

	const sendRes = await sendCode("reset", email);
	if (sendRes.error) return { error: sendRes.error };
	return { ok: true, email };
}

export async function resendResetCode(
	formData: FormData,
): Promise<{ error?: string; ok?: boolean }> {
	const email = String(formData.get("email") ?? "").trim().toLowerCase();
	if (!email) return { error: "缺少邮箱" };
	const sendRes = await sendCode("reset", email);
	if (sendRes.error) return { error: sendRes.error };
	return { ok: true };
}

// 第二步:验证码 + 新密码 → 更新并自动登录
export async function resetPassword(
	formData: FormData,
): Promise<{ error?: string }> {
	const email = String(formData.get("email") ?? "").trim().toLowerCase();
	const code = String(formData.get("code") ?? "");
	const password = String(formData.get("password") ?? "");
	if (!email || !code) return { error: "参数不完整" };
	if (password.length < 8) return { error: "新密码至少 8 位" };

	const check = await verifyCode("reset", email, code);
	if (!check.ok) return { error: "验证码错误或已过期" };

	const db = getDb();
	const passwordHash = await hashPassword(password);
	await db.update(users).set({ passwordHash }).where(eq(users.email, email));

	try {
		await signIn("credentials", { email, password, redirectTo: "/draw" });
	} catch (e) {
		if (e instanceof AuthError) {
			return { error: "密码已重置,但自动登录失败,请手动登录" };
		}
		throw e;
	}
	return {};
}
