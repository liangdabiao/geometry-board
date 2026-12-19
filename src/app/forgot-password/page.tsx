import { SiteHeader } from "@/components/site-header";
import { ForgotPasswordClient } from "./forgot-client";

export const dynamic = "force-dynamic";

export default function ForgotPasswordPage() {
	return (
		<div className="flex min-h-screen flex-col bg-background">
			<SiteHeader />
			<main className="flex flex-1 items-center justify-center px-4 py-10">
				<ForgotPasswordClient />
			</main>
		</div>
	);
}
