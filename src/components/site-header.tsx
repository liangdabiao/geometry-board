import Link from "next/link";
import { LogIn, LogOut, Settings, ShieldCheck, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ThemeToggle } from "@/lib/theme/theme-toggle";

type SiteHeaderProps = {
	user?: { name?: string | null; email?: string | null } | null;
	logoutAction?: () => Promise<void>;
	isAdmin?: boolean;
};

// 顶部导航:未登录展示"登录"按钮;登录后展示用户、设置、(管理员)后台与退出入口。
export function SiteHeader({ user, logoutAction, isAdmin }: SiteHeaderProps) {
	const loggedIn = Boolean(user);
	return (
		<header className="sticky top-0 z-40 w-full border-b border-border/60 bg-background/80 backdrop-blur">
			<div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4">
				<Link href="/" className="flex items-center gap-2 font-semibold">
					<span className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-indigo-500 via-violet-500 to-fuchsia-500 text-white shadow-sm">
						<Sparkles className="h-4.5 w-4.5" size={18} />
					</span>
					<span className="tracking-tight">几何画板</span>
				</Link>

				<nav className="hidden items-center gap-6 text-sm text-muted-foreground md:flex">
					<Link href="/#features" className="transition-colors hover:text-foreground">
						功能
					</Link>
					<Link href="/draw" className="transition-colors hover:text-foreground">
						画板
					</Link>
					{loggedIn && (
						<>
							<Link href="/drawings" className="transition-colors hover:text-foreground">
								作品库
							</Link>
							<Link href="/settings" className="transition-colors hover:text-foreground">
								设置
							</Link>
						</>
					)}
					{loggedIn && isAdmin && (
						<Link
							href="/admin"
							className="flex items-center gap-1 transition-colors hover:text-foreground"
						>
							<ShieldCheck className="h-3.5 w-3.5" />
							管理后台
						</Link>
					)}
					
				</nav>

				<div className="flex items-center gap-2">
					<ThemeToggle />
					{loggedIn ? (
						<>
							<Button variant="ghost" size="sm" asChild>
								<Link
									href="/settings"
									className="flex items-center gap-1.5"
									title="个人设置"
								>
									<Settings className="h-4 w-4" />
									<span className="hidden max-w-[120px] truncate sm:inline">
										{user?.name ?? user?.email}
									</span>
								</Link>
							</Button>
							{logoutAction && (
								<form action={logoutAction}>
									<Button variant="ghost" size="sm" type="submit" title="退出登录">
										<LogOut className="h-4 w-4" />
									</Button>
								</form>
							)}
						</>
					) : (
						<Button size="sm" asChild>
							<Link href="/chat">
								<LogIn className="h-4 w-4" />
								登录
							</Link>
						</Button>
					)}
				</div>
			</div>
		</header>
	);
}
