"use client";

import { Button } from "@/components/ui/button";
import { KeyRound } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { requestReset, resetPassword, resendResetCode } from "./actions";

export function ForgotPasswordClient() {
	const router = useRouter();
	const [step, setStep] = useState<"email" | "reset">("email");
	const [email, setEmail] = useState("");
	const [pending, setPending] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const [cooldown, setCooldown] = useState(0);

	async function submit(e: React.FormEvent<HTMLFormElement>) {
		e.preventDefault();
		setError(null);
		setPending(true);
		try {
			const fd = new FormData(e.currentTarget);

			if (step === "email") {
				const res = await requestReset(fd);
				if (res.error) {
					setError(res.error);
					setPending(false);
					return;
				}
				setEmail(res.email ?? email);
				setStep("reset");
				startCooldown();
				setPending(false);
				return;
			}

			const res = await resetPassword(fd);
			if (res?.error) {
				setError(res.error);
				setPending(false);
				return;
			}
			router.push("/chat");
			router.refresh();
		} catch {
			setPending(false);
		}
	}

	function startCooldown() {
		setCooldown(60);
		const timer = setInterval(() => {
			setCooldown((c) => {
				if (c <= 1) clearInterval(timer);
				return c - 1;
			});
		}, 1000);
	}

	async function resend() {
		if (cooldown > 0) return;
		setError(null);
		const fd = new FormData();
		fd.set("email", email);
		const res = await resendResetCode(fd);
		if (res.error) {
			setError(res.error);
			return;
		}
		startCooldown();
	}

	return (
		<div className="w-full max-w-sm rounded-2xl border border-border/60 bg-card p-8 shadow-sm">
			<div className="text-center">
				<div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-indigo-500 via-violet-500 to-fuchsia-500 text-white shadow-lg shadow-violet-500/25">
					<KeyRound className="h-7 w-7" />
				</div>
				<h1 className="mt-5 text-lg font-semibold">重置密码</h1>
				<p className="mt-2 text-sm leading-relaxed text-muted-foreground">
					{step === "email"
						? "输入注册邮箱,我们会发送验证码。"
						: <>验证码已发送至 <span className="font-medium text-foreground">{email}</span>。</>}
				</p>
			</div>

			<form className="mt-6 space-y-3" onSubmit={submit}>
				{step === "email" ? (
					<input
						className="h-10 w-full rounded-lg border border-input bg-background px-3 text-sm outline-none focus-visible:border-violet-500/60"
						placeholder="注册邮箱"
						type="email"
						name="email"
						autoFocus
					/>
				) : (
					<>
						<input type="hidden" name="email" value={email} />
						<input
							className="h-12 w-full rounded-lg border border-input bg-background text-center text-xl font-semibold tracking-[0.5em] outline-none focus-visible:border-violet-500/60"
							placeholder="000000"
							name="code"
							inputMode="numeric"
							autoFocus
							maxLength={6}
						/>
						<input
							className="h-10 w-full rounded-lg border border-input bg-background px-3 text-sm outline-none focus-visible:border-violet-500/60"
							placeholder="新密码(至少 8 位)"
							type="password"
							name="password"
							minLength={8}
						/>
						<div className="text-center text-xs text-muted-foreground">
							没收到?{" "}
							<button
								type="button"
								className="text-violet-500 hover:underline disabled:opacity-50"
								onClick={resend}
								disabled={cooldown > 0}
							>
								{cooldown > 0 ? `重新发送(${cooldown}s)` : "重新发送"}
							</button>
							{" · "}
							<button
								type="button"
								className="text-violet-500 hover:underline"
								onClick={() => { setStep("email"); setError(null); }}
							>
								返回
							</button>
						</div>
					</>
				)}
				{error && <p className="text-xs text-destructive">{error}</p>}
				<Button
					className="w-full bg-gradient-to-r from-indigo-500 via-violet-500 to-fuchsia-500 text-white hover:opacity-90"
					type="submit"
					disabled={pending}
				>
					{pending ? "处理中…" : step === "email" ? "发送验证码" : "重置密码"}
				</Button>
			</form>

			<p className="mt-4 text-center text-xs text-muted-foreground">
				想起来密码了?{" "}
				<Link href="/chat" className="text-violet-500 hover:underline">
					直接登录
				</Link>
			</p>
		</div>
	);
}
