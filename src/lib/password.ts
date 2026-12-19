// PBKDF2-SHA256 password hashing using Web Crypto — works on workerd,
// `next dev` and any modern runtime. No native deps (bcrypt/argon2 would
// not be edge/worker friendly).
//
// Stored format: pbkdf2$<iterations>$<salt b64url>$<hash b64url>

const ITERATIONS = 100_000;
const HASH_BITS = 256;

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

async function derive(password: string, salt: Uint8Array): Promise<Uint8Array> {
	const key = await crypto.subtle.importKey(
		 "raw",
		encoder.encode(password) as BufferSource,
		"PBKDF2",
		false,
		["deriveBits"],
	);
	const bits = await crypto.subtle.deriveBits(
		{ name: "PBKDF2", salt: salt as BufferSource, iterations: ITERATIONS, hash: "SHA-256" },
		key,
		HASH_BITS,
	);
	return new Uint8Array(bits);
}

export async function hashPassword(password: string): Promise<string> {
	const salt = crypto.getRandomValues(new Uint8Array(16));
	const hash = await derive(password, salt);
	return `pbkdf2$${ITERATIONS}$${toBase64Url(salt)}$${toBase64Url(hash)}`;
}

export async function verifyPassword(
	password: string,
	stored: string,
): Promise<boolean> {
	const parts = stored.split("$");
	if (parts.length !== 4 || parts[0] !== "pbkdf2") return false;
	const iterations = Number(parts[1]);
	if (!Number.isFinite(iterations) || iterations < 1) return false;
	const salt = fromBase64Url(parts[2]);
	const expected = fromBase64Url(parts[3]);

	const key = await crypto.subtle.importKey(
		 "raw",
		encoder.encode(password) as BufferSource,
		"PBKDF2",
		false,
		["deriveBits"],
	);
	const bits = await crypto.subtle.deriveBits(
		{ name: "PBKDF2", salt: salt as BufferSource, iterations, hash: "SHA-256" },
		key,
		expected.length * 8,
	);
	const actual = new Uint8Array(bits);

	// constant-time comparison
	if (actual.length !== expected.length) return false;
	let diff = 0;
	for (let i = 0; i < expected.length; i++) {
		diff |= actual[i] ^ expected[i];
	}
	return diff === 0;
}
