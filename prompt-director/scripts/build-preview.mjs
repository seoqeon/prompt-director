// public/ 의 파일을 한 장짜리 HTML로 합칩니다 (서버 없이 열어보는 미리보기용 · 항상 복사 모드)
import { readFile, writeFile, mkdir } from "node:fs/promises";
const dir = new URL("../public/", import.meta.url);
const read = (f) => readFile(new URL(f, dir), "utf8");
let html = await read("index.html");
html = html.replace('<link rel="stylesheet" href="tokens.css">', `<style>\n${await read("tokens.css")}\n</style>`);
html = html.replace('<link rel="stylesheet" href="style.css">', `<style>\n${await read("style.css")}\n</style>`);
for (const f of ["tokens.js", "prompts.js", "example.js", "app.js"]) {
  const js = (await read(f)).replace(/<\/script/gi, "<\\/script");
  html = html.replace(`<script src="${f}"></script>`, () => `<script>\n${js}\n</script>`);
}
await mkdir(new URL("../dist/", import.meta.url), { recursive: true });
await writeFile(new URL("../dist/preview.html", import.meta.url), html);
console.log("dist/preview.html 생성");
