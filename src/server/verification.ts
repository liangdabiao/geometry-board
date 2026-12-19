import { and, eq, gt } from "drizzle-orm";
import { getDb } from "@/server/db";
import { verificationTokens } from "@/server/db/schema";
import { sendMail } from "@/server/mail";

// 6-digit email codes for register-verification and password-reset.
// Storage reuses NextAuth's `verificationToken` table:
//   identifier = "<purpose>:<email>" , token = sha256(code) , expires = now+TTL
// Code send cooldown is enforced server-side (60s) to avoid mail spam.

const CODE_TTL_MS = 15 * 60 * 1000;
const RESEND_COOLDOWN_MS = 60 * 1000;
export type MailPurpose = "register" | "reset";

function identifier(purpose: MailPurpose, email: string) {
	return `${purpose}:${email}`;
}

function randomCode(): string {
	// 6 digits, unbiased enough for this purpose
	const n = crypto.getRandomValues(new Uint32Array(1))[0] % 1_000_000;
	return String(n).padStart(6, "0");
}

async function sha256Hex(value: string): Promise<string> {
	const bytes = await crypto.subtle.digest(
		"SHA-256",
		new TextEncoder().encode(value),
	);
	return [...new Uint8Array(bytes)]
		.map((b) => b.toString(16).padStart(2, "0"))
		.join("");
}

async function sendCodeEmail(
	email: string,
	code: string,
	purpose: MailPurpose,
): Promise<void> {
	const subject =
		purpose === "register"
			? `注册验证码:${code}(15 分钟内有效)`
			: `重置密码验证码:${code}(15 分钟内有效)`;
	const text =
		purpose === "register"
			? `欢迎注册!你的邮箱验证码是 ${code},15 分钟内有效。如果不是你本人操作,请忽略本邮件。`
			: `你正在重置密码,验证码是 ${code},15 分钟内有效。如果不是你本人操作,请忽略本邮件。`;
	const html = `<div style="font-family:sans-serif;max-width:480px;margin:0 auto;padding:24px">
<h2 style="color:#7c3aed">${purpose === "register" ? "注册验证" : "重置密码"}</h2>
<p>你的验证码:</p>
<p style="font-size:32px;font-weight:bold;letter-spacing:8px;color:#111">${code}</p>
<p style="color:#888;font-size:13px">15 分钟内有效。如果不是你本人操作,请忽略本邮件。</p>
</div>`;
	await sendMail({ to: email, subject, text, html });
}

export async function sendCode(
	purpose: MailPurpose,
	email: string,
): Promise<{ error?: string }> {
	const db = getDb();
	const ident = identifier(purpose, email);

	// server-side cooldown: a still-fresh code means we just sent one
	const fresh = await db
		.select({ expires: verificationTokens.expires })
		.from(verificationTokens)
		.where(
			and(
				eq(verificationTokens.identifier, ident),
				gt(verificationTokens.expires, new Date(Date.now() + CODE_TTL_MS - RESEND_COOLDOWN_MS)),
			),
		)
		.limit(1);
	if (fresh.length > 0) {
		return { error: "发送过于频繁,请 1 分钟后再试" };
	}

	const code = randomCode();
	const tokenHash = await sha256Hex(code);
	await db.insert(verificationTokens).values({
		identifier: ident,
		token: tokenHash,
		expires: new Date(Date.now() + CODE_TTL_MS),
	});

	try {
		await sendCodeEmail(email, code, purpose);
		return {};
	} catch (e) {
		const message = e instanceof Error ? e.message : String(e);
		return { error: `验证码邮件发送失败:${message}` };
	}
}

export async function verifyCode(
	purpose: MailPurpose,
	email: string,
	code: string,
): Promise<{ ok: boolean }> {
	const db = getDb();
	const ident = identifier(purpose, email);
	const tokenHash = await sha256Hex(code.trim());

	const rows = await db
		.select({ token: verificationTokens.token, expires: verificationTokens.expires })
		.from(verificationTokens)
		.where(
			and(
				eq(verificationTokens.identifier, ident),
				eq(verificationTokens.token, tokenHash),
				gt(verificationTokens.expires, new Date()),
			),
		)
		.limit(1);

	if (rows.length === 0) return { ok: false };

	// single-use: burn the code
	await db
		.delete(verificationTokens)
		.where(
			and(
				eq(verificationTokens.identifier, ident),
				eq(verificationTokens.token, tokenHash),
			),
		);
	return { ok: true };
}
