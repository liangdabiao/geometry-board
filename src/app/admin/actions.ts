"use server";

import { eq } from "drizzle-orm";
import { auth } from "@/server/auth";
import { getDb } from "@/server/db";
import { users } from "@/server/db/schema";
import { adjustPoints, setPointsConfig } from "@/server/points";

async function requireAdmin(): Promise<string | null> {
	const session = await auth();
	const email = session?.user?.email?.toLowerCase();
	const list = (process.env.ADMIN_EMAILS ?? "")
		.split(",")
		.map((e) => e.trim().toLowerCase())
		.filter(Boolean);
	return email && list.includes(email) ? session!.user!.id! : null;
}

export async function savePointsConfig(
	formData: FormData,
): Promise<{ error?: string; ok?: boolean }> {
	if (!(await requireAdmin())) return { error: "需要管理员权限" };

	const register = Number(formData.get("register_bonus"));
	const daily = Number(formData.get("daily_login"));
	if (!Number.isInteger(register) || register < 0 || !Number.isInteger(daily) || daily < 0) {
		return { error: "数值必须是非负整数" };
	}
	await setPointsConfig("register_bonus", register);
	await setPointsConfig("daily_login", daily);
	return { ok: true };
}

export async function adjustUserPoints(
	formData: FormData,
): Promise<{ error?: string; ok?: boolean }> {
	if (!(await requireAdmin())) return { error: "需要管理员权限" };

	const email = String(formData.get("email") ?? "")
		.trim()
		.toLowerCase();
	const amount = Number(formData.get("amount"));
	const description = String(formData.get("description") ?? "").slice(0, 100);

	if (!email) return { error: "请输入用户邮箱" };
	if (!Number.isInteger(amount) || amount === 0) {
		return { error: "调整数量必须是非零整数(可负)" };
	}

	const db = getDb();
	const [user] = await db
		.select({ id: users.id })
		.from(users)
		.where(eq(users.email, email))
		.limit(1);
	if (!user) return { error: "未找到该邮箱的用户" };

	try {
		await adjustPoints(user.id, amount, description);
	} catch (e) {
		return { error: e instanceof Error ? e.message : "调整失败" };
	}
	return { ok: true };
}
