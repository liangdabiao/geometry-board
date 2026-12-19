"use client";

import { Button } from "@/components/ui/button";
import { Check, Coins, SlidersHorizontal } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { adjustUserPoints, savePointsConfig } from "./actions";

export function PointsAdminCard({
	config,
}: {
	config: { register_bonus: number; daily_login: number };
}) {
	const router = useRouter();
	const [reg, setReg] = useState(config.register_bonus);
	const [daily, setDaily] = useState(config.daily_login);
	const [pending, setPending] = useState(false);
	const [msg, setMsg] = useState<{ ok?: boolean; text?: string }>({});

	async function submit(e: React.FormEvent<HTMLFormElement>) {
		e.preventDefault();
		setPending(true);
		setMsg({});
		const fd = new FormData(e.currentTarget);
		const res = await savePointsConfig(fd);
		setPending(false);
		if (res.error) {
			setMsg({ text: res.error });
			return;
		}
		setMsg({ ok: true, text: "规则已保存(立即生效)" });
		router.refresh();
	}

	return (
		<form onSubmit={submit} className="rounded-xl border border-border/60 bg-card p-6">
			<div className="flex items-center gap-2">
				<SlidersHorizontal className="h-4 w-4 text-violet-500" />
				<h2 className="font-semibold">积分规则</h2>
			</div>
			<div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
				<label className="block">
					<span className="text-xs text-muted-foreground">注册奖励积分</span>
					<input
						name="register_bonus"
						type="number"
						min={0}
						className="mt-1 h-10 w-full rounded-lg border border-input bg-background px-3 text-sm outline-none focus-visible:border-violet-500/60"
						value={reg}
						onChange={(e) => setReg(Number(e.target.value))}
					/>
				</label>
				<label className="block">
					<span className="text-xs text-muted-foreground">每日登录奖励积分</span>
					<input
						name="daily_login"
						type="number"
						min={0}
						className="mt-1 h-10 w-full rounded-lg border border-input bg-background px-3 text-sm outline-none focus-visible:border-violet-500/60"
						value={daily}
						onChange={(e) => setDaily(Number(e.target.value))}
					/>
				</label>
			</div>
			<div className="mt-4 flex items-center gap-3">
				<Button
					type="submit"
					className="bg-gradient-to-r from-indigo-500 via-violet-500 to-fuchsia-500 text-white hover:opacity-90"
					disabled={pending}
				>
					保存规则
				</Button>
				{msg.text && (
					<span
						className={`flex items-center gap-1 text-xs ${
							msg.ok ? "text-emerald-600 dark:text-emerald-400" : "text-destructive"
						}`}
					>
						{msg.ok && <Check className="h-3.5 w-3.5" />}
						{msg.text}
					</span>
				)}
			</div>
		</form>
	);
}

export function AdjustPointsCard() {
	const [pending, setPending] = useState(false);
	const [msg, setMsg] = useState<{ ok?: boolean; text?: string }>({});

	async function submit(e: React.FormEvent<HTMLFormElement>) {
		e.preventDefault();
		setPending(true);
		setMsg({});
		const fd = new FormData(e.currentTarget);
		const res = await adjustUserPoints(fd);
		setPending(false);
		if (res.error) {
			setMsg({ text: res.error });
			return;
		}
		setMsg({ ok: true, text: "调整成功" });
		(e.target as HTMLFormElement).reset();
	}

	return (
		<form onSubmit={submit} className="rounded-xl border border-border/60 bg-card p-6">
			<div className="flex items-center gap-2">
				<Coins className="h-4 w-4 text-violet-500" />
				<h2 className="font-semibold">手工调整用户积分</h2>
			</div>
			<div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
				<input
					name="email"
					placeholder="用户邮箱"
					className="h-10 rounded-lg border border-input bg-background px-3 text-sm outline-none focus-visible:border-violet-500/60"
				/>
				<input
					name="amount"
					type="number"
					placeholder="±积分(如 50 或 -20)"
					className="h-10 rounded-lg border border-input bg-background px-3 text-sm outline-none focus-visible:border-violet-500/60"
				/>
				<input
					name="description"
					placeholder="备注(可选)"
					className="h-10 rounded-lg border border-input bg-background px-3 text-sm outline-none focus-visible:border-violet-500/60"
				/>
			</div>
			<div className="mt-4 flex items-center gap-3">
				<Button type="submit" variant="outline" disabled={pending}>
					执行调整
				</Button>
				{msg.text && (
					<span
						className={`flex items-center gap-1 text-xs ${
							msg.ok ? "text-emerald-600 dark:text-emerald-400" : "text-destructive"
						}`}
					>
						{msg.ok && <Check className="h-3.5 w-3.5" />}
						{msg.text}
					</span>
				)}
			</div>
		</form>
	);
}
