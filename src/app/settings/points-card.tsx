"use client";

import { useState } from "react";

export type LedgerRow = {
	id: number;
	amount: number;
	reason: string;
	description: string | null;
	createdAt: Date | string;
};

const reasonLabels: Record<string, string> = {
	register_bonus: "注册奖励",
	daily_login: "每日登录奖励",
	admin_adjust: "管理员调整",
};

export function PointsCard({
	balance,
	ledger,
}: {
	balance: number;
	ledger: LedgerRow[];
}) {
	const [showAll, setShowAll] = useState(false);
	const rows = showAll ? ledger : ledger.slice(0, 5);

	return (
		<div className="rounded-xl border border-border/60 bg-card p-6">
			<div className="flex items-center justify-between">
				<div className="flex items-center gap-2">
					<span className="text-lg">💰</span>
					<h2 className="font-semibold">我的积分</h2>
				</div>
				<div className="text-2xl font-bold text-amber-500">{balance}</div>
			</div>

			{ledger.length === 0 ? (
				<p className="mt-4 text-sm text-muted-foreground">
					暂无积分记录。每日登录、注册都会自动获得积分。
				</p>
			) : (
				<div className="mt-4 space-y-1.5">
					{rows.map((r) => (
						<div
							key={r.id}
							className="flex items-center justify-between rounded-lg bg-muted/40 px-3 py-2 text-xs"
						>
							<div>
								<span className="font-medium">
									{reasonLabels[r.reason] ?? r.reason}
								</span>
								{r.description && (
									<span className="ml-2 text-muted-foreground">{r.description}</span>
								)}
							</div>
							<div className="flex items-center gap-3">
								<span className="text-muted-foreground">
									{new Date(r.createdAt).toLocaleDateString()}
								</span>
								<span
									className={`font-bold tabular-nums ${
										r.amount >= 0
											? "text-emerald-600 dark:text-emerald-400"
											: "text-destructive"
									}`}
								>
									{r.amount >= 0 ? "+" : ""}
									{r.amount}
								</span>
							</div>
						</div>
					))}
					{ledger.length > 5 && (
						<button
							type="button"
							className="pt-1 text-xs text-violet-500 hover:underline"
							onClick={() => setShowAll((v) => !v)}
						>
							{showAll ? "收起" : `查看全部(${ledger.length} 条)`}
						</button>
					)}
				</div>
			)}
		</div>
	);
}
