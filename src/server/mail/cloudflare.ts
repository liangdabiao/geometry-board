import { getCloudflareContext } from "@opennextjs/cloudflare";
import type { MailOptions, MailProvider, MailSendResult } from "./types";
import { buildMime } from "./mime";

type SendEmailBinding = {
	send(message: { from: string; to: string; raw: string }): Promise<void>;
};

/**
 * Default provider: Cloudflare Email Service via the `send_email` binding
 * (wrangler.jsonc → send_email.name = "EMAIL").
 *
 * ⚠️ Free plan can only deliver to addresses verified in your own account —
 * sending to arbitrary registrants requires Workers Paid ($5/mo, 3000/mo).
 * Set MAIL_PROVIDER=resend for a free-plan-compatible alternative.
 */
export class CloudflareEmailProvider implements MailProvider {
	readonly name = "cloudflare";

	async send(options: MailOptions): Promise<MailSendResult> {
		const binding = resolveBinding();
		if (!binding?.send) {
			throw new Error(
				"send_email 绑定未配置:在 wrangler.jsonc 添加 send_email 并在 CF 控制台接入 Email Service",
			);
		}

		const from = process.env.MAIL_FROM;
		if (!from) throw new Error("MAIL_FROM 未配置(发件地址)");

		const raw = buildMime({ from, ...options });
		await binding.send({ from, to: options.to, raw });
		return { messageId: `cf-${crypto.randomUUID()}` };
	}
}

// the binding lives on the worker env — via the dev proxy in `next dev`,
// via process.env (OpenNext injects bindings) in production
function resolveBinding(): SendEmailBinding | undefined {
	try {
		// cast: context typing vs generated CloudflareEnv mismatch (runtime OK)
		const env = getCloudflareContext().env as unknown as {
			EMAIL?: SendEmailBinding;
		};
		if (env?.EMAIL) return env.EMAIL;
	} catch {
		// no request context (e.g. module scope) — fall through to process.env
	}
	return (process.env as unknown as { EMAIL?: SendEmailBinding }).EMAIL;
}
