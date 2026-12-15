// tokens/tokens.json (DTCG) → public/tokens.css (CSS 변수) + public/tokens.js (화면 표시용)
import { readFile, writeFile } from "node:fs/promises";

const src = JSON.parse(await readFile(new URL("../tokens/tokens.json", import.meta.url), "utf8"));
const flat = [];

(function walk(node, path, type) {
  const t = node.$type || type;
  if ("$value" in node) { flat.push({ path, type: t, value: node.$value, description: node.$description || "" }); return; }
  for (const [k, v] of Object.entries(node)) if (!k.startsWith("$") && v && typeof v === "object") walk(v, [...path, k], t);
})(src, [], undefined);

const kebab = (s) => s.replace(/([a-z])([A-Z])/g, "$1-$2").toLowerCase();
const cssName = (p) => "--" + p.map(kebab).join("-");
const cssValue = (t) => Array.isArray(t.value) ? t.value.map((f) => (/\s/.test(f) ? `"${f}"` : f)).join(", ") : String(t.value);

const lines = flat.map((t) => `  ${cssName(t.path)}: ${cssValue(t)};${t.description ? ` /* ${t.description} */` : ""}`);
const css = `/* 자동 생성 파일 — tokens/tokens.json을 고친 뒤 npm run tokens 로 다시 만드세요 */
:root {
  color-scheme: dark;
${lines.join("\n")}
}
`;
const js = `/* 자동 생성 파일 — tokens/tokens.json 기준 */
window.PD_TOKENS = ${JSON.stringify(flat.map((t) => ({ name: cssName(t.path), group: t.path[0], type: t.type, value: cssValue(t), description: t.description })), null, 1)};
`;
await writeFile(new URL("../public/tokens.css", import.meta.url), css);
await writeFile(new URL("../public/tokens.js", import.meta.url), js);
console.log(`토큰 ${flat.length}개 → public/tokens.css, public/tokens.js`);
