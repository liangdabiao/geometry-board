import { desc, eq, sql } from "drizzle-orm";
import { auth } from "@/server/auth";
import { getDb } from "@/server/db";
import { drawings } from "@/server/db/schema";

const MAX_GGB_BYTES = 1_500_000;
const MAX_DRAWINGS_PER_USER = 50;

export async function GET() {
	const session = await auth();
	if (!session?.user?.id) return json({ error: "unauthorized" }, 401);

	const db = getDb();
	const rows = await db
		.select({
			id: drawings.id,
			title: drawings.title,
			thumb: drawings.thumb,
			updatedAt: drawings.updatedAt,
		})
		.from(drawings)
		.where(eq(drawings.userId, session.user.id))
		.orderBy(desc(drawings.updatedAt))
		.limit(200);

	return Response.json({ drawings: rows });
}

export async function POST(request: Request) {
	const session = await auth();
	const userId = session?.user?.id;
	if (!userId) return json({ error: "unauthorized" }, 401);

	let body: {
		id?: string;
		title?: string;
		ggbData?: string;
		thumb?: string;
	};
	try {
		body = await request.json();
	} catch {
		return json({ error: "bad json" }, 400);
	}

	const id = typeof body.id === "string" && body.id ? body.id : crypto.randomUUID();
	const title = (typeof body.title === "string" && body.title.trim().slice(0, 80)) || "未命名作品";
	const ggbData = body.ggbData;

	if (typeof ggbData !== "string" || !ggbData) {
		return json({ error: "缺少画板数据" }, 400);
	}
	if (ggbData.length > MAX_GGB_BYTES) {
		return json(
			{ error: `作品数据过大(约 ${Math.round(ggbData.length / 1024)}KB),上限 1.5MB` },
			413,
		);
	}

	const db = getDb();
	const now = new Date();

	// update path: only when the id exists AND belongs to this user
	if (body.id) {
		const [owned] = await db
			.select({ id: drawings.id })
			.from(drawings)
			.where(eq(drawings.id, body.id))
			.limit(1);
		if (owned && owned.id) {
			await db
				.update(drawings)
				.set({
					title,
					ggbData,
					thumb: typeof body.thumb === "string" ? body.thumb : null,
					updatedAt: now,
				})
				.where(eq(drawings.id, body.id));
			return Response.json({ ok: true, id: body.id });
		}
	}

	// create path: enforce per-user library cap
	const [countRow] = await db
		.select({ n: sql<number>`count(*)`.mapWith(Number) })
		.from(drawings)
		.where(eq(drawings.userId, userId));
	if ((countRow?.n ?? 0) >= MAX_DRAWINGS_PER_USER) {
		return json(
			{ error: `作品库已满(上限 ${MAX_DRAWINGS_PER_USER} 幅),请先删除部分作品` },
			409,
		);
	}

	await db.insert(drawings).values({
		id,
		userId,
		title,
		ggbData,
		thumb: typeof body.thumb === "string" ? body.thumb : null,
		createdAt: now,
		updatedAt: now,
	});
	return Response.json({ ok: true, id }, { status: 201 });
}

function json(obj: unknown, status = 200): Response {
	return new Response(JSON.stringify(obj), {
		status,
		headers: { "content-type": "application/json; charset=utf-8" },
	});
}
