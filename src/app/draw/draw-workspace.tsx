"use client";
import Link from "next/link";
import { Button } from "@/components/ui/button";

/**
 * 几何画板工作台(React 19 移植自 Geogebra-WebChat 的 App.tsx)。
 * 左侧 GeoGebra 画板 + 右侧 AI 聊天,浏览器内工具循环:
 * 模型产出 GeoGebra 命令 → 画板执行 → 结果回灌 → 最终文字讲解(KaTeX 渲染)。
 */

import katex from "katex";
import { marked } from "marked";
import {
	useCallback,
	useEffect,
	useRef,
	useState,
	type FormEvent,
	type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import { runChatStep, buildUserContent, stripImageParts } from "@/ai-client";
import { beginDrawRun } from "./actions";
import { mountGeoGebra, type GeoGebraController } from "@/geogebra";
import type { ModelMessage } from "ai";
import { prepareImage, MAX_IMAGES, type PreparedImage } from "@/lib/image";
import {
	timestampName,
	downloadBase64,
	downloadText,
	fileToBase64,
	copyText,
} from "@/lib/export";
import {
	assembleDocument,
	buildCompactTikZ,
	buildSnapshotTikZ,
	diffGeometry,
	expectedGeometry,
	extractTikzPicture,
	parsePgfGeometry,
	patchPgfWithMissing,
} from "@/lib/tikz";
import { Coins, GripVertical } from "lucide-react";

type SaveState = "idle" | "saving" | "saved" | "error";

type DrawWorkspaceProps = {
	userId: string;
	userName: string;
	/** HMAC token identifying this user to /api/llm-proxy */
	token: string;
	pointsBalance: number;
	initialDrawingId?: string;
};

function preprocessMarkdown(text: string): string {
	text = text
		.replace(/\\\(/g, "$")
		.replace(/\\\)/g, "$")
		.replace(/\\\[/g, "$$")
		.replace(/\\\]/g, "$$");
	return text.replace(/\[([^\[\]]+)\](?!\s*\()/g, (match, content) => {
		if (/\\/.test(content)) return `$${content}$`;
		return match;
	});
}

// KaTeX 默认输出 html+mathml 两份,mathml 层会让复制文本出现重复,
// 这里只保留 html 输出;需要 LaTeX 原文时用「复制原文」按钮。
function renderMath(text: string): string {
	const render = (code: string, displayMode: boolean): string | null => {
		try {
			return katex.renderToString(code.trim(), {
				displayMode,
				throwOnError: false,
				strict: "ignore",
				output: "html",
			});
		} catch {
			return null;
		}
	};
	text = text.replace(/\$\$([\s\S]+?)\$\$/g, (m, code: string) => render(code, true) ?? m);
	text = text.replace(/(?<!\$)\$([\s\S]{1,400}?)\$(?!\$)/g, (m, code: string) =>
		code.includes("\n\n") ? m : render(code, false) ?? m,
	);
	return text;
}

interface UiMessage {
	id: number;
	role: "user" | "assistant";
	content: string;
	activity: string[];
	images?: string[];
	pending?: boolean;
}

type WaitPhase = "reading" | "drawing" | "writing";
const WAIT_TEXT: Record<WaitPhase, string> = {
	reading: "正在读题、分析图形关系…",
	drawing: "正在生成并执行 GeoGebra 作图命令…",
	writing: "正在生成解答文字…",
};

type ExportKind = "ggb" | "tikz" | "tikz-compact" | "png" | "svg";

let _id = 1;
const nextId = () => _id++;

const DEFAULT_SPLIT = 58;
const MIN_SPLIT = 25;
const MAX_SPLIT = 78;
const LS_SPLIT = "geo-board-split";

export function DrawWorkspace({
	userId,
	userName,
	token,
	pointsBalance: initialBalance,
	initialDrawingId,
}: DrawWorkspaceProps) {
	const [messages, setMessages] = useState<UiMessage[]>([]);
	const [coreMessages, setCoreMessages] = useState<ModelMessage[]>([]);
	const [input, setInput] = useState("");
	const [running, setRunning] = useState(false);
	const [ggbReady, setGgbReady] = useState(false);
	const [ggbStatus, setGgbStatus] = useState("正在加载 GeoGebra 画板…");
	const [pendingImages, setPendingImages] = useState<PreparedImage[]>([]);
	const [hint, setHint] = useState("");
	const [busy, setBusy] = useState("");
	const [dragOver, setDragOver] = useState(false);
	const [lastTikZ, setLastTikZ] = useState("");
	const [balance, setBalance] = useState(initialBalance);
	const [serverInfo, setServerInfo] = useState<{ baseURL: string; model: string; serverKey: boolean } | null>(null);

	// ── 作品持久化状态 ──
	const [currentId, setCurrentId] = useState<string | null>(null);
	const [title, setTitle] = useState("未命名作品");
	const [saveState, setSaveState] = useState<SaveState>("idle");
	const [saveError, setSaveError] = useState<string | null>(null);
	const [lastSavedAt, setLastSavedAt] = useState<Date | null>(null);
	const savingRef = useRef(false);
	const lastHashRef = useRef<string | null>(null);

	const savedSplit = Number(
		typeof window !== "undefined" ? localStorage.getItem(LS_SPLIT) : "",
	);
	const [splitPct, setSplitPct] = useState<number>(
		Number.isFinite(savedSplit) && savedSplit >= MIN_SPLIT && savedSplit <= MAX_SPLIT
			? savedSplit
			: DEFAULT_SPLIT,
	);
	const [resizing, setResizing] = useState(false);
	const [waitPhase, setWaitPhase] = useState<WaitPhase>("reading");
	const [waited, setWaited] = useState(0);

	const mainRef = useRef<HTMLElement>(null);
	const scrollRef = useRef<HTMLDivElement>(null);
	const imageInputRef = useRef<HTMLInputElement>(null);
	const ggbFileRef = useRef<HTMLInputElement>(null);
	const ggbRef = useRef<GeoGebraController | null>(null);
	const hintTimer = useRef<number | undefined>(null);
	const lastSplitDown = useRef(0);

	function showHint(text: string) {
		setHint(text);
		if (hintTimer.current) clearTimeout(hintTimer.current);
		hintTimer.current = window.setTimeout(() => setHint(""), 5000);
	}

	// 服务端配置探测:告知前端 Key 是否已注入 + 默认 baseURL/模型名
	useEffect(() => {
		(async () => {
			try {
				const res = await fetch("/api/llm-proxy");
				if (!res.ok) return;
				const data = (await res.json()) as { baseURL?: string; model?: string; serverKey?: boolean };
				setServerInfo({ baseURL: data.baseURL ?? "", model: data.model ?? "", serverKey: Boolean(data.serverKey) });
			} catch { /* offline */ }
		})();
	}, []);

	useEffect(() => {
		(async () => {
			try {
				const controller = await mountGeoGebra("ggb-container");
				ggbRef.current = controller;
				setGgbReady(true);
				const cap = controller.capabilities();
				const missing = [
					!cap.ggb && ".ggb",
					!cap.tikz && "TikZ(将走降级生成器)",
					!cap.svg && "SVG",
					!cap.png && "PNG",
					!cap.openGgb && "打开 .ggb",
				].filter(Boolean);
				setGgbStatus(
					missing.length
						? `画板就绪 ${cap.version} · 部分导出能力缺失:${missing.join("、")}`
						: `画板就绪 ${cap.version}`,
				);
			} catch (e) {
				setGgbStatus("画板加载失败:" + (e as Error).message);
			}
		})();
	}, []);

	useEffect(() => {
		if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
	}, [messages]);

	// ── 作品持久化 ──

	function xmlHash(): string {
		const xml = ggbRef.current?.getXML() ?? "";
		let h = 5381;
		for (let i = 0; i < xml.length; i++) h = ((h << 5) + h + xml.charCodeAt(i)) | 0;
		return String(h);
	}

	async function makeThumb(): Promise<string | null> {
		try {
			const ggb = ggbRef.current;
			if (!ggb) return null;
			const pngB64 = await ggb.exportPNGBase64();
			const img = new Image();
			img.src = "data:image/png;base64," + pngB64;
			await new Promise((res, rej) => {
				img.onload = () => res(null);
				img.onerror = () => rej(new Error("thumb decode failed"));
			});
			const w = 320;
			const h = Math.max(1, Math.round((img.height / img.width) * w)) || 180;
			const c = document.createElement("canvas");
			c.width = w;
			c.height = h;
			const ctx = c.getContext("2d");
			if (!ctx) return null;
			ctx.fillStyle = "#fff";
			ctx.fillRect(0, 0, w, h);
			ctx.drawImage(img, 0, 0, w, h);
			return c.toDataURL("image/jpeg", 0.7);
		} catch {
			return null;
		}
	}

	const save = useCallback(async () => {
		const ggb = ggbRef.current;
		if (!ggb || !ggbReady || savingRef.current) return;
		savingRef.current = true;
		setSaveState("saving");
		setSaveError(null);
		try {
			const ggbData = await ggb.getGgbBase64();
			if (ggbData.length > 1_500_000) {
				setSaveState("error");
				setSaveError("作品数据过大(>1.5MB),无法保存——请删除部分对象后重试");
				return;
			}
			const thumb = await makeThumb();
			const res = await fetch("/api/drawings", {
				method: "POST",
				headers: { "content-type": "application/json" },
				body: JSON.stringify({
					id: currentIdRef.current ?? undefined,
					title: titleRef.current,
					ggbData,
					thumb: thumb ?? undefined,
				}),
			});
			const data = (await res.json().catch(() => ({}))) as { id?: string; error?: string };
			if (!res.ok) {
				setSaveState("error");
				setSaveError(data.error ?? "保存失败");
				return;
			}
			if (data.id) currentIdRef.current = data.id;
			lastHashRef.current = xmlHash();
			setLastSavedAt(new Date());
			setSaveState("saved");
		} catch (e) {
			setSaveState("error");
			setSaveError((e as Error).message);
		} finally {
			savingRef.current = false;
		}
	}, [ggbReady]);

	// refs mirror state for interval/keydown closures
	const currentIdRef = useRef<string | null>(null);
	const titleRef = useRef(title);
	titleRef.current = title;

	useEffect(() => {
		if (!ggbReady) return;
		let cancelled = false;
		(async () => {
			try {
				let target = initialDrawingId;
				if (!target) {
					const res = await fetch("/api/drawings");
					if (!res.ok) return;
					const data = (await res.json()) as { drawings?: { id: string }[] };
					target = data.drawings?.[0]?.id;
				}
				if (!target || cancelled) return;
				const res = await fetch(`/api/drawings/${target}`);
				if (!res.ok) return;
				const data = (await res.json()) as {
					drawing?: { id: string; title: string; ggbData: string };
				};
				if (!data.drawing?.ggbData || cancelled) return;
				await ggbRef.current?.openGgbBase64(data.drawing.ggbData);
				if (cancelled) return;
				currentIdRef.current = data.drawing.id;
				setCurrentId(data.drawing.id);
				setTitle(data.drawing.title || "未命名作品");
				lastHashRef.current = xmlHash();
				setSaveState("saved");
				setLastSavedAt(new Date());
			} catch { /* keep fresh canvas on any load failure */ }
		})();
		return () => {
			cancelled = true;
		};
	}, [ggbReady, initialDrawingId]);

	// 定时自动保存:XML 哈希变化才写
	useEffect(() => {
		if (!ggbReady) return;
		const timer = window.setInterval(() => {
			if (savingRef.current) return;
			const h = xmlHash();
			if (h !== lastHashRef.current) void save();
		}, 15_000);
		return () => window.clearInterval(timer);
	}, [ggbReady, save]);

	// AI 作图完成 → 标脏并立即保存
	const triggerSaveAfterAi = useCallback(() => {
		lastHashRef.current = null;
		void save();
	}, [save]);

	useEffect(() => {
		const onKey = (e: KeyboardEvent) => {
			if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
				e.preventDefault();
				void save();
			}
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	}, [save]);

	function newDrawing() {
		const ggb = ggbRef.current;
		if (!ggb) return;
		ggb.reset();
		currentIdRef.current = null;
		setCurrentId(null);
		setTitle("未命名作品");
		lastHashRef.current = null;
		setMessages([]);
		setCoreMessages([]);
		setSaveState("idle");
		showHint("已新建空白画板(保存后进入作品库)");
	}

	useEffect(() => {
		if (!running) return;
		const startedAt = Date.now();
		setWaited(0);
		const timer = window.setInterval(
			() => setWaited(Math.floor((Date.now() - startedAt) / 1000)),
			1000,
		);
		return () => window.clearInterval(timer);
	}, [running]);

	function patchMessage(id: number, fn: (m: UiMessage) => UiMessage) {
		setMessages((prev) => prev.map((m) => (m.id === id ? fn(m) : m)));
	}

	// ---------- 分栏拖动 ----------

	const persistSplit = useCallback((pct: number) => {
		localStorage.setItem(LS_SPLIT, pct.toFixed(1));
	}, []);

	const startResize = useCallback(
		(e: React.PointerEvent) => {
			const now = Date.now();
			if (now - lastSplitDown.current < 350) {
				lastSplitDown.current = 0;
				setSplitPct(DEFAULT_SPLIT);
				persistSplit(DEFAULT_SPLIT);
				ggbRef.current?.resize();
				return;
			}
			lastSplitDown.current = now;
			const rect = mainRef.current?.getBoundingClientRect();
			if (!rect || rect.width < 1) return;
			setResizing(true);
			document.body.classList.add("is-resizing");
			const onMove = (ev: PointerEvent) => {
				const pct = ((ev.clientX - rect.left) / rect.width) * 100;
				setSplitPct(Math.min(MAX_SPLIT, Math.max(MIN_SPLIT, pct)));
			};
			const onUp = () => {
				window.removeEventListener("pointermove", onMove);
				window.removeEventListener("pointerup", onUp);
				window.removeEventListener("pointercancel", onUp);
				document.body.classList.remove("is-resizing");
				setResizing(false);
				persistSplit(splitPct);
				ggbRef.current?.resize();
			};
			window.addEventListener("pointermove", onMove);
			window.addEventListener("pointerup", onUp);
			window.addEventListener("pointercancel", onUp);
		},
		[persistSplit, splitPct],
	);

	// ---------- 图片上传 ----------

	async function addFiles(files: File[]) {
		const images = files.filter((f) => f.type.startsWith("image/"));
		if (!images.length) return;
		const room = MAX_IMAGES - pendingImages.length;
		if (room <= 0) {
			showHint(`最多同时上传 ${MAX_IMAGES} 张图片`);
			return;
		}
		const picked = images.slice(0, room);
		const prepared: PreparedImage[] = [];
		for (const f of picked) {
			try {
				prepared.push(await prepareImage(f));
			} catch (err) {
				showHint(`「${f.name}」处理失败:${(err as Error).message}`);
			}
		}
		if (prepared.length) setPendingImages((prev) => [...prev, ...prepared]);
		if (images.length > room) showHint(`最多 ${MAX_IMAGES} 张,已忽略多余图片`);
	}

	function onComposerPaste(e: React.ClipboardEvent) {
		const items = Array.from(e.clipboardData?.items ?? []);
		const files = items
			.filter((item) => item.kind === "file" && item.type.startsWith("image/"))
			.map((item) => item.getAsFile())
			.filter((f): f is File => !!f);
		if (files.length) {
			e.preventDefault();
			void addFiles(files);
		}
	}

	// ---------- 导出 ----------

	async function buildTikZ(mode: "full" | "compact") {
		const ggb = ggbRef.current!;
		const objects = ggb.inspectObjects();
		const xml = ggb.getXML();
		let raw = "";
		try {
			raw = await ggb.exportTikZ();
		} catch {
			raw = "";
		}

		if (!raw.trim()) {
			const doc = buildSnapshotTikZ(objects, xml);
			return {
				document: doc,
				snippet: extractTikzPicture(doc),
				note: "引擎 exportPGF 不可用,已改用对象快照生成",
			};
		}

		if (mode === "compact") {
			const c = buildCompactTikZ(raw);
			return {
				document: c.document,
				snippet: c.snippet,
				note: `精简版:去掉坐标轴/网格,合并 ${c.stats.removedDuplicates} 条重复绘图,坐标取 2 位小数`,
			};
		}

		const expected = expectedGeometry(objects, xml);
		const actual = parsePgfGeometry(raw);
		const missing = diffGeometry(expected, actual);
		let patched = raw;
		let added = 0;
		let colorDefs: string[] = [];
		if (missing.total > 0) {
			const r = patchPgfWithMissing(raw, missing, objects);
			patched = r.patched;
			added = r.added;
			colorDefs = r.pool.defs;
		}
		const assembled = assembleDocument(patched, colorDefs);
		const note =
			added > 0
				? `检测到 ${missing.total} 个对象未出现在引擎导出中(多为同名覆盖),已自动补齐 ${added} 个`
				: `已校验 ${expected.edges.size} 条线段 / ${expected.circles.size} 个圆,导出内容与画板一致`;
		return { document: assembled.document, snippet: assembled.snippet, note };
	}

	async function exportTikZ(mode: "full" | "compact") {
		const ggb = ggbRef.current!;
		try {
			const parts = await buildTikZ(mode);
			downloadText(parts.document, timestampName("tex"), "application/x-tex;charset=utf-8");
			setLastTikZ(parts.snippet);
			showHint(`${mode === "compact" ? "精简" : "完整"} TikZ 已导出 · ${parts.note}`);
		} catch (e) {
			try {
				const svg = await ggb.exportSVG();
				downloadText(svg, timestampName("svg"), "image/svg+xml;charset=utf-8");
				showHint(`TikZ 不可用,已改为导出 SVG:${(e as Error).message}`);
			} catch {
				showHint(`TikZ 导出失败:${(e as Error).message}`);
			}
		}
	}

	async function doExport(kind: ExportKind) {
		const ggb = ggbRef.current;
		if (!ggb || !ggbReady) {
			showHint("画板尚未就绪,请稍候");
			return;
		}
		setBusy(kind);
		try {
			if (kind === "ggb") {
				const b64 = await ggb.getGgbBase64();
				downloadBase64(b64, "application/vnd.geogebra.file", timestampName("ggb"));
				showHint("已导出 .ggb 文件");
			} else if (kind === "png") {
				const b64 = await ggb.exportPNGBase64();
				downloadBase64(b64, "image/png", timestampName("png"));
				showHint("已导出 PNG 图片");
			} else if (kind === "svg") {
				const svg = await ggb.exportSVG();
				downloadText(svg, timestampName("svg"), "image/svg+xml;charset=utf-8");
				showHint("已导出 SVG 图片");
			} else if (kind === "tikz") {
				await exportTikZ("full");
			} else if (kind === "tikz-compact") {
				await exportTikZ("compact");
			}
		} catch (e) {
			showHint(`导出失败:${(e as Error).message}`);
		} finally {
			setBusy("");
		}
	}

	async function copyTikZ() {
		const ggb = ggbRef.current;
		if (!ggb) return;
		setBusy("copy");
		try {
			const snippet = lastTikZ || (await buildTikZ("full")).snippet;
			setLastTikZ(snippet);
			showHint((await copyText(snippet)) ? "已复制 tikzpicture 片段" : "复制失败,请检查剪贴板权限");
		} catch (e) {
			showHint(`复制失败:${(e as Error).message}`);
		} finally {
			setBusy("");
		}
	}

	async function onGgbFile(e: React.ChangeEvent<HTMLInputElement>) {
		const file = e.target.files?.[0];
		if (!file) return;
		try {
			if (!/\.ggb$/i.test(file.name)) throw new Error("请选择 .ggb 文件");
			const b64 = await fileToBase64(file);
			await ggbRef.current!.openGgbBase64(b64);
			showHint(`已打开 ${file.name}`);
		} catch (err) {
			showHint(`打开失败:${(err as Error).message}`);
		} finally {
			e.target.value = "";
		}
	}

	// ---------- 对话 ----------

	async function sendMessage() {
		const ggb = ggbRef.current;
		const text = input.trim();
		const images = pendingImages;
		if ((!text && images.length === 0) || running) return;
		if (!ggbReady || !ggb) {
			setGgbStatus("画板尚未就绪,请稍候…");
			return;
		}

		const userMsg: UiMessage = {
			id: nextId(),
			role: "user",
			content: text,
			images: images.map((img) => img.dataUrl),
			activity: [],
		};
		const aId = nextId();
		const assistantMsg: UiMessage = { id: aId, role: "assistant", content: "", activity: [], pending: true };
		setMessages((p) => [...p, userMsg, assistantMsg]);

		const core: ModelMessage[] = [
			...stripImageParts(coreMessages),
			{ role: "user", content: buildUserContent(text, images) },
		];
		setCoreMessages(core);
		setInput("");
		setPendingImages([]);
		setWaitPhase("reading");
		setRunning(true);

		let acc = "";
		try {
			// 一次发送只扣一次费,签发短期票据供工具循环内后续 step 免扣放行
			const run = await beginDrawRun();
			if (run.error) {
				const errMsg = run.error;
				if (typeof run.balance === "number") setBalance(run.balance);
				patchMessage(aId, (m) => ({
					...m,
					content: m.content || errMsg,
					activity: [...m.activity, `⚠ ${errMsg}`],
					pending: false,
				}));
				setRunning(false);
				return;
			}
			if (typeof run.balance === "number") setBalance(run.balance);

			// 工具循环:每个 step 是一条独立短连接(90s 超时,失败重试一次),
			// 不再依赖一条 SSE 长连接跨全程——长连接会被网络中间设备间歇掐断,
			// 表现为无限挂起。无工具调用的 step 即最终解释文字,循环结束。
			const loopMessages: ModelMessage[] = [...core];
			const MAX_STEPS = 12;
			const STEP_TIMEOUT_MS = 90_000;
			for (let step = 0; step < MAX_STEPS; step++) {
				const stepStartAcc = acc;
				let stepError: string | null = null;
				let responseMessages: ModelMessage[] = [];

				for (let attempt = 0; attempt < 3; attempt++) {
					const ac = new AbortController();
					const timer = window.setTimeout(() => ac.abort(), STEP_TIMEOUT_MS);
					stepError = null;
					responseMessages = [];
					if (attempt > 0) {
						// 退避后重试:新请求可能落到不同节点,避开故障路径
						await new Promise((r) => setTimeout(r, 1500 * attempt));
						acc = stepStartAcc;
						patchMessage(aId, (m) => ({
							...m,
							content: acc,
							activity: [...m.activity, "⚠ 本步网络中断,自动重试…"],
						}));
					}
					try {
						// 图片只在第一步发送,后续 step 用文字占位替代
						const stepMessages = step === 0 ? loopMessages : stripImageParts(loopMessages);
						const stepResult = runChatStep({
							messages: stepMessages,
							model: serverInfo?.model ?? "",
							baseURL: serverInfo?.baseURL || undefined,
							runTicket: run.ticket,
							controller: ggb,
							signal: ac.signal,
						});
						for await (const part of stepResult.fullStream) {
							if (part.type === "text-delta" && part.text) {
								acc += part.text;
								if (waitPhase !== "writing") setWaitPhase("writing");
								patchMessage(aId, (m) => ({ ...m, content: acc }));
							} else if (part.type === "tool-call") {
								setWaitPhase("drawing");
								patchMessage(aId, (m) => ({
									...m,
									activity: [...m.activity, `调用工具 ${part.toolName}`],
								}));
							} else if (part.type === "tool-result") {
								patchMessage(aId, (m) => ({
									...m,
									activity: [...m.activity, "✓ 已写入画板"],
								}));
							} else if (part.type === "error") {
								stepError = (part as { error?: { message?: string } }).error?.message ?? "未知错误";
							}
						}
						responseMessages = ((await stepResult.response).messages ?? []) as ModelMessage[];
					} catch (e) {
						stepError = (e as Error).message || String(e);
					} finally {
						window.clearTimeout(timer);
					}
					if (!stepError) break;
				}

				if (stepError) {
					acc = stepStartAcc;
					const isTimeout = /abort|timeout|timed out/i.test(stepError);
					const msg = isTimeout
						? `第 ${step + 1} 步超时,已自动重试仍失败——画板保留已绘制内容,请稍后重发`
						: `生成中断:${stepError}`;
					patchMessage(aId, (m) => ({
						...m,
						content: m.content || "生成中断,画板保留已绘制内容。",
						activity: [...m.activity, `⚠ ${msg}`],
						pending: false,
					}));
					break;
				}

				// 无工具调用 → 本步为最终解释文字,循环结束
				const hasTool = responseMessages.some((m) => m.role === "tool");
				loopMessages.push(...responseMessages);
				if (!hasTool) break;
				// 预算过半强制收尾:开放证明题模型会反复重画,把解释文字挤掉
				if (step >= 6) {
					loopMessages.push({
						role: "user",
						content: "画板构造已基本完成,不要再调用任何工具。请现在直接输出最终简短中文解释(几何关系与证明思路)。",
					});
				}
			}

			if (!acc.trim()) acc = "(已完成作图)";
			patchMessage(aId, (m) => ({ ...m, content: acc, pending: false }));
			setCoreMessages([...core, { role: "assistant", content: acc }]);
			// AI 作图完成 → 立即自动保存画板(计费已在 beginDrawRun 完成)
			triggerSaveAfterAi();
		} catch (e) {
			const msg = (e as Error).message ?? String(e);
			patchMessage(aId, (m) => ({
				...m,
				content: m.content || `出错:${msg}`,
				activity: [...m.activity, `⚠ ${msg}`],
				pending: false,
			}));
		} finally {
			setRunning(false);
		}
	}

	function onKey(e: ReactKeyboardEvent<HTMLTextAreaElement>) {
		if (e.key === "Enter" && !e.shiftKey) {
			e.preventDefault();
			sendMessage();
		}
	}

	function onSplitKeyDown(e: React.KeyboardEvent) {
		const step = e.shiftKey ? 5 : 2;
		let next: number | null = null;
		if (e.key === "ArrowLeft") next = Math.max(MIN_SPLIT, splitPct - step);
		else if (e.key === "ArrowRight") next = Math.min(MAX_SPLIT, splitPct + step);
		else if (e.key === "Enter" || e.key === "Home") next = DEFAULT_SPLIT;
		if (next === null) return;
		e.preventDefault();
		setSplitPct(next);
		persistSplit(next);
		ggbRef.current?.resize();
	}

	return (
		<>
			{/* 工作台顶栏:标题 / 保存状态 / 操作 */}
			<div className="flex h-12 shrink-0 items-center justify-between gap-3 border-b border-border/60 px-4">
				<div className="flex min-w-0 items-center gap-2">
					<button
						type="button"
						onClick={newDrawing}
						className="shrink-0 rounded-md border border-border/60 px-2.5 py-1 text-xs text-muted-foreground transition-colors hover:border-violet-500/40 hover:text-foreground"
					>
						＋ 新建
					</button>
					<input
						value={title}
						onChange={(e) => setTitle(e.target.value.slice(0, 80))}
						className="h-8 w-44 rounded-md border border-transparent bg-transparent px-2 text-sm font-medium outline-none transition-colors hover:border-input focus-visible:border-violet-500/60"
						title="作品标题(自动保存)"
					/>
					<span
						className={`shrink-0 text-[11px] ${
							saveState === "error"
								? "text-destructive"
								: saveState === "saving"
									? "text-muted-foreground"
									: "text-emerald-600 dark:text-emerald-400"
						}`}
					>
						{saveState === "saving"
							? "保存中…"
							: saveState === "saved"
								? `✓ 已保存${lastSavedAt ? " " + lastSavedAt.toLocaleTimeString() : ""}`
								: saveState === "error"
									? (saveError ?? "保存失败")
									: "未保存(编辑后自动保存)"}
					</span>
				</div>
				<div className="flex shrink-0 items-center gap-2">
					<Button variant="outline" size="sm" onClick={() => void save()} disabled={!ggbReady || saveState === "saving"}>
						保存
					</Button>
					<Button variant="ghost" size="sm" asChild>
						<Link href="/drawings">我的作品</Link>
					</Button>
				</div>
			</div>

			<main
				ref={mainRef}
				className="flex min-h-0 flex-1"
				style={{ ["--split" as string]: `${splitPct}%` }}
			>
				{/* 画板区 */}
				<section className="flex min-w-0 flex-col" style={{ width: "var(--split)" }}>
					<div className="flex items-center justify-between gap-2 border-b border-border/60 px-3 py-1.5">
						<span className="truncate text-[11px] text-muted-foreground" title={ggbStatus}>
							{ggbStatus}
						</span>
						<div className="flex flex-wrap justify-end gap-1.5">
							{(
								[
									["ggb", "导出 .ggb"],
									["tikz", "导出 TikZ"],
									["tikz-compact", "精简 TikZ"],
									["png", "PNG"],
									["svg", "SVG"],
								] as [ExportKind, string][]
							).map(([kind, label]) => (
								<button
									key={kind}
									type="button"
									disabled={!ggbReady || !!busy}
									onClick={() => doExport(kind)}
									className="rounded-md border border-border/60 px-2 py-1 text-[11px] text-muted-foreground transition-colors hover:border-violet-500/40 hover:text-foreground disabled:opacity-50"
								>
									{busy === kind ? "导出中…" : label}
								</button>
							))}
							<button
								type="button"
								disabled={!ggbReady || !!busy}
								onClick={copyTikZ}
								className="rounded-md border border-border/60 px-2 py-1 text-[11px] text-muted-foreground transition-colors hover:border-violet-500/40 hover:text-foreground disabled:opacity-50"
							>
								{busy === "copy" ? "处理中…" : "复制 TikZ"}
							</button>
							<button
								type="button"
								disabled={!ggbReady || !!busy}
								onClick={() => ggbFileRef.current?.click()}
								className="rounded-md border border-border/60 px-2 py-1 text-[11px] text-muted-foreground transition-colors hover:border-violet-500/40 hover:text-foreground disabled:opacity-50"
							>
								打开 .ggb
							</button>
						</div>
					</div>
					{hint && (
						<div className="border-b border-violet-500/20 bg-violet-500/10 px-3 py-1.5 text-[11px] text-violet-600 dark:text-violet-300">
							{hint}
						</div>
					)}
					<input ref={ggbFileRef} type="file" accept=".ggb" className="hidden" onChange={onGgbFile} />
					{/* min-w-0+overflow-hidden:GeoGebra 内部固定像素布局不得反向撑大容器,
					    否则 ResizeObserver→setSize→内部重排→容器再变 形成收缩死循环 */}
					<div id="ggb-container" className="min-h-0 min-w-0 flex-1 overflow-hidden" />
				</section>

				{/* 分隔条 */}
				<div
					role="separator"
					aria-label="拖动调整画板与聊天区宽度;双击恢复默认"
					tabIndex={0}
					title="拖动调整宽度 · 双击恢复默认"
					onPointerDown={startResize}
					onDoubleClick={() => {
						setSplitPct(DEFAULT_SPLIT);
						persistSplit(DEFAULT_SPLIT);
						ggbRef.current?.resize();
					}}
					onKeyDown={onSplitKeyDown}
					className={`flex w-2 shrink-0 cursor-col-resize items-center justify-center border-x border-border/60 bg-muted/40 ${
						resizing ? "bg-violet-500/20" : ""
					}`}
				>
					<GripVertical className="h-4 w-4 text-muted-foreground" />
				</div>

				{/* 聊天区 */}
				<section className="flex min-w-0 flex-1 flex-col">
					<div className="flex items-center justify-between border-b border-border/60 px-4 py-2">
						<div className="text-sm font-semibold">AI 数学助手</div>
						<div className="flex items-center gap-2 text-xs text-muted-foreground">
							<span className="rounded-full bg-amber-500/10 px-2.5 py-1 font-medium text-amber-600 dark:text-amber-400">
								💰 {balance} 积分 · 每次作图消耗 10
							</span>
							{serverInfo && !serverInfo.serverKey && (
								<span className="rounded-full bg-destructive/10 px-2.5 py-1 text-destructive">
									服务端未配置模型 Key
								</span>
							)}
						</div>
					</div>

					<div ref={scrollRef} className="flex-1 overflow-y-auto">
						<div className="mx-auto flex w-full max-w-2xl flex-col gap-4 px-4 py-6">
							{messages.length === 0 && (
								<div className="pt-8 text-center text-sm text-muted-foreground">
									输入一道数学/几何题,或上传题目图片,例如「画一个抛物线 y=x²,并标出顶点」
								</div>
							)}
							{messages.map((m) => (
								<div key={m.id} className={`flex flex-col ${m.role === "user" ? "items-end" : "items-start"}`}>
									<div className="text-[11px] font-medium text-muted-foreground">
										{m.role === "user" ? userName : "AI 助手"}
									</div>
									{m.role === "assistant" && m.activity.length > 0 && (
										<div className="mt-1 flex flex-wrap gap-1">
											{m.activity.map((a, i) => (
												<span
													key={i}
													className="rounded-full bg-violet-500/10 px-2 py-0.5 text-[10px] text-violet-600 dark:text-violet-300"
												>
													{a}
												</span>
											))}
										</div>
									)}
									{m.images && m.images.length > 0 && (
										<div className="mt-1 flex gap-2">
											{m.images.map((src, i) => (
												/* eslint-disable-next-line @next/next/no-img-element */
												<img key={i} src={src} alt="上传的图片" className="h-20 rounded-lg border border-border/60" />
											))}
										</div>
									)}
									{m.content && (
										<div
											className={`mt-1 max-w-full overflow-x-auto rounded-2xl px-4 py-3 text-sm leading-relaxed ${
												m.role === "user"
													? "bg-gradient-to-br from-indigo-500 to-violet-600 text-white"
													: "border border-border/60 bg-card"
											}`}
										>
											<div
												className="[&_.katex-display]:my-3 [&_.katex]:text-[0.95em] [&_p]:my-2 [&_pre]:overflow-x-auto [&_pre]:bg-muted/60 [&_pre]:p-2"
												dangerouslySetInnerHTML={{
													__html: marked.parse(renderMath(preprocessMarkdown(m.content))) as string,
												}}
											/>
										</div>
									)}
									{m.pending && (
										<div className="mt-1 rounded-xl border border-border/60 bg-card px-4 py-3 text-xs text-muted-foreground" role="status">
											<span className="mr-2 inline-flex gap-1 align-middle">
												<span className="h-1.5 w-1.5 animate-bounce rounded-full bg-violet-400 [animation-delay:0ms]" />
												<span className="h-1.5 w-1.5 animate-bounce rounded-full bg-violet-400 [animation-delay:150ms]" />
												<span className="h-1.5 w-1.5 animate-bounce rounded-full bg-violet-400 [animation-delay:300ms]" />
											</span>
											{WAIT_TEXT[waitPhase]} · 已等待 {waited} 秒
											<div className="mt-1">读图与分步作图通常需要 10–60 秒,请稍候,无需重复发送</div>
										</div>
									)}
									{m.role === "assistant" && !!m.content && !m.pending && (
										<button
											type="button"
											className="mt-1 text-[11px] text-muted-foreground hover:text-violet-500"
											onClick={async () => {
												const ok = await copyText(m.content);
												showHint(ok ? "已复制 Markdown 原文" : "复制失败");
											}}
										>
											复制原文
										</button>
									)}
								</div>
							))}
						</div>
					</div>

					{/* 输入区 */}
					<div
						className={`shrink-0 border-t border-border/60 bg-background/80 px-4 py-3 backdrop-blur ${
							dragOver ? "bg-violet-500/10" : ""
						}`}
						onDragOver={(e) => {
							e.preventDefault();
							setDragOver(true);
						}}
						onDragLeave={() => setDragOver(false)}
						onDrop={(e) => {
							e.preventDefault();
							setDragOver(false);
							void addFiles(Array.from(e.dataTransfer?.files ?? []));
						}}
					>
						{running && (
							<div className="mx-auto mb-2 max-w-3xl text-xs text-muted-foreground">
								{WAIT_TEXT[waitPhase]} · 已等待 {waited} 秒
							</div>
						)}
						{pendingImages.length > 0 && (
							<div className="mx-auto mb-2 flex max-w-3xl items-center gap-2">
								{pendingImages.map((img) => (
									<div key={img.id} className="relative">
										{/* eslint-disable-next-line @next/next/no-img-element */}
										<img src={img.dataUrl} alt={img.name} className="h-14 rounded-lg border border-border/60" />
										<button
											type="button"
											onClick={() => setPendingImages((prev) => prev.filter((i) => i.id !== img.id))}
											className="absolute -right-1.5 -top-1.5 flex h-5 w-5 items-center justify-center rounded-full border border-border bg-background text-xs"
											aria-label="移除图片"
										>
											×
										</button>
									</div>
								))}
								<span className="text-xs text-muted-foreground">
									{pendingImages.length} 张 · 已压缩
								</span>
							</div>
						)}
						<div className="mx-auto flex w-full max-w-3xl items-end gap-2">
							<button
								type="button"
								disabled={running}
								onClick={() => imageInputRef.current?.click()}
								title="上传图片(也支持粘贴或拖入)"
								className="h-11 shrink-0 rounded-xl border border-border/60 px-3 text-sm text-muted-foreground transition-colors hover:border-violet-500/40 hover:text-foreground disabled:opacity-50"
							>
								＋ 图片
							</button>
							<textarea
								placeholder={
									running
										? "助手正在处理,请稍候…"
										: "描述要画的图,或直接粘贴 / 拖入题目图片…(Enter 发送,Shift+Enter 换行)"
								}
								value={input}
								onChange={(e) => setInput(e.target.value)}
								onKeyDown={(e) => {
									if (e.key === "Enter" && !e.shiftKey) {
										e.preventDefault();
										sendMessage();
									}
								}}
								onPaste={onComposerPaste}
								disabled={running}
								rows={2}
								className="min-h-11 flex-1 resize-none rounded-xl border border-input bg-card px-4 py-2.5 text-sm shadow-sm outline-none transition-colors placeholder:text-muted-foreground focus-visible:border-violet-500/60 focus-visible:ring-2 focus-visible:ring-violet-500/20"
							/>
							<Button
								type="button"
								onClick={() => sendMessage()}
								disabled={running || (!input.trim() && pendingImages.length === 0)}
								className="h-11 shrink-0 bg-gradient-to-r from-indigo-500 via-violet-500 to-fuchsia-500 text-white shadow-md shadow-violet-500/25 hover:opacity-90"
							>
								{running ? "生成中…" : "发送"}
							</Button>
						</div>
						<input
							ref={imageInputRef}
							type="file"
							accept="image/*"
							multiple
							className="hidden"
							onChange={(e) => {
								void addFiles(Array.from(e.target.files ?? []));
								e.target.value = "";
							}}
						/>
					</div>
				</section>
			</main>
			{resizing && <div className="fixed inset-0 z-50 cursor-col-resize" />}
		</>
	);
}
