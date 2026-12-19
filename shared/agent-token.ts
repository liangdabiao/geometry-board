// Short-lived HMAC token proving "this browser is allowed to talk to agent
// instance <userId>". Issued by the Next.js server components (which know the
// NextAuth session) and verified by the agent-worker before any request or
// WebSocket upgrade is routed.
//
// NextAuth's session cookie cannot be sent cross-origin to the agent worker,
// so this token (passed as a query param) is the identity bridge. Both sides
// share AUTH_SECRET; the token itself leaks nothing.
//
// Format: base64url("<userId>.<expiryMs>") + "." + base64url(HMAC-SHA256(payload))

const TOKEN_TTL_MS = 10 * 60 * 1000; // 10 minutes
const CLOCK_SKEW_MS = 60 * 1000;

const encoder = new TextEncoder();

function toBase64Url(bytes: Uint8Array): string {
	let binary = "";
	for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
	return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(value: string): Uint8Array {
	let normalized = value.replace(/-/g, "+").replace(/_/g, "/");
	while (normalized.length % 4 !== 0) normalized += "=";
	const binary = atob(normalized);
	const bytes = new Uint8Array(binary.length);
	for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
	return bytes;
}

async function importKey(secret: string): Promise<CryptoKey> {
	return crypto.subtle.importKey(
		"raw",
		encoder.encode(secret),
		{ name: "HMAC", hash: "SHA-256" },
		false,
		["sign"],
	);
}

export async function signAgentToken(
	userId: string,
	secret: string,
): Promise<string> {
	const expiryMs = Date.now() + TOKEN_TTL_MS;
	const payload = `${userId}.${expiryMs}`;
	const key = await importKey(secret);
	const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(payload));
	return `${toBase64Url(encoder.encode(payload))}.${toBase64Url(new Uint8Array(signature))}`;
}

export async function verifyAgentToken(
	token: string | null | undefined,
	secret: string,
	expectedUserId: string,
): Promise<boolean> {
	if (!token) return false;
	const sigSeparator = token.lastIndexOf(".");
	if (sigSeparator <= 0) return false;

	let payload: string;
	try {
		payload = new TextDecoder().decode(fromBase64Url(token.slice(0, sigSeparator)));
	} catch {
		return false;
	}

	const payloadSeparator = payload.lastIndexOf(".");
	if (payloadSeparator <= 0) return false;
	const userId = payload.slice(0, payloadSeparator);
	const expiryMs = Number(payload.slice(payloadSeparator + 1));
	if (!Number.isFinite(expiryMs)) return false;

	// bind token to the exact agent instance being addressed
	if (userId !== expectedUserId) return false;

	const now = Date.now();
	if (expiryMs < now - CLOCK_SKEW_MS) return false;
	if (expiryMs > now + TOKEN_TTL_MS + CLOCK_SKEW_MS) return false;

	const key = await importKey(secret);
	const expected = toBase64Url(
		new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(payload))),
	);
	const given = token.slice(sigSeparator + 1);
	if (given.length !== expected.length) return false;

	// constant-time comparison
	let diff = 0;
	for (let i = 0; i < expected.length; i++) {
		diff |= expected.charCodeAt(i) ^ given.charCodeAt(i);
	}
	return diff === 0;
}
