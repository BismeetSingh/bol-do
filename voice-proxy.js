"use strict";
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
let WebSocket, WebSocketServer; try { ({ WebSocket, WebSocketServer } = require("ws")); } catch {}
const sdkRoot = path.join(__dirname, "node_modules", "@sarvam", "voice-agents-sdk", "dist");
module.exports = function createVoiceProxy({ origin, key }) {
    const pending = new Map();
    const wss = WebSocketServer ? new WebSocketServer({ noServer: true, maxPayload: 1024 * 1024 }) : null;
    const config = () => ({ org: key("VOICE_ORG_ID"), workspace: key("VOICE_WORKSPACE_ID"), app: key("VOICE_APP_ID"), apiKey: key("VOICE_AGENT_API_KEY") });
    const send = (res, status, data) => { res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" }); res.end(JSON.stringify(data)); };
    const sameSite = req => (!req.headers.origin || req.headers.origin === origin) && req.headers["sec-fetch-site"] === "same-origin";
    async function handle(req, res) {
        const u = new URL(req.url, origin);
        if (u.pathname.startsWith("/voice-sdk/")) { serveSdk(req, res, u); return true; }
        if (u.pathname === "/api/voice-config") { const c = config(); if (req.method !== "GET" || !sameSite(req)) send(res, 403, { error: "Not available." }); else if (!c.org || !c.workspace || !c.app || !c.apiKey) send(res, 503, { error: "Live voice is not configured." }); else send(res, 200, { org: c.org, workspace: c.workspace, app: c.app, version: 1 }); return true; }
        if (!u.pathname.startsWith("/voice-runtime/")) return false;
        if (req.method !== "GET" || !sameSite(req)) { send(res, 403, { error: "Not available." }); return true; }
        await signSession(res, u);
        return true;

    }
    function serveSdk(req, res, u) {
        const rel = u.pathname.slice("/voice-sdk/".length);
        if (req.method !== "GET" || !/^[A-Za-z0-9_/-]+(?:\.js)?$/.test(rel) || rel.includes("..")) { send(res, 404, { error: "Not found." }); return; }
        try { let file = path.join(sdkRoot, rel); if (fs.existsSync(file) && fs.statSync(file).isDirectory()) { if (!u.pathname.endsWith("/")) { res.writeHead(302, { Location: u.pathname + "/", "Cache-Control": "no-store" }); res.end(); return; } file = path.join(file, "index.js"); } else if (!file.endsWith(".js")) file += ".js"; const body = fs.readFileSync(file); res.writeHead(200, { "Content-Type": "text/javascript; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" }); res.end(body); } catch { send(res, 404, { error: "Not found." }); }

    }
    async function signSession(res, u) {
        const c = config();
        if (!c.org || !c.workspace || !c.app || !c.apiKey) { send(res, 503, { error: "Live voice is not configured." }); return; }
        const expected = `/voice-runtime/orgs/${encodeURIComponent(c.org)}/workspaces/${encodeURIComponent(c.workspace)}/apps/${encodeURIComponent(c.app)}/url`;
        if (u.pathname !== expected || !["2", "3"].includes(u.searchParams.get("version")) || !["call", "voice"].includes(u.searchParams.get("interaction_type"))) { send(res, 403, { error: "Not available." }); return; }
        try {
        const target = new URL(expected.slice("/voice-runtime/".length), "https://apps.sarvam.ai/api/app-runtime/");
        target.searchParams.set("interaction_type", u.searchParams.get("interaction_type"));
        target.searchParams.set("version", u.searchParams.get("version"));
        const response = await fetch(target, { headers: { "X-API-Key": c.apiKey }, redirect: "error", signal: AbortSignal.timeout(10000) });
        if (!response.ok) throw new Error("Voice service unavailable");
        const data = await response.json();
        const destination = new URL(data.url);
        if (destination.protocol !== "wss:" || !(destination.hostname === "sarvam.ai" || destination.hostname.endsWith(".sarvam.ai")) || !data.reference_id) throw new Error("Unexpected voice endpoint");
        for (const [id, item] of pending) if (item.expires < Date.now()) pending.delete(id);
        if (pending.size >= 8) throw new Error("Too many sessions");
        const id = crypto.randomBytes(24).toString("hex");
        pending.set(id, { url: destination.toString(), expires: Date.now() + 30000 });
        send(res, 200, { url: `${origin.replace(/^http/, "ws")}/voice-socket/${id}`, reference_id: data.reference_id });

    } catch { send(res, 502, { error: "Could not start live voice." }); }

}
function attach(server, simliUpgrade) {
    if (!wss) return;
    server.on("upgrade", (req, socket, head) => {
      if (req.url && req.url.split("?")[0] === "/compose/webrtc/p2p" && simliUpgrade) { simliUpgrade(req, socket, head); return; }
        let u;
        try { u = new URL(req.url, origin); } catch { socket.destroy(); return; }
        const match = /^\/voice-socket\/([a-f0-9]{48})$/.exec(u.pathname);
        const item = match && pending.get(match[1]);
        if (req.headers.host !== new URL(origin).host || req.headers.origin !== origin || !item || item.expires < Date.now()) { socket.destroy(); return; }
        pending.delete(match[1]);
        const destination = new URL(item.url);
        for (const name of ["user_identifier", "user_identifier_type", "interaction_type"]) { const value = u.searchParams.get(name); if (value && value.length <= 128) destination.searchParams.set(name, value); }
        wss.handleUpgrade(req, socket, head, client => bridge(client, destination));

    });

}
function bridge(client, destination) {
    let remote;
    try { remote = new WebSocket(destination, { handshakeTimeout: 10000, maxPayload: 1024 * 1024 }); } catch { client.terminate(); return; }
    let queue = [], queued = 0, timer;
    const stop = () => { clearTimeout(timer); if (client.readyState !== WebSocket.CLOSED) client.terminate(); if (remote.readyState !== WebSocket.CLOSED) remote.terminate(); };
    timer = setTimeout(stop, 5 * 60 * 1000); timer.unref();
    client.on("message", (data, binary) => { if (remote.readyState === WebSocket.OPEN) { try { remote.send(data, { binary }); } catch { stop(); } return; } if (remote.readyState !== WebSocket.CONNECTING || queued + data.length > 1024 * 1024) { stop(); return; } queued += data.length; queue.push([data, binary]); });
    remote.on("open", () => { try { for (const [data, binary] of queue) remote.send(data, { binary }); queue = []; queued = 0; } catch { stop(); } });
    remote.on("message", (data, binary) => { if (client.readyState === WebSocket.OPEN) { try { client.send(data, { binary }); } catch { stop(); } } });
    client.on("close", stop); client.on("error", stop); remote.on("close", stop); remote.on("error", stop);

}
return { handle, attach };
};