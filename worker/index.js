// The invite only grants game access. A fresh per-tab seat key identifies each player.
const text = new TextEncoder();
const now = "CAST((julianday('now')-2440587.5)*86400000 AS INTEGER)";
const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
const cookie = "__Host-agiwar";
const headers = {
  "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "same-origin", "X-Robots-Tag": "noindex, nofollow",
  "Content-Security-Policy": "default-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-eval'; img-src 'self' blob: data:; worker-src 'self' blob:; font-src 'self' data:; form-action 'self'; base-uri 'none'; object-src 'none'"
};
const reply = (data, status = 200) => Response.json(data, { status, headers });
const page = (html, status = 200) => new Response(html, { status, headers: { ...headers, "Content-Type":"text/html;charset=utf-8" } });
const signed = (key, value) => crypto.subtle.sign("HMAC", key, text.encode(value));
const verify = (key, signature, value) => crypto.subtle.verify("HMAC", key, signature, text.encode(value));
async function authenticated(req, key) {
  const token = (req.headers.get("cookie") || "").split(/;\s*/).find(s => s.startsWith(cookie+"="))?.slice(cookie.length+1);
  if (!token || !/^\d{13}\.[a-zA-Z0-9+/]{43}=$/.test(token)) return false;
  const [expiry, mac] = token.split(".");
  return Number(expiry) > Date.now() && verify(key, Uint8Array.from(atob(mac), c=>c.charCodeAt(0)), "invite."+expiry);
}
const commands = new Set(["surrender","fireSupport","front","commander","chooseArmyDoctrine","command","setBudget","setTurretBudget","setMix","build","invest",
  "queueInvest","cancelInvest","captureOutpost","buyBooster","editAdvisor","editPrompt","editFieldGeneral",
  "fieldOrder","cancelFieldOrder","decide","setRally","forgeUltimate"]);
async function play(db, path, data) {
  const {seat, after=0, batch=[], nonce} = data;
  if (!uuid.test(seat) || !Number.isSafeInteger(after) || after < 0) return reply({error:"Invalid seat"},400);
  const sql = (q,...args) => db.prepare(q).bind(...args);
  const own = "(first=?1 OR second=?1)";
  if (path === "/leave") {
    await db.batch([
      sql("DELETE FROM matches WHERE first=?1 AND second IS NULL",seat),
      sql("UPDATE matches SET seen0=CASE WHEN first=?1 THEN 0 ELSE seen0 END, seen1=CASE WHEN second=?1 THEN 0 ELSE seen1 END WHERE "+own,seat)
    ]);
    return reply({ok:true});
  }
  if (path === "/join") {
    // D1 batches are atomic. Retries find the caller's original seat.
    const seed = crypto.getRandomValues(new Uint32Array(1))[0] || 1;
    const out = await db.batch([
      sql("DELETE FROM matches WHERE max(seen0, coalesce(seen1,0)) < "+now+"-600000"),
      sql(`UPDATE matches SET second=?1, started=${now}, seen1=${now} WHERE id=(
        SELECT id FROM matches WHERE second IS NULL AND seen0>${now}-6500
        AND NOT EXISTS (SELECT 1 FROM matches WHERE ${own}) ORDER BY id LIMIT 1)`,seat),
      sql(`INSERT INTO matches(first,seed,seen0) SELECT ?1,?2,${now} WHERE NOT EXISTS (SELECT 1 FROM matches WHERE ${own})`,seat,seed),
      sql(`UPDATE matches SET seen0=${now} WHERE first=?1 AND second IS NULL`,seat),
      sql(`SELECT seed, started, first!=?1 AS player FROM matches WHERE ${own}`,seat)
    ]);
    return reply(out.at(-1).results[0]);
  }
  if (path !== "/sync") return reply({},404);
  if (!Array.isArray(batch) || batch.length>20 || batch.some(c=> !commands.has(c?.type)) ||
    (batch.length && !uuid.test(nonce))) return reply({error:"Invalid orders"},400);
  const ops=[];
  if (data.heartbeat) ops.push(sql(`UPDATE matches SET
    seen0=CASE WHEN first=?1 THEN ${now} ELSE seen0 END,
    seen1=CASE WHEN second=?1 THEN ${now} ELSE seen1 END WHERE ${own}`,seat));
  if (batch.length) ops.push(sql(`INSERT OR IGNORE INTO orders(game,player,nonce,stamp,payload)
    SELECT id,first!=?1,?2,${now},?3 FROM matches WHERE ${own} AND started IS NOT NULL`,seat,nonce,JSON.stringify(batch)));
  // Read a watermark and all preceding commands in the same transaction.
  ops.push(sql(`SELECT ${now}-started AS elapsed, ${now}-CASE WHEN first=?1 THEN seen1 ELSE seen0 END AS away
    FROM matches WHERE ${own} AND started IS NOT NULL`, seat));
  ops.push(sql(`SELECT o.id,player,stamp-started AS elapsed,payload FROM orders o
    JOIN matches m ON m.id=o.game WHERE ${own} AND o.id>?2 ORDER BY o.id`,seat,after));
  const out=await db.batch(ops);
  const state=out.at(-2).results[0];
  if (!state) return reply({error:"Match closed"},410);
  return reply({...state, orders:out.at(-1).results});
}

export function app(assets, invitation) {
  return { async fetch(req, env) {
    const url = new URL(req.url), path = url.pathname;
    const post = req.method === "POST";
    if (!post && !["GET","HEAD"].includes(req.method)) return reply({},405);
    if (!post && path==="/favicon.ico") return new Response(null,{status:204,headers});
    // A form already open under no-referrer can send Origin: null. Require the
    // browser's same-origin signal in that case, only for this login form.
    const origin = req.headers.get("Origin");
    const privateForm = path === "/" && origin === "null" &&
      req.headers.get("Sec-Fetch-Site") === "same-origin" &&
      req.headers.get("Sec-Fetch-Mode") === "navigate";
    if (post && origin !== url.origin && !privateForm) return reply({},403);
    if (!env.GAME_PASSWORD || env.GAME_PASSWORD.length<16) return reply({error:"Invite unavailable"},503);
    const key = await crypto.subtle.importKey("raw",text.encode(env.GAME_PASSWORD),{name:"HMAC",hash:"SHA-256"},false,["sign","verify"]);
    const gate = (message = "",status = 200) => page(invitation.replace("<!--error-->",message),status);
    if (post && Number(req.headers.get("Content-Length"))>16384) return reply({},413);
    if (path === "/" && post) {
      const body = await req.text();
      if (body.length>1024) return gate("Please check the password.",400);
      const form = new URLSearchParams(body);
      const guess = (form.get("password")||"").trim();
      const expected = await signed(key,"password."+env.GAME_PASSWORD);
      if (!await verify(key,expected,"password."+guess)) return gate("Incorrect password. Try again.",401);
      const expiry=Date.now()+86400000;
      const signature=btoa(String.fromCharCode(...new Uint8Array(await signed(key,"invite."+expiry))));
      return new Response(null,{status:303,headers:{...headers,
        Location:form.get("mode")==="solo"?"/play?solo":"/play",
        "Set-Cookie":cookie+"="+expiry+"."+signature+"; Path=/; Max-Age=86400; HttpOnly; Secure; SameSite=Lax"}});
    }
    if (path==="/") return gate();
    if (!await authenticated(req,key)) {
      if(path==="/play"&&!post) return new Response(null,{status:303,headers:{...headers,Location:"/"}});
      return reply({error:"Enter the invite password."},401);
    }
    if (post) {
      const raw=await req.text();
      if(raw.length>16384) return reply({},413);
      let data;
      try { data=JSON.parse(raw); } catch { return reply({},400); }
      if (!data || typeof data!=="object") return reply({},400);
      return play(env.DB,path,data);
    }
    const file = Object.hasOwn(assets,path) ? assets[path] : null;
    if (!file) return reply({},404);
    const [type,body] = file;
    return new Response(req.method==="HEAD"?null:(type==="image/webp"?Uint8Array.from(atob(body), c=>c.charCodeAt(0)):body),
      { headers:{...headers, "Content-Type":type, ...(path.startsWith("/units/")?{"Cache-Control":"private, max-age=3600"}:{})} });
  }};
}
