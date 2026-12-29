// Single-instance hosting. Render terminates TLS and routes HTTP and WS to the same port.
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { createReadStream, readdirSync, readFileSync } from "node:fs";
import { createServer, type IncomingMessage } from "node:http";
import { extname } from "node:path";
import { WebSocketServer } from "ws";

const digest = (value: string) => createHash("sha256").update(value).digest();
const mime: Record<string, string> = {
  ".js": "text/javascript", ".css": "text/css", ".webp": "image/webp", ".json": "application/json",
};

function sameOrigin(req: IncomingMessage) {
  const host = req.headers.host;
  return !!host && (req.headers.origin === "https://" + host ||
    (/^localhost:\d+$/.test(host) && req.headers.origin === "http://" + host));
}

export function inviteServer(port: number) {
  const password = process.env.GAME_PASSWORD;
  if (!password || password.trim().length < 16) throw Error("Set GAME_PASSWORD to at least 16 characters.");
  const expected = digest(password);
  // One shared invitation. Restarting the service invalidates all browser sessions.
  const session = "__Host-agiwar=" + randomBytes(32).toString("hex");
  const invited = (req: IncomingMessage) => req.headers.cookie?.split(/;\s*/).includes(session);
  const login = readFileSync(new URL("./invite.html", import.meta.url), "utf8");
  const dist = new URL("../../apps/web/dist/", import.meta.url);
  const index = readFileSync(new URL("index.html", dist));
  const files = new Map<string, URL>();
  for (const dir of ["assets", "units"]) {
    for (const file of readdirSync(new URL(dir, dist), { withFileTypes: true })) {
      if (file.isFile() && mime[extname(file.name)]) {
        files.set("/" + dir + "/" + file.name, new URL(dir + "/" + file.name, dist));
      }
    }
  }

  let failures = 0;
  setInterval(() => { failures = 0; }, 60_000).unref();
  const http = createServer(async (req, res) => {
    const path = req.url?.split("?")[0] ?? "";
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("Cache-Control", "private, no-store");
    res.setHeader("Referrer-Policy", "same-origin");
    const page = (status: number, content: string | Buffer) =>
      res.writeHead(status, { "Content-Type": "text/html; charset=utf-8" }).end(content);

    if (req.method === "POST" && path === "/") {
      if (!sameOrigin(req)) return res.writeHead(403).end();
      if (failures >= 30) return page(429, login.replace("<!--error-->", "Too many attempts. Try again in a minute."));
      let body = "";
      try {
        req.setEncoding("utf8");
        for await (const chunk of req) {
          body += chunk;
          if (body.length > 4096) return res.writeHead(413).end();
        }
      } catch { return res.destroy(); }
      const fields = new URLSearchParams(body);
      if (!timingSafeEqual(expected, digest(fields.get("password") ?? ""))) {
        failures++;
        return page(401, login.replace("<!--error-->", "Incorrect password. Try again."));
      }
      res.setHeader("Set-Cookie", session + "; Path=/; HttpOnly; Secure; SameSite=Lax");
      return res.writeHead(303, { Location: fields.get("mode") === "solo" ? "/?solo" : "/" }).end();
    }
    if (req.method !== "GET" && req.method !== "HEAD") return res.writeHead(405).end();
    if (path === "/healthz") return res.writeHead(200).end("ok");
    if (path === "/") return page(200, invited(req) ? index : login);
    if (!invited(req)) return res.writeHead(401).end();
    if (path === "/session") return res.writeHead(204).end();
    const file = files.get(path);
    if (!file) return res.writeHead(404).end();
    res.setHeader("Content-Type", mime[extname(path)]);
    res.setHeader("Cache-Control", "private, max-age=3600");
    createReadStream(file).on("error", () => res.destroy()).pipe(res);
  });

  const wss = new WebSocketServer({ noServer: true, maxPayload: 8192 });
  http.on("upgrade", (req, socket, head) => {
    const path = req.url?.split("?")[0];
    if ((path !== "/ws" && path !== "/ws/") || !sameOrigin(req) || !invited(req)) {
      socket.end("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n");
      return;
    }
    wss.handleUpgrade(req, socket, head, ws => wss.emit("connection", ws, req));
  });
  http.listen(port, "0.0.0.0");
  return wss;
}
