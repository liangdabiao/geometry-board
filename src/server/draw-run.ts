// 一次"作图发送"的短期票据:HMAC 签名 + 过期时间,绑定 userId。
// 工具循环(stopWhen: stepCountIs(6))会对 LLM 发多次请求,但计费必须
// 按用户动作扣一次——首个请求由 beginDrawRun 扣费并签发票据,循环内
// 后续请求凭 x-draw-run 头免扣放行(llm-proxy 验票)。
const encoder = new TextEncoder();

function b64url(bytes: Uint8Array): string {
	let s = "";
	for (const b of bytes) s += String.fromCharCode(b);
	return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function hmacKey(secret: string): Promise<CryptoKey> {
	return crypto.subtle.importKey(
		"raw",
		encoder.encode(secret),
		{ name: "HMAC", hash: "SHA-256" },
		false,
		["sign"],
	);
}

export async function issueRunTicket(
	userId: string,
	ttlSeconds = 180,
): Promise<string> {
	const secret = process.env.AUTH_SECRET ?? "";
	const exp = Date.now() + ttlSeconds * 1000;
	const payload = b64url(encoder.encode(JSON.stringify({ uid: userId, exp })));
	const sig = await crypto.subtle.sign("HMAC", await hmacKey(secret), encoder.encode(payload));
	return `${payload}.${b64url(new Uint8Array(sig))}`;
}

export async function verifyRunTicket(
	token: string,
	userId: string,
): Promise<boolean> {
	const secret = process.env.AUTH_SECRET ?? "";
	if (!secret || !token) return false;
	const [payload, sigB64] = token.split(".");
	if (!payload || !sigB64) return false;
	const expected = await crypto.subtle.sign("HMAC", await hmacKey(secret), encoder.encode(payload));
	const expectedB64 = b64url(new Uint8Array(expected));
	if (sigB64.length !== expectedB64.length) return false;
	let diff = 0;
	for (let i = 0; i < sigB64.length; i++) diff |= sigB64.charCodeAt(i) ^ expectedB64.charCodeAt(i);
	if (diff !== 0) return false;
	try {
		const json = atob(payload.replace(/-/g, "+").replace(/_/g, "/"));
		const data = JSON.parse(json) as { uid?: string; exp?: number };
		return data.uid === userId && typeof data.exp === "number" && data.exp > Date.now();
	} catch {
		return false;
	}
}
