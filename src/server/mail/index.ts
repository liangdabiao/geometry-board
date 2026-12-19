import type { MailOptions, MailProvider, MailSendResult } from "./types";
import { CloudflareEmailProvider } from "./cloudflare";
import { ResendProvider } from "./resend";
import { SmtpProvider } from "./smtp";

export type { MailOptions, MailProvider, MailSendResult } from "./types";

/**
 * Factory — picks the provider via MAIL_PROVIDER env:
 *   "cloudflare" (default) | "resend" | "smtp"
 */
export function getMailProvider(): MailProvider {
	const name = (process.env.MAIL_PROVIDER ?? "cloudflare").toLowerCase();
	switch (name) {
		case "resend":
			return new ResendProvider();
		case "smtp":
			return new SmtpProvider();
		default:
			return new CloudflareEmailProvider();
	}
}

export async function sendMail(options: MailOptions): Promise<MailSendResult> {
	const provider = getMailProvider();
	try {
		return await provider.send(options);
	} catch (e) {
		const message = e instanceof Error ? e.message : String(e);
		throw new Error(`[${provider.name}] ${message}`);
	}
}
