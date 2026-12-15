// 로컬 실행용 서버 (외부 패키지 없음)
// 사용법:  node server.mjs            → 키 없이 실행 (복사 모드)
//          GEMINI_API_KEY=... node server.mjs  → Gemini 연결
import http from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { handle } from "./netlify/functions/director.mjs";

const root = join(fileURLToPath(new URL(".", import.meta.url)), "public");
const port = Number(process.env.PORT) || 8888;
const types = { ".html": "text/html; charset=utf-8", ".css": "text/css", ".js": "text/javascript", ".svg": "image/svg+xml", ".json": "application/json" };

http.createServer(async (req, res) => {
  try {
    if (req.url.startsWith("/api/")) {
      const chunks = [];
      for await (const c of req) chunks.push(c);
      const request = new Request(`http://localhost:${port}${req.url}`, {
        method: req.method,
        headers: req.headers,
        body: req.method === "POST" ? Buffer.concat(chunks) : undefined
      });
      const r = await handle(request);
      res.writeHead(r.status, Object.fromEntries(r.headers));
      return res.end(await r.text());
    }
    let p = decodeURIComponent(new URL(req.url, "http://x").pathname);
    if (p === "/") p = "/index.html";
    const file = normalize(join(root, p));
    if (!file.startsWith(root)) { res.writeHead(403); return res.end(); }
    const data = await readFile(file);
    res.writeHead(200, { "content-type": types[extname(file)] || "application/octet-stream" });
    res.end(data);
  } catch {
    res.writeHead(404); res.end("Not found");
  }
}).listen(port, () => {
  console.log(`PROMPT DIRECTOR → http://localhost:${port}`);
  console.log(process.env.GEMINI_API_KEY ? "Gemini 연결: 켜짐" : "Gemini 연결: 꺼짐 (복사 모드)");
});
