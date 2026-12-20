// normalizeGeoGebraCommands 白名单门禁回归测试(node scripts/test-normalize.mjs)。
// 本文件内联与 src/lib/normalize.ts 完全一致的实现;改动 normalize.ts 时请同步更新。
// 预期输出: 泄漏=[] 误杀=[]
const ALIAS = { 设置颜色: "SetColor", 设置线型: "SetLineStyle", 线段: "Segment", 圆: "Circle", 点: "Point", 交点: "Intersect", 中点: "Midpoint", 角平分线: "AngleBisector", 平行线: "ParallelLine" };
const ALIAS_ENTRIES = Object.entries(ALIAS).sort((a, b) => b[0].length - a[0].length);
function applyAlias(c) { for (const [zh, en] of ALIAS_ENTRIES) { if (c.startsWith(zh)) return en + c.slice(zh.length); } return c; }
const FULLWIDTH = { "（": "(", "）": ")", "，": ",", "；": ";", "：": ":", "＝": "=", "＋": "+", "－": "-", "＊": "*", "／": "/" };
function toHalfwidth(c) { return c.replace(/[（），；：＝＋－＊／]/g, (ch) => FULLWIDTH[ch] ?? ch); }
function convertLatex(c) {
  c = c.replace(/\\operatorname\s*\{([^{}]*)\}/g, "$1");
  c = c.replace(/\\text\s*\{([^{}]*)\}/g, "$1");
  c = c.replace(/\^\s*\\circ|\^\s*\{\\circ\}|\\degree/g, "°");
  c = c.replace(/\\(alpha|beta|gamma|delta|epsilon|theta|lambda|mu|omega|varphi|phi|psi|rho|sigma|pi)\b/g, (_, n) => ({ alpha: "α", pi: "pi" }[n] ?? n));
  c = c.replace(/\^\s*\{([^{}]*)\}/g, "^($1)");
  c = c.replace(/^\$+|\$+$/g, "");
  return c;
}
const KNOWN = new Set(["Point","Midpoint","Segment","Line","Ray","Vector","PerpendicularLine","PerpendicularBisector","ParallelLine","AngleBisector","Tangent","Intersect","Distance","Slope","Area","Circle","Arc","Semicircle","CircularArc","CircularSector","Ellipse","Hyperbola","Parabola","Angle","TriangleCenter","Incircle","Polygon","Polyline","Triangle","Rotate","Reflect","Translate","Dilate","Function","If","Derivative","Integral","Sum","Root","Roots","Extremum","Solve","Text","SetColor","SetBackgroundColor","SetLineStyle","SetLineThickness","SetPointStyle","SetFilling","SetLabelMode","ShowLabel","SetCaption","SetVisibleInView","SetFixed","ShowAxes","ShowGrid","SetPerspective","Rename","Delete","SetValue","StartAnimation"]);
function isPlausibleCommand(piece) {
  if (/^[A-Za-z\u0370-\u03FF][A-Za-z0-9\u0370-\u03FF_']*(\([^)]*\))?\s*=(?!=)/.test(piece)) return true;
  const m = /^([A-Za-z][A-Za-z0-9]*)\s*\(/.exec(piece);
  if (m) return KNOWN.has(m[1]);
  return false;
}
function normalizeGeoGebraCommandsDetailed(commands) {
  const out = [];
  const skipped = [];
  for (const raw of commands) {
    let c = (raw ?? "").trim();
    if (!c) continue;
    c = toHalfwidth(c);
    c = convertLatex(c);
    for (let piece of c.split(/[\n;]/)) {
      piece = piece.trim();
      if (!piece) continue;
      piece = piece.replace(/\\[()[\]]/g, "");
      piece = piece.replace(/\$/g, "");
      piece = piece.replace(/^[*_`\s]+/, "").replace(/[*_`]+$/, "").trim();
      piece = piece.replace(/[。.:：;；,，]\s*$/, "").trim();
      if (!piece) continue;
      piece = applyAlias(piece);
      piece = piece.replace(/^SetOpacity\b/, "SetFilling");
      if (!isPlausibleCommand(piece)) { skipped.push(piece); continue; }
      out.push(piece);
    }
  }
  return { commands: out, skipped };
}

// ── 应当被拦截的垃圾(模型杂音) ──
const garbage = [
  "$\\text{String}$", "$$String$$", "$String$", "String", "String(x)",
  "证明：a^2+b^2=c^2", "**$a^2+b^2=c^2$**", "$a^2+b^2=c^2$", "\\( a^2+b^2 \\)",
  "已画出直角三角形。", "SetValue", "unknownCommand(x)",
];
// ── 必须保留的合法命令 ──
const valid = [
  "A=(0,0)", "f(x)=x^2", "ph = pi/4", "R1 = Rotate(B, ang, A)",
  "Segment(A,B)", "Circle(O, 3)", "Polygon(A,B,C,D,E,F)", "SetCaption(t1, \"直角边 a\")",
  "SetLineStyle(s1, 1)", "SetColor(c, \"#FF0000\")", "线段(A,B)", "Intersect(f, g, 1)",
  "ang = Angle(B, A, C)", "E=(2,2)", "SetValue(a, 5)", "ShowLabel(f, false)",
  "Text(\"勾股定理\", (3, 5))", "Midpoint(A,B)", "SetFilling(poly, 0.3)",
];
const { commands: got, skipped } = normalizeGeoGebraCommandsDetailed([...garbage, ...valid]);
const gotSet = new Set(got);
const leaked = got.filter((g) => garbage.some((x) => { const cleaned = normalizeGeoGebraCommandsDetailed([x]).commands[0]; return g === cleaned; }));
console.log("输出命令数:", got.length);
console.log("泄漏(垃圾仍被执行):", JSON.stringify(leaked));
const missingValid = valid.map((v) => normalizeGeoGebraCommandsDetailed([v]).commands[0]).filter((x) => !gotSet.has(x));
console.log("误杀(合法被丢):", JSON.stringify(missingValid));
console.log(got.join("\n"));
