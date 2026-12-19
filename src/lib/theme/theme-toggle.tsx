"use client";

// Next 15: `ssr: false` is only allowed inside Client Components, so the
// dynamic wrapper lives here while the page keeps importing a single tag.
import dynamic from "next/dynamic";

// Don't SSR the toggle since the value on the server will be different than the client
export const ThemeToggle = dynamic(() => import("./theme-button"), {
	ssr: false,
	// Make sure to code a placeholder so the UI doesn't jump when the component loads
	loading: () => <div className="w-6 h-6" />,
});
