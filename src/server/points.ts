import { and, desc, eq, sql } from "drizzle-orm";
import { getDb } from "@/server/db";
import { pointsConfig, pointsLedger } from "@/server/db/schema";

export type PointsReason =
	| "register_bonus"
	| "daily_login"
	| "admin_adjust"
	| (string & {});

const CONFIG_DEFAULTS: Record<string, number> = {
	register_bonus: 100,
	daily_login: 10,
};

function today(): string {
	return new Date().toISOString().slice(0, 10);
}

/** read admin-configurable rule values (fall back to built-in defaults) */
export async function getPointsConfig(): Promise<{
	register_bonus: number;
	daily_login: number;
}> {
	const rows = await getDb().select().from(pointsConfig);
	const out = { ...CONFIG_DEFAULTS };
	for (const row of rows) {
		out[row.key] = row.value;
	}
	return out as { register_bonus: number; daily_login: number };
}

export async function setPointsConfig(key: string, value: number): Promise<void> {
	if (!(key in CONFIG_DEFAULTS)) throw new Error(`未知的积分配置项:${key}`);
	await getDb()
		.insert(pointsConfig)
		.values({ key, value })
		.onConflictDoUpdate({ target: pointsConfig.key, set: { value } });
}

export async function getBalance(userId: string): Promise<number> {
	const [row] = await getDb()
		.select({
			balance: sql<number>`coalesce(sum(${pointsLedger.amount}), 0)`.mapWith(Number),
		})
		.from(pointsLedger)
		.where(eq(pointsLedger.userId, userId));
	return row?.balance ?? 0;
}

export async function listUserLedger(userId: string, limit = 20) {
	return getDb()
		.select()
		.from(pointsLedger)
		.where(eq(pointsLedger.userId, userId))
		.orderBy(desc(pointsLedger.id))
		.limit(limit);
}

export async function listRecentLedger(limit = 50) {
	return getDb()
		.select({
			id: pointsLedger.id,
			userId: pointsLedger.userId,
			amount: pointsLedger.amount,
			reason: pointsLedger.reason,
			day: pointsLedger.day,
			description: pointsLedger.description,
			createdAt: pointsLedger.createdAt,
			userName: sql<string>`(select name from user where id = ${pointsLedger.userId})`,
			userEmail: sql<string>`(select email from user where id = ${pointsLedger.userId})`,
		})
		.from(pointsLedger)
		.orderBy(desc(pointsLedger.id))
		.limit(limit);
}

/**
 * Append a ledger row. Earning reasons are deduped per UTC day via a unique
 * index (INSERT ... ON CONFLICT DO NOTHING), so calling grantDailyLogin on
 * every sign-in is idempotent.
 */
async function appendLedger(entry: {
	userId: string;
	amount: number;
	reason: PointsReason;
	day: string;
	description?: string;
}): Promise<boolean> {
	// 注意: earn 去重是【部分唯一索引】(WHERE reason IN (...)),
	// SQLite 要求 ON CONFLICT 不带 target 才能命中部分索引;
	// 带 target 会抛 "does not match any unique index" 导致奖励永远发放失败
	const inserted = await getDb()
		.insert(pointsLedger)
		.values(entry)
		.onConflictDoNothing()
		.returning({ id: pointsLedger.id });
	return inserted.length > 0;
}

export async function grantRegisterBonus(userId: string): Promise<number> {
	const config = await getPointsConfig();
	const amount = config.register_bonus;
	const granted = await appendLedger({
		userId,
		amount,
		reason: "register_bonus",
		day: today(),
		description: "注册奖励",
	});
	return granted ? amount : 0;
}

export async function grantDailyLoginBonus(userId: string): Promise<number> {
	const config = await getPointsConfig();
	const amount = config.daily_login;
	const granted = await appendLedger({
		userId,
		amount,
		reason: "daily_login",
		day: today(),
		description: "每日登录奖励",
	});
	return granted ? amount : 0;
}

export async function adjustPoints(
	userId: string,
	amount: number,
	description: string,
): Promise<void> {
	if (!Number.isInteger(amount) || amount === 0) {
		throw new Error("调整数量必须是非零整数");
	}
	await getDb().insert(pointsLedger).values({
		userId,
		amount,
		reason: "admin_adjust",
		day: today(),
		description: description || "管理员调整",
	});
}

export async function listUsersWithPoints(limit = 100) {
	return getDb()
		.select({
			id: pointsLedger.userId,
			balance: sql<number>`coalesce(sum(${pointsLedger.amount}), 0)`.mapWith(Number),
		})
		.from(pointsLedger)
		.groupBy(pointsLedger.userId)
		.orderBy(desc(sql`sum(${pointsLedger.amount})`))
		.limit(limit);
}
