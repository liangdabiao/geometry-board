import type { MailOptions, MailProvider, MailSendResult } from "./types";

/**
 * SMTP provider — ⚠️ EXPERIMENTAL on Cloudflare Workers.
 *
 * Raw SMTP needs outbound TCP; workerd only exposes it through the
 * experimental node:net compatibility layer, so nodemailer may fail at
 * runtime depending on your compatibility date. Prefer "cloudflare" or
 * "resend" in production; use SMTP mainly for local testing against a
 * dev relay, or when self-hosting the app outside Workers.
 *
 * Config (env vars):
 *   MAIL_SMTP_HOST / MAIL_SMTP_PORT / MAIL_SMTP_USER / MAIL_SMTP_PASS
 *   MAIL_SMTP_SECURE ("true" for implicit TLS/465, default: STARTTLS/587)
 */
export class SmtpProvider implements MailProvider {
	readonly name = "smtp";

	async send(options: MailOptions): Promise<MailSendResult> {
		const host = process.env.MAIL_SMTP_HOST;
		const port = Number(process.env.MAIL_SMTP_PORT ?? "587");
		const user = process.env.MAIL_SMTP_USER;
		const pass = process.env.MAIL_SMTP_PASS;
		const secure = process.env.MAIL_SMTP_SECURE === "true";

		if (!host || !user || !pass) {
			throw new Error("SMTP 未配置:需要 MAIL_SMTP_HOST / MAIL_SMTP_USER / MAIL_SMTP_PASS");
		}

		let nodemailer: {
			createTransport: (opts: unknown) => {
				sendMail: (mail: unknown) => Promise<{ messageId?: string }>;
			};
		};
		try {
			// bundled only when MAIL_PROVIDER=smtp paths run; dynamic import keeps
			// the default bundle lean
			nodemailer = (await import("nodemailer")) as unknown as typeof nodemailer;
		} catch {
			throw new Error("nodemailer 未安装:bun add nodemailer");
		}

		const transport = nodemailer.createTransport({
			host,
			port,
			secure,
			auth: { user, pass },
		});

		const from = process.env.MAIL_FROM ?? user;
		const info = await transport.sendMail({
			from,
			to: options.to,
			subject: options.subject,
			text: options.text,
			html: options.html,
		});
		return { messageId: info.messageId ?? `smtp-${crypto.randomUUID()}` };
	}
}
