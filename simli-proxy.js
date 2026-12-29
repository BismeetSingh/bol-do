"use strict";
const { WebSocket, WebSocketServer } = require("ws");
const { generateSimliSessionToken, generateIceServers } = require("simli-client");
const faces = Object.freeze({
  anna: "14c60d62-6ebf-424d-b626-1f4f91c33b04",
  mei: "084479bf-de7c-4df0-8d9c-5484193ecd27",
  mateo: "99767950-9d68-4783-a305-9118006d3363"
});
module.exports = function createSimliProxy({ origin, key }) {
  const pending = new Map();
  const wss = new WebSocketServer({ noServer: true, maxPayload: 1024 * 1024 });
  let lastIssued = 0;
  function reply(res, code, body) {
    res.writeHead(code, { "Content-Type": "application/json", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
    res.end(JSON.stringify(body));
  }
  async function handle(req, res) {
    const u = new URL(req.url, origin);
    if (u.pathname !== "/api/simli-session") return false;
    if (req.method !== "POST" || req.headers.origin !== origin || req.headers["x-simli-avatar"] !== "1") {
      reply(res, 403, { error: "Not available" }); return true;
    }
    const names = [...u.searchParams.keys()];
    const face = u.searchParams.get("face");
    if (names.length !== 1 || names[0] !== "face" || !Object.hasOwn(faces, face)) {
      reply(res, 400, { error: "Choose a preset" }); return true;
    }
    const apiKey = key("SIMLI_API_KEY");
    if (!apiKey) { reply(res, 503, { error: "Simli is not configured" }); return true; }
    if (Date.now() - lastIssued < 10000) { reply(res, 429, { error: "Wait before retrying" }); return true; }
    lastIssued = Date.now();
    try {
      const { session_token } = await generateSimliSessionToken({ apiKey, config: { faceId: faces[face], maxSessionLength: 120, maxIdleTime: 30 } });
      if (typeof session_token !== "string" || !session_token) throw new Error("Missing token");
      const iceServers = await generateIceServers(apiKey);
      pending.clear();
      pending.set(session_token, Date.now() + 60000);
      reply(res, 200, { session_token, iceServers });
    } catch { reply(res, 502, { error: "Could not prepare avatar session" }); }
    return true;
  }
  function upgrade(req, socket, head) {
    let u;
    try { u = new URL(req.url, origin); } catch { socket.destroy(); return; }
    const token = u.searchParams.get("session_token");
    const names = [...u.searchParams.keys()];
    if (req.headers.host !== new URL(origin).host || req.headers.origin !== origin ||
        u.pathname !== "/compose/webrtc/p2p" || !token || !pending.has(token) ||
        pending.get(token) < Date.now() || names.some(n => !["session_token", "enableSFU"].includes(n)) ||
        u.searchParams.getAll("session_token").length !== 1 ||
        u.searchParams.getAll("enableSFU").length > 1 ||
        (u.searchParams.has("enableSFU") && !["true", "false"].includes(u.searchParams.get("enableSFU")))) {
      socket.destroy(); return;
    }
    pending.delete(token);
    const target = new URL("wss://api.simli.ai/compose/webrtc/p2p");
    target.searchParams.set("session_token", token);
    target.searchParams.set("enableSFU", "false");
    let upstream;
    try { upstream = new WebSocket(target, { maxPayload: 1024 * 1024 }); }
    catch { socket.destroy(); return; }
    const timer = setTimeout(() => { upstream.terminate(); socket.destroy(); }, 10000);
    upstream.once("error", () => { clearTimeout(timer); socket.destroy(); });
    upstream.once("open", () => {
      clearTimeout(timer);
      if (socket.destroyed) { upstream.close(); return; }
      wss.handleUpgrade(req, socket, head, client => {
        client.on("message", (data, binary) => { if (upstream.readyState === WebSocket.OPEN) upstream.send(data, { binary }); });
        upstream.on("message", (data, binary) => { if (client.readyState === WebSocket.OPEN) client.send(data, { binary }); });
        client.on("error", () => upstream.close());
        upstream.on("error", () => client.close());
        client.on("close", () => upstream.close());
        upstream.on("close", () => client.close());
      });
    });
    socket.on("error", () => upstream.terminate());
  }
  return { handle, upgrade };
};
