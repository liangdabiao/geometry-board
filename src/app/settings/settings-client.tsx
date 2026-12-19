"use client";

import { Button } from "@/components/ui/button";
import { Check, KeyRound, User } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { changePassword, updateProfile } from "./actions";

type SettingsClientProps = {
	initialName: string;
	initialImage: string;
	hasPassword: boolean;
	/** "password" = 邮箱注册用户; "oauth" = Google/GitHub 用户(可首次设置密码) */
	loginMethod: "password" | "oauth";
};

export function SettingsClient({
	initialName,
	initialImage,
	hasPassword,
	loginMethod,
}: SettingsClientProps) {
	return (
		<div className="mt-8 space-y-6">
			<ProfileCard initialName={initialName} initialImage={initialImage} />
			<PasswordCard hasPassword={hasPassword} loginMethod={loginMethod} />
		</div>
	);
}

function ProfileCard({
	initialName,
	initialImage,
}: {
	initialName: string;
	initialImage: string;
}) {
	const router = useRouter();
	const [name, setName] = useState(initialName);
	const [image, setImage] = useState(initialImage);
	const [pending, setPending] = useState(false);
	const [msg, setMsg] = useState<{ ok?: boolean; text?: string }>({});

	async function submit(e: React.FormEvent<HTMLFormElement>) {
		e.preventDefault();
		setPending(true);
		setMsg({});
		const res = await updateProfile(new FormData(e.currentTarget));
		setPending(false);
		if (res.error) {
			setMsg({ text: res.error });
			return;
		}
		setMsg({ ok: true, text: "资料已更新" });
		router.refresh();
	}

	return (
		<form
			onSubmit={submit}
			className="rounded-xl border border-border/60 bg-card p-6"
		>
			<div className="flex items-center gap-2">
				<User className="h-4 w-4 text-violet-500" />
				<h2 className="font-semibold">基本信息</h2>
			</div>
			<div className="mt-5 flex items-start gap-5">
				{image ? (
					/* eslint-disable-next-line @next/next/no-img-element */
					<img
						src={image}
						alt="头像"
						className="h-16 w-16 shrink-0 rounded-full border border-border/60 object-cover"
					/>
				) : (
					<div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-indigo-500 via-violet-500 to-fuchsia-500 text-xl text-white">
						{(name || "?").slice(0, 1).toUpperCase()}
					</div>
				)}
				<div className="flex-1 space-y-3">
					<label className="block">
						<span className="text-xs text-muted-foreground">昵称</span>
						<input
							name="name"
							className="mt-1 h-10 w-full rounded-lg border border-input bg-background px-3 text-sm outline-none focus-visible:border-violet-500/60"
							value={name}
							onChange={(e) => setName(e.target.value)}
							maxLength={50}
						/>
					</label>
					<label className="block">
						<span className="text-xs text-muted-foreground">
							头像图片 URL(可选)
						</span>
						<input
							name="image"
							className="mt-1 h-10 w-full rounded-lg border border-input bg-background px-3 text-sm outline-none focus-visible:border-violet-500/60"
							placeholder="https://…/avatar.png"
							value={image}
							onChange={(e) => setImage(e.target.value)}
						/>
					</label>
				</div>
			</div>
			<div className="mt-4 flex items-center gap-3">
				<Button
					type="submit"
					className="bg-gradient-to-r from-indigo-500 via-violet-500 to-fuchsia-500 text-white hover:opacity-90"
					disabled={pending}
				>
					保存资料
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

function PasswordCard({
	hasPassword,
	loginMethod,
}: {
	hasPassword: boolean;
	loginMethod: "password" | "oauth";
}) {
	const [pending, setPending] = useState(false);
	const [msg, setMsg] = useState<{ ok?: boolean; text?: string }>({});

	async function submit(e: React.FormEvent<HTMLFormElement>) {
		e.preventDefault();
		setPending(true);
		setMsg({});
		const form = e.currentTarget;
		const res = await changePassword(new FormData(form));
		setPending(false);
		if (res.error) {
			setMsg({ text: res.error });
			return;
		}
		setMsg({ ok: true, text: "密码已更新" });
		form.reset();
	}

	return (
		<form
			onSubmit={submit}
			className="rounded-xl border border-border/60 bg-card p-6"
		>
			<div className="flex items-center gap-2">
				<KeyRound className="h-4 w-4 text-violet-500" />
				<h2 className="font-semibold">
					{hasPassword ? "修改密码" : "设置密码"}
				</h2>
				{loginMethod === "oauth" && !hasPassword && (
					<span className="rounded-full bg-muted px-2 py-0.5 text-[11px] text-muted-foreground">
						你当前使用 {hasPassword ? "密码" : "OAuth"} 登录,设置密码后可双通道登录
					</span>
				)}
			</div>
			<div className="mt-5 space-y-3">
				{hasPassword && (
					<label className="block">
						<span className="text-xs text-muted-foreground">当前密码</span>
						<input
							name="current"
							type="password"
							className="mt-1 h-10 w-full rounded-lg border border-input bg-background px-3 text-sm outline-none focus-visible:border-violet-500/60"
						/>
					</label>
				)}
				<label className="block">
					<span className="text-xs text-muted-foreground">新密码(至少 8 位)</span>
					<input
						name="next"
						type="password"
						className="mt-1 h-10 w-full rounded-lg border border-input bg-background px-3 text-sm outline-none focus-visible:border-violet-500/60"
					/>
				</label>
			</div>
			<div className="mt-4 flex items-center gap-3">
				<Button type="submit" variant="outline" disabled={pending}>
					{hasPassword ? "更新密码" : "设置密码"}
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
