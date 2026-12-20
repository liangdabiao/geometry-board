// RFC 2047 / MIME helpers for the Cloudflare send_email binding, which
// requires a raw MIME string.

export function utf8ToBase64(value: string): string {
	const bytes = new TextEncoder().encode(value);
	let binary = "";
	for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
	return btoa(binary);
}

export function encodeHeader(value: string): string {
	return `=?UTF-8?B?${utf8ToBase64(value)}?=`;
}

// 发件人显示名:Resend 审核要求不得使用他人品牌(原 "Cloudflare SaaS Stack"
// 被拒)。可用 env MAIL_FROM_NAME 覆盖,默认为本产品名。
const SENDER_NAME = process.env.MAIL_FROM_NAME ?? "几何画板";

export function buildMime(options: {
	from: string;
	to: string;
	subject: string;
	text: string;
	html?: string;
}): string {
	const boundary = "----=_cf_mail_" + crypto.randomUUID().replaceAll("-", "");
	const headers =
		`From: ${encodeHeader(SENDER_NAME)} <${options.from}>\r\n` +
		`To: ${options.to}\r\n` +
		`Subject: ${encodeHeader(options.subject)}\r\n` +
		`MIME-Version: 1.0\r\n`;

	// base64 body encoding — bulletproof for CJK across relays that mangle 8bit
	const textB64 = utf8ToBase64(options.text)
		.replace(/(.{76})/g, "$1\r\n ");

	if (!options.html) {
		return (
			headers +
			`Content-Type: text/plain; charset=UTF-8\r\n` +
			`Content-Transfer-Encoding: base64\r\n\r\n` +
			textB64
		);
	}

	const htmlB64 = utf8ToBase64(options.html)
		.replace(/(.{76})/g, "$1\r\n ");

	return (
		headers +
		`Content-Type: multipart/alternative; boundary="${boundary}"\r\n\r\n` +
		`--${boundary}\r\n` +
		`Content-Type: text/plain; charset=UTF-8\r\n` +
		`Content-Transfer-Encoding: base64\r\n\r\n` +
		textB64 +
		`\r\n--${boundary}\r\n` +
		`Content-Type: text/html; charset=UTF-8\r\n` +
		`Content-Transfer-Encoding: base64\r\n\r\n` +
		htmlB64 +
		`\r\n--${boundary}--`
	);
}
