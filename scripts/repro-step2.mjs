// 复现前端 runChat 第二步:真实 SYSTEM_PROMPT + tool 结果回灌,经线上 llm-proxy。
// 用法: node scripts/repro-step2.mjs <cookie文件路径>
import fs from "node:fs";
import { createOpenAI } from "@ai-sdk/openai";
import { streamText, tool, jsonSchema, stepCountIs } from "ai";

const cookieFile = process.argv[2];
const cookie = fs
  .readFileSync(cookieFile, "utf8")
  .split("\n")
  .filter((l) => l.includes("geogebra.348349.xyz") && !l.startsWith("# "))
  .map((l) => l.replace(/^#HttpOnly_/, ""))
  .map((l) => l.split("\t").slice(5).join("="))
  .map((kv) => kv.trim())
  .join("; ");
console.log("cookie names:", cookie.split("; ").map((p) => p.split("=")[0]).join(","), "len:", cookie.length);

const SYSTEM_PROMPT = `你是一名数学几何作图助手。用户会描述数学/几何问题，并可能附带图片。你需要：
1. 调用 executeGeoGebraCommands 工具，在 GeoGebra 画板上构造图形；
2. 然后用简短中文文字解释构造关系与关键步骤。

# 命令输出规则（硬性）
- 只用英文命令与英文字母对象名；数组每个元素只放一条命令，禁止用分号连接多条。
- 点坐标写 A=(0,0)；不要写 Point((0,0))。
- 命令内禁止 LaTeX：圆周率写 pi，平方根写 sqrt(2)，分数写 (a)/(b)。
- 尽量一次性给出完整命令序列完成作图，再做文字解释。

# 输出纪律（硬性）
- 所有解释文字必须使用简体中文，禁止夹杂英文句子。
- 不要向用户提问或请求确认；选择最常见、最标准的理解直接作图。
- 作图完成后务必用文字解释关键步骤和几何关系。`;

const proxyFetch = (input, init) => {
  const target = typeof input === "string" ? input : input.url;
  const headers = new Headers(init?.headers);
  headers.set("x-target-url", target);
  headers.set("x-custom-hostname", new URL(target).host);
  headers.set("cookie", cookie);
  return fetch("https://geogebra.348349.xyz/api/llm-proxy", { ...init, headers });
};

const openai = createOpenAI({ apiKey: "server-injected", baseURL: "https://api.deepseek.com/v1", fetch: proxyFetch });
const objects = [
  "A(点) = (0, 0)", "B(点) = (4, 0)", "C(点) = (0, 3)",
  "f(线段) = 4", "g(线段) = 5", "h(线段) = 3",
];

const result = streamText({
  model: openai.chat("deepseek-flash"),
  system: SYSTEM_PROMPT,
  // 与前端一致:只传 user 消息,由 SDK 自动跑 step1(tool_call)→execute→step2(文字)
  messages: [{ role: "user", content: "爱因斯坦方法证明勾股定理" }],
  stopWhen: stepCountIs(8),
  abortSignal: AbortSignal.timeout(120_000),
  tools: {
    executeGeoGebraCommands: tool({
      description: "在 GeoGebra 画板执行一批构造命令。",
      inputSchema: jsonSchema({
        type: "object",
        properties: { commands: { type: "array", items: { type: "string" } } },
        required: ["commands"],
      }),
      execute: async () => ({ ok: true, failed: [], objects }),
    }),
  },
});

const t0 = Date.now();
try {
  for await (const part of result.fullStream) {
    const ms = Date.now() - t0;
    if (part.type === "text-delta") console.log(ms, "TEXT", JSON.stringify(part.text?.slice(0, 40)));
    else if (part.type === "tool-call") console.log(ms, "TOOL-CALL", part.toolName);
    else if (part.type === "tool-result") console.log(ms, "TOOL-RESULT");
    else if (part.type === "error") console.log(ms, "ERROR", JSON.stringify({ message: part.error?.message, body: part.error?.responseBody, url: part.error?.url, status: part.error?.statusCode }).slice(0, 600));
    else if (part.type === "finish") console.log(ms, "FINISH", JSON.stringify(part.finishReason));
    else console.log(ms, part.type);
  }
} catch (e) {
  console.log(Date.now() - t0, "THROWN", String(e).slice(0, 300));
}
console.log("total ms:", Date.now() - t0);
