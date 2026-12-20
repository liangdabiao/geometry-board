import { eq, sql } from "drizzle-orm";
import { auth } from "@/server/auth";
import { getDb } from "@/server/db";
import { pointsLedger, users } from "@/server/db/schema";

/**
 * LLM 代理(移植自 Geogebra-WebChat 的 Pages Function):
 *  1. 登录门禁(未登录 401)
 *  2. 积分扣费(每次 AI 发送扣 DRAW_COST 积分,余额不足 402)
 *  3. 服务端注入 DeepSeek Key(仅当目标与配置同域,防凭据外送)
 *  4. SSE 惰性流透传 + hop-by-hop 头剔除
 *  5. 目标 host 白名单 + 内网地址拦截
 */

const ALLOWED_HOSTS = new Set(["api.deepseek.com"]);

const PRIVATE_HOST =
	/^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.|0\.0\.0\.0|\[::1\]|.*\.(internal|local|lan)$)/i;

function json(obj: unknown, status = 200): Response {
	return new Response(JSON.stringify(obj), {
		status,
		headers: { "content-type": "application/json; charset=utf-8" },
	});
}

function pick(headers: Headers, name: string): string {
	return headers.get(name) ?? "";
}

export async function GET() {
	const session = await auth();
	if (!session?.user?.id) return json({ error: "unauthorized" }, 401);
	return json({
		ok: true,
		serverKey: Boolean(process.env.DEEPSEEK_API_KEY),
		baseURL: process.env.DEEPSEEK_BASE_URL ?? "https://api.deepseek.com/v1",
		model: process.env.DEEPSEEK_MODEL ?? "deepseek-flash",
	});
}

export async function POST(request: Request) {
	// ── 登录门禁 ──
	const session = await auth();
	const userId = session?.user?.id;
	if (!userId) return json({ error: "请先登录后再使用 AI 作图" }, 401);

	// ── 目标校验 ──
	const target = pick(request.headers, "x-target-url");
	if (!target) return json({ error: "missing x-target-url" }, 400);
	let parsed: URL;
	try {
		parsed = new URL(target);
	} catch {
		return json({ error: "bad target url" }, 400);
	}
	const serverBaseURL = process.env.DEEPSEEK_BASE_URL ?? "https://api.deepseek.com/v1";
	let serverBaseHost = "";
	try {
		serverBaseHost = new URL(serverBaseURL).host.toLowerCase();
	} catch { /* ignore */ }
	const targetHost = parsed.host.toLowerCase();
	const allowed = new Set([...ALLOWED_HOSTS, serverBaseHost].filter(Boolean));
	if (
		parsed.protocol !== "https:" ||
		!targetHost ||
		PRIVATE_HOST.test(targetHost) ||
		!allowed.has(targetHost)
	) {
		return json({ error: "target host not allowed" }, 403);
	}

	// ── 积分扣费(按"用户发送动作"扣一次) ──
	// 工具循环(stopWhen: stepCountIs(6))内每个 step 都是一次 POST;
	// 凭 beginDrawRun 签发的短期票据(x-draw-run)验票免扣,否则按原逻辑扣费
	// (直接刷 proxy 的请求无票据,仍受积分墙保护)。
	const runTicket = pick(request.headers, "x-draw-run");
	let ticketValid = false;
	if (runTicket) {
		const { verifyRunTicket } = await import("@/server/draw-run");
		ticketValid = await verifyRunTicket(runTicket, userId);
	}
	if (!ticketValid) {
		const cost = Number(process.env.DRAW_COST ?? "10");
		if (!Number.isInteger(cost) || cost <= 0) {
			return json({ error: "DRAW_COST 配置非法" }, 500);
		}
		const day = new Date().toISOString().slice(0, 10);
		const db = getDb();
		const [user] = await db
			.select({ id: users.id })
			.from(users)
			.where(eq(users.id, userId))
			.limit(1);
		if (!user) return json({ error: "用户不存在" }, 401);

		const [balanceRow] = await db
			.select({
				balance: sql<number>`coalesce(sum(${pointsLedger.amount}), 0)`.mapWith(Number),
			})
			.from(pointsLedger)
			.where(eq(pointsLedger.userId, userId));
		const balance = balanceRow?.balance ?? 0;
		if (balance < cost) {
			return json(
				{
					error: `积分不足:本次作图需要 ${cost} 积分,当前余额 ${balance}。每日登录可领取积分。`,
					code: "insufficient_points",
				},
				402,
			);
		}
		await db.insert(pointsLedger).values({
			userId,
			amount: -cost,
			reason: "draw_spend",
			day,
			description: "AI 几何作图",
		});
	}

	// ── 读取请求体(限高) ──
	const declared = Number(pick(request.headers, "content-length") ?? "0");
	if (Number.isFinite(declared) && declared > 6_000_000) {
		return json(
			{ error: `请求体过大(约 ${Math.round(declared / 1024)}KB):请减少图片数量或换用更小的图片` },
			413,
		);
	}
	const body = await request.text();
	if (new TextEncoder().encode(body).length > 6_000_000) {
		return json(
			{ error: "请求体过大:请减少图片数量或换用更小的图片" },
			413,
		);
	}

	// ── 服务端注入 Key(仅发给与配置同域的目标) ──
	const fwd: Record<string, string> = {
		"content-type": pick(request.headers, "content-type") || "application/json",
		accept: pick(request.headers, "accept") || "*/*",
	};
	const serverKey = process.env.DEEPSEEK_API_KEY ?? "";
	if (serverKey && targetHost === serverBaseHost) {
		fwd["authorization"] = `Bearer ${serverKey}`;
	} else {
		const authHeader = pick(request.headers, "authorization");
		if (authHeader) fwd["authorization"] = authHeader;
	}

	// ── 上游转发 ──
	let upstream: Response;
	try {
		upstream = await fetch(target, {
			method: "POST",
			headers: fwd,
			body: body || undefined,
		});
	} catch (e) {
		return json({ error: "upstream fetch failed: " + (e as Error).message }, 502);
	}

	// ── 上游错误翻译成可操作提示 ──
	if (!upstream.ok) {
		let detail = "";
		try {
			const raw = await upstream.text();
			try {
				const parsedErr = JSON.parse(raw);
				detail = String(parsedErr?.error?.message ?? parsedErr?.message ?? raw);
			} catch {
				detail = raw;
			}
		} catch { /* ignore */ }
		detail = detail.slice(0, 400);
		return json(
			{
				error: `模型服务返回 ${upstream.status}:${detail || "无详细信息"}`,
				code: "upstream_error",
				upstreamStatus: upstream.status,
			},
			upstream.status,
		);
	}

	// ── SSE 惰性流透传(只透传安全头,剔除 hop-by-hop) ──
	const resHeaders = new Headers();
	for (const name of ["content-type", "cache-control", "x-request-id"]) {
		const v = upstream.headers.get(name);
		if (v) resHeaders.set(name, v);
	}
	if (!resHeaders.has("cache-control")) resHeaders.set("cache-control", "no-store");

	let responseBody: ReadableStream<Uint8Array> | null = null;
	if (upstream.body) {
		const reader = upstream.body.getReader();
		const isSSE = (upstream.headers.get("content-type") ?? "").includes("text/event-stream");
		if (!isSSE) {
			responseBody = new ReadableStream<Uint8Array>({
				async pull(controller) {
					const { done, value } = await reader.read();
					if (done) controller.close();
					else controller.enqueue(value);
				},
				cancel(reason) {
					return reader.cancel(reason);
				},
			});
		} else {
			// SSE 心跳保活:模型长思考期间上游可能十几秒无数据,浏览器与
			// 中间设备(代理/防火墙)会掐断"静默"连接,表现为前端无限挂起
			// 直到超时。每 15s 发一行 SSE 注释(`: ka`,SDK 会忽略)保活。
			const enc = new TextEncoder();
			let heartbeat: ReturnType<typeof setInterval> | undefined;
			responseBody = new ReadableStream<Uint8Array>({
				start(controller) {
					controller.enqueue(enc.encode(": ka\n\n"));
					heartbeat = setInterval(() => {
						try {
							controller.enqueue(enc.encode(": ka\n\n"));
						} catch {
							if (heartbeat) clearInterval(heartbeat);
						}
					}, 15_000);
					(async () => {
						try {
							for (;;) {
								const { done, value } = await reader.read();
								if (done) break;
								controller.enqueue(value);
							}
						} catch {
							/* 上游中断:交给客户端超时处理 */
						} finally {
							if (heartbeat) clearInterval(heartbeat);
							try {
								controller.close();
							} catch {
								/* already closed */
							}
						}
					})();
				},
				cancel() {
					if (heartbeat) clearInterval(heartbeat);
					return reader.cancel();
				},
			});
		}
	}

	return new Response(responseBody, { status: upstream.status, headers: resHeaders });
}
