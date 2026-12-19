import { and, eq } from "drizzle-orm";
import { auth } from "@/server/auth";
import { getDb } from "@/server/db";
import { drawings } from "@/server/db/schema";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_request: Request, ctx: Ctx) {
	const session = await auth();
	const userId = session?.user?.id;
	if (!userId) return Response.json({ error: "unauthorized" }, { status: 401 });

	const { id } = await ctx.params;
	const db = getDb();
	const [row] = await db
		.select()
		.from(drawings)
		.where(and(eq(drawings.id, id), eq(drawings.userId, userId)))
		.limit(1);

	if (!row) return Response.json({ error: "not found" }, { status: 404 });
	return Response.json({ drawing: row });
}

export async function PATCH(request: Request, ctx: Ctx) {
	const session = await auth();
	const userId = session?.user?.id;
	if (!userId) return Response.json({ error: "unauthorized" }, { status: 401 });

	const { id } = await ctx.params;
	let body: { title?: string };
	try {
		body = await request.json();
	} catch {
		return Response.json({ error: "bad json" }, { status: 400 });
	}
	const title = typeof body.title === "string" ? body.title.trim().slice(0, 80) : "";
	if (!title) return Response.json({ error: "标题不能为空" }, { status: 400 });

	const db = getDb();
	await db
		.update(drawings)
		.set({ title, updatedAt: new Date() })
		.where(and(eq(drawings.id, id), eq(drawings.userId, userId)));
	return Response.json({ ok: true });
}

export async function DELETE(_request: Request, ctx: Ctx) {
	const session = await auth();
	const userId = session?.user?.id;
	if (!userId) return Response.json({ error: "unauthorized" }, { status: 401 });

	const { id } = await ctx.params;
	const db = getDb();
	await db
		.delete(drawings)
		.where(and(eq(drawings.id, id), eq(drawings.userId, userId)));
	return Response.json({ ok: true });
}
