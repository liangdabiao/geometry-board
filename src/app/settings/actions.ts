"use server";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { auth } from "@/server/auth";
import { getDb } from "@/server/db";
import { users } from "@/server/db/schema";
import { hashPassword, verifyPassword } from "@/lib/password";

export async function updateProfile(
	formData: FormData,
): Promise<{ error?: string; ok?: boolean }> {
	const session = await auth();
	if (!session?.user?.id) return { error: "请先登录" };

	const name = String(formData.get("name") ?? "").trim();
	const image = String(formData.get("image") ?? "").trim();
	if (!name) return { error: "昵称不能为空" };
	if (name.length > 50) return { error: "昵称过长" };
	if (image && !/^https?:\/\//.test(image)) {
		return { error: "头像必须是 http(s) 图片链接" };
	}

	const db = getDb();
	await db
		.update(users)
		.set({ name, image: image || null })
		.where(eq(users.id, session.user.id));

	revalidatePath("/settings");
	revalidatePath("/chat");
	return { ok: true };
}

export async function changePassword(
	formData: FormData,
): Promise<{ error?: string; ok?: boolean }> {
	const session = await auth();
	if (!session?.user?.id) return { error: "请先登录" };

	const current = String(formData.get("current") ?? "");
	const next = String(formData.get("next") ?? "");
	if (next.length < 8) return { error: "新密码至少 8 位" };
	if (next.length > 100) return { error: "新密码过长" };

	const db = getDb();
	const [user] = await db
		.select({ passwordHash: users.passwordHash })
		.from(users)
		.where(eq(users.id, session.user.id))
		.limit(1);
	if (!user) return { error: "用户不存在" };

	// OAuth-only account: allow setting the first password without the current one
	if (user.passwordHash) {
		if (!current) return { error: "请输入当前密码" };
		const ok = await verifyPassword(current, user.passwordHash);
		if (!ok) return { error: "当前密码不正确" };
	}

	const passwordHash = await hashPassword(next);
	await db
		.update(users)
		.set({ passwordHash })
		.where(eq(users.id, session.user.id));

	return { ok: true };
}
