"use client";

// Minimal hand-rolled Cloudflare Turnstile widget (explicit rendering).
// No third-party dependency: loads the api.js once, renders into a div,
// reports the token up, exposes reset via `resetSignal` bump.
import { useEffect, useRef, useState } from "react";

declare global {
	interface Window {
		turnstile?: {
			render: (el: HTMLElement, opts: Record<string, unknown>) => string;
			reset: (widgetId?: string) => void;
			remove: (widgetId: string) => void;
		};
	}
}

type TurnstileProps = {
	siteKey: string;
	onToken: (token: string | null) => void;
	/** bump this number to reset the widget (e.g. after a failed submit consumed the token) */
	resetSignal?: number;
};

let scriptPromise: Promise<void> | null = null;

function loadTurnstileScript(): Promise<void> {
	if (typeof window === "undefined") return Promise.resolve();
	if (window.turnstile) return Promise.resolve();
	if (scriptPromise) return scriptPromise;
	scriptPromise = new Promise((resolve) => {
		const s = document.createElement("script");
		s.id = "cf-turnstile-script";
		s.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
		s.async = true;
		s.onload = () => resolve();
		document.head.appendChild(s);
	});
	return scriptPromise;
}

export function Turnstile({ siteKey, onToken, resetSignal }: TurnstileProps) {
	const containerRef = useRef<HTMLDivElement>(null);
	const widgetIdRef = useRef<string | null>(null);
	const onTokenRef = useRef(onToken);
	onTokenRef.current = onToken;
	const [ready, setReady] = useState(false);

	useEffect(() => {
		let cancelled = false;
		loadTurnstileScript().then(() => {
			if (cancelled || !containerRef.current || !window.turnstile) return;
			if (widgetIdRef.current) return;
			widgetIdRef.current = window.turnstile.render(containerRef.current, {
				sitekey: siteKey,
				theme: "auto",
				callback: (token: string) => onTokenRef.current(token),
				"expired-callback": () => onTokenRef.current(null),
				"error-callback": () => onTokenRef.current(null),
			});
			setReady(true);
		});
		return () => {
			cancelled = true;
			if (widgetIdRef.current && window.turnstile) {
				window.turnstile.remove(widgetIdRef.current);
				widgetIdRef.current = null;
			}
		};
	}, [siteKey]);

	useEffect(() => {
		if (resetSignal && ready && widgetIdRef.current && window.turnstile) {
			window.turnstile.reset(widgetIdRef.current);
			onTokenRef.current(null);
		}
	}, [resetSignal, ready]);

	return <div ref={containerRef} className="flex justify-center" />;
}
