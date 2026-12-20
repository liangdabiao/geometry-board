"use client";

import { Button } from "@/components/ui/button";
import { Turnstile } from "@/components/turnstile";
import { Mail, ShieldCheck, User } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import {
	resendEmailCode,
	startRegister,
	turnstileGate,
	verifyRegisterCode,
} from "@/app/draw/actions";

type LoginCardProps = {
	githubEnabled: boolean;
	turnstileSiteKey?: string;
};

type Mode = "signin" | "register";

// 邮箱密码登录:直接走 Auth.js HTTP 端点(server action 内 signIn 在
// OpenNext/Workers 下会挂起,HTTP 回调链路已实测可靠)。
async function httpCredentialsSignIn(
	email: string,
	password: string,
): Promise<{ error?: string }> {
	const csrfRes = await fetch("/api/auth/csrf");
	if (!csrfRes.ok) return { error: "登录服务不可用,请稍后重试" };
	const { csrfToken } = (await csrfRes.json()) as { csrfToken: string };
	const res = await fetch("/api/auth/callback/credentials", {
		method: "POST",
		headers: { "content-type": "application/x-www-form-urlencoded" },
		body: new URLSearchParams({
			csrfToken,
			email,
			password,
			callbackUrl: `${window.location.origin}/draw`,
			json: "true",
		}),
	});
	if (!res.ok) return { error: "邮箱或密码不正确" };
	return {};
}

// 登录/注册卡片:OAuth + 邮箱密码(登录),注册为两步(表单 → 邮箱验证码,
// 验证开关关闭时注册即自动登录)。
export function LoginCard({ githubEnabled, turnstileSiteKey }: LoginCardProps) {
	const router = useRouter();
	const [mode, setMode] = useState<Mode>("signin");
	const [pending, setPending] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const [tsToken, setTsToken] = useState<string | null>(null);
	const [tsReset, setTsReset] = useState(0);
	// OAuth 表单需要 csrf token(native form POST → 302 → 授权页)
	const [oauthCsrf, setOauthCsrf] = useState<string>("");

	useEffect(() => {
		fetch("/api/auth/csrf")
			.then((r) => (r.ok ? (r.json() as Promise<{ csrfToken?: string }>) : null))
			.then((d) => {
				if (d?.csrfToken) setOauthCsrf(d.csrfToken);
			})
			.catch(() => {});
	}, []);

	// 注册两步状态
	const [regStep, setRegStep] = useState<"form" | "code">("form");
	const [regEmail, setRegEmail] = useState("");
	const [regPassword, setRegPassword] = useState("");
	const [cooldown, setCooldown] = useState(0);

	async function submit(e: React.FormEvent<HTMLFormElement>) {
		e.preventDefault();
		setError(null);
		setPending(true);
		try {
			const formData = new FormData(e.currentTarget);
			if (turnstileSiteKey) formData.set("turnstileToken", tsToken ?? "");

			if (mode === "register" && regStep === "form") {
				const res = await startRegister(formData);
				if (res.error) {
					setError(res.error);
					setPending(false);
					if (turnstileSiteKey) setTsReset((n) => n + 1);
					return;
				}
				const email = res.email ?? String(formData.get("email") ?? "");
				const password = String(formData.get("password") ?? "");
				if (res.verified) {
					// 验证开关关闭:服务端已建号并标记验证,这里走 HTTP 登录
					const login = await httpCredentialsSignIn(email, password);
					if (login.error) {
						setError(login.error);
						setPending(false);
						return;
					}
					router.push("/draw");
					router.refresh();
					return;
				}
				setRegEmail(email);
				setRegPassword(password);
				setRegStep("code");
				startCooldown();
				setPending(false);
				return;
			}

			if (mode === "register") {
				// 验证码校验通过后,同样用 HTTP 登录完成会话
				const res = await verifyRegisterCode(formData);
				if (res?.error) {
					setError(res.error);
					setPending(false);
					return;
				}
				const login = await httpCredentialsSignIn(regEmail, regPassword);
				if (login.error) {
					setError("验证成功,但自动登录失败,请手动登录");
					setPending(false);
					return;
				}
				router.push("/draw");
				router.refresh();
				return;
			}

			// 邮箱密码登录走 HTTP 端点(Auth.js 回调无 Turnstile 钩子),
			// 启用 Turnstile 时先单独消费 token 完成服务端校验
			if (turnstileSiteKey) {
				const gate = await turnstileGate(tsToken ?? "");
				if (gate.error) {
					setError(gate.error);
					setPending(false);
					setTsReset((n) => n + 1);
					return;
				}
			}

			const login = await httpCredentialsSignIn(
				String(formData.get("email") ?? ""),
				String(formData.get("password") ?? ""),
			);
			if (login.error) {
				setError(login.error);
				setPending(false);
				if (turnstileSiteKey) setTsReset((n) => n + 1);
				return;
			}
			router.push("/draw");
			router.refresh();
		} catch {
			setError("网络异常,请重试");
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
		fd.set("email", regEmail);
		const res = await resendEmailCode(fd);
		if (res.error) {
			setError(res.error);
			return;
		}
		startCooldown();
	}

	const emailButtonDisabled =
		pending || Boolean(turnstileSiteKey && !tsToken && !(mode === "register" && regStep === "code"));

	return (
		<div className="w-full max-w-sm rounded-2xl border border-border/60 bg-card p-8 shadow-sm">
			<div className="text-center">
				<div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-indigo-500 via-violet-500 to-fuchsia-500 text-white shadow-lg shadow-violet-500/25">
					<User className="h-7 w-7" />
				</div>
				<h1 className="mt-5 text-lg font-semibold">
					{mode === "register" && regStep === "code"
						? "输入邮箱验证码"
						: mode === "register"
							? "创建你的账号"
							: "登录后开始对话"}
				</h1>
				<p className="mt-2 text-sm leading-relaxed text-muted-foreground">
					{mode === "register" && regStep === "code" ? (
						<>
							验证码已发送至 <span className="font-medium text-foreground">{regEmail}</span>
							,15 分钟内有效。
						</>
					) : (
						"注册后即可使用 AI 几何画板,支持导出 .ggb / TikZ。"
					)}
				</p>
			</div>

			{/* OAuth 仅在第一步出现:native form POST 到 Auth.js signin 端点 */}
			{!(mode === "register" && regStep === "code") && (
				<div className="mt-6 space-y-2">
					<form method="post" action="/api/auth/signin/google">
						<input type="hidden" name="csrfToken" value={oauthCsrf} />
						<input type="hidden" name="callbackUrl" value="/draw" />
						<input type="hidden" name="json" value="true" />
						<Button variant="outline" className="w-full" type="submit">
							<svg className="mr-2 h-4 w-4" viewBox="0 0 24 24">
								<path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.1Z" />
								<path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23Z" />
								<path fill="#FBBC05" d="M5.84 14.1c-.22-.66-.35-1.36-.35-2.1s.13-1.44.35-2.1V7.06H2.18A10.97 10.97 0 0 0 1 12c0 1.77.43 3.45 1.18 4.94l3.66-2.84Z" />
								<path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84C6.71 7.31 9.14 5.38 12 5.38Z" />
							</svg>
							使用 Google 登录
						</Button>
					</form>
					{githubEnabled && (
						<form method="post" action="/api/auth/signin/github">
							<input type="hidden" name="csrfToken" value={oauthCsrf} />
							<input type="hidden" name="callbackUrl" value="/draw" />
							<input type="hidden" name="json" value="true" />
							<Button variant="outline" className="w-full" type="submit">
								<svg className="mr-2 h-4 w-4" viewBox="0 0 24 24" fill="currentColor">
									<path d="M12 .3a12 12 0 0 0-3.8 23.4c.6.1.8-.26.8-.58v-2.04c-3.34.73-4.04-1.6-4.04-1.6-.55-1.4-1.34-1.77-1.34-1.77-1.1-.75.08-.73.08-.73 1.2.08 1.85 1.24 1.85 1.24 1.08 1.85 2.83 1.31 3.52 1 .1-.78.42-1.31.76-1.61-2.67-.3-5.47-1.33-5.47-5.93 0-1.31.47-2.38 1.24-3.22-.13-.3-.54-1.52.11-3.18 0 0 1.01-.32 3.3 1.23a11.5 11.5 0 0 1 6.01 0c2.29-1.55 3.3-1.23 3.3-1.23.65 1.66.24 2.88.12 3.18.77.84 1.23 1.9 1.23 3.22 0 4.61-2.8 5.63-5.48 5.92.43.37.81 1.1.81 2.22v3.29c0 .32.2.7.82.58A12 12 0 0 0 12 .3Z" />
								</svg>
								使用 GitHub 登录
							</Button>
						</form>
					)}
				</div>
			)}

			{!(mode === "register" && regStep === "code") && (
				<div className="my-5 flex items-center gap-3 text-xs text-muted-foreground">
					<span className="h-px flex-1 bg-border" />
					或使用邮箱{mode === "signin" ? "登录" : "注册"}
					<span className="h-px flex-1 bg-border" />
				</div>
			)}

			<form className="space-y-3" onSubmit={submit}>
				{mode === "register" && regStep === "code" ? (
					<>
						<input type="hidden" name="email" value={regEmail} />
						<input type="hidden" name="password" value={regPassword} />
						<input
							className="h-12 w-full rounded-lg border border-input bg-background text-center text-xl font-semibold tracking-[0.5em] outline-none focus-visible:border-violet-500/60"
							placeholder="000000"
							name="code"
							inputMode="numeric"
							autoFocus
							maxLength={6}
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
								onClick={() => { setRegStep("form"); setError(null); }}
							>
								返回修改
							</button>
						</div>
					</>
				) : (
					<>
						{mode === "register" && (
							<input
								className="h-10 w-full rounded-lg border border-input bg-background px-3 text-sm outline-none focus-visible:border-violet-500/60"
								placeholder="昵称"
								name="name"
								maxLength={50}
								required
							/>
						)}
						<input
							className="h-10 w-full rounded-lg border border-input bg-background px-3 text-sm outline-none focus-visible:border-violet-500/60"
							placeholder="邮箱"
							type="email"
							name="email"
							required
						/>
						<div>
							<input
								className="h-10 w-full rounded-lg border border-input bg-background px-3 text-sm outline-none focus-visible:border-violet-500/60"
								placeholder={mode === "register" ? "密码(至少 8 位)" : "密码"}
								type="password"
								name="password"
								required
								minLength={mode === "register" ? 8 : undefined}
							/>
							{mode === "signin" && (
								<p className="mt-1 text-right text-xs">
									<Link href="/forgot-password" className="text-muted-foreground hover:text-violet-500">
										忘记密码?
									</Link>
								</p>
							)}
						</div>
						{turnstileSiteKey && (
							<Turnstile
								siteKey={turnstileSiteKey}
								onToken={setTsToken}
								resetSignal={tsReset}
							/>
						)}
					</>
				)}
				{error && <p className="text-xs text-destructive">{error}</p>}
				<Button
					className="w-full bg-gradient-to-r from-indigo-500 via-violet-500 to-fuchsia-500 text-white hover:opacity-90"
					type="submit"
					disabled={emailButtonDisabled}
				>
					{mode === "register" && regStep === "code" ? (
						<>
							<ShieldCheck className="h-4 w-4" />
							验证并登录
						</>
					) : (
						<>
							<Mail className="h-4 w-4" />
							{pending ? "处理中…" : mode === "signin" ? "邮箱登录" : "注册"}
						</>
					)}
				</Button>
			</form>

			{!(mode === "register" && regStep === "code") && (
				<p className="mt-4 text-center text-xs text-muted-foreground">
					{mode === "signin" ? (
						<>
							还没有账号?{" "}
							<button
								type="button"
								className="text-violet-500 hover:underline"
								onClick={() => { setMode("register"); setRegStep("form"); setError(null); }}
							>
								免费注册
							</button>
						</>
					) : (
						<>
							已有账号?{" "}
							<button
								type="button"
								className="text-violet-500 hover:underline"
								onClick={() => { setMode("signin"); setRegStep("form"); setError(null); }}
							>
								直接登录
							</button>
						</>
					)}
				</p>
			)}
		</div>
	);
}
