import type { MailOptions, MailProvider, MailSendResult } from "./types";

/**
 * Resend provider — plain HTTP API, works on Workers, free tier 3,000
 * emails/month, delivers to arbitrary addresses. Recommended when running
 * on the Cloudflare free plan (Cloudflare Email free tier is restricted to
 * account-verified destination addresses).
 *
 * Config: MAIL_RESEND_API_KEY secret + MAIL_FROM var.
 */
export class ResendProvider implements MailProvider {
	readonly name = "resend";

	async send(options: MailOptions): Promise<MailSendResult> {
		const apiKey = process.env.MAIL_RESEND_API_KEY;
		if (!apiKey) throw new Error("MAIL_RESEND_API_KEY 未配置");

		// 发件显示名:Resend 审核要求为本产品品牌,不得使用他人品牌
		const senderName = process.env.MAIL_FROM_NAME ?? "几何画板";
		const addr = process.env.MAIL_FROM ?? "onboarding@resend.dev";
		const from = addr.includes("<") ? addr : `${senderName} <${addr}>`;
		const res = await fetch("https://api.resend.com/emails", {
			method: "POST",
			headers: {
				authorization: `Bearer ${apiKey}`,
				"content-type": "application/json",
			},
			body: JSON.stringify({
				from,
				to: [options.to],
				subject: options.subject,
				text: options.text,
				html: options.html,
			}),
		});

		const data = (await res.json().catch(() => ({}))) as {
			id?: string;
			message?: string;
		};
		if (!res.ok) {
			throw new Error(`Resend 发送失败(${res.status}):${data.message ?? "未知错误"}`);
		}
		return { messageId: data.id ?? `resend-${crypto.randomUUID()}` };
	}
}
