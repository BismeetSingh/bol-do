"use strict";
import { createAvatar } from "/avatar.js";
const id = name => document.getElementById(name);
const button = document.createElement("button");
button.type = "button"; button.className = "live"; button.textContent = "START LIVE VOICE (ENGLISH)";
button.style.width = "100%"; button.style.margin = "0 0 10px";
const note = document.createElement("p"); note.className = "disclosure";
note.textContent = "Live voice sends your scene and microphone audio to Sarvam until you stop. Your partner is fictional. English prototype.";
const actions = id("mic").parentElement; actions.before(button, note);
let agent = null, busy = false, saved = [];
const avatar = createAvatar();
const controls = ["mic", "send", "imagine", "words", "scenario", "language", "speaker", "liveVoice", "avatarEnabled", "avatarFace", "reset", "listen"].map(id).filter(Boolean);
function lock() { saved = controls.map(el => [el, el.disabled]); controls.forEach(el => { el.disabled = true; }); }
function unlock() { saved.forEach(([el, was]) => { el.disabled = was; }); saved = []; }
function status(message) { id("status").textContent = message; }
function resetButton() { button.disabled = false; button.textContent = "START LIVE VOICE (ENGLISH)"; busy = false; unlock(); }
function onTranscript(msg) {
    const content = String(msg.content || "").trim();
    if (!content) return;
    const user = String(msg.role).toLowerCase() === "user";
    const item = document.createElement("li"), label = document.createElement("strong"), body = document.createElement("p");
    label.textContent = user ? "You" : "Fictional partner"; body.textContent = content; item.append(label, body);
    const list = id("historyList"); list.append(item); id("history").hidden = false; list.scrollTop = list.scrollHeight;
    if (!user) { id("reply").textContent = content; id("replyCard").hidden = false; id("stageBubble").textContent = content.length > 95 ? content.slice(0, 92) + "..." : content; }
}
button.addEventListener("click", async () => {
    if (busy) return;
    if (agent) {
        busy = true; button.disabled = true; const old = agent; agent = null;
        try { await old.stop(); } catch (_) {}
        await avatar.stop(); resetButton(); status("Live voice stopped. Your partner was fictional."); return;
    }
    const scene = id("scenario").value.trim();
    if (!scene) { status("Describe the scene first."); return; }
    if (id("mic").disabled || id("send").disabled || id("scenario").disabled || id("mic").classList.contains("recording") || id("status").textContent.startsWith("Playing")) { status("Finish the current turn before starting live voice."); return; }
    avatar.unlock(); busy = true; button.disabled = true; lock(); status(id("avatarEnabled").checked ? "Connecting the animated partner first…" : "Preparing live voice…");
    try {
        const response = await fetch("/api/voice-config");
        if (!response.ok) throw new Error("Live voice is not configured yet. Use the turn-by-turn controls.");
        const config = await response.json();
        const sdk = await import("/voice-sdk/browser.js");
        id("historyList").replaceChildren(); id("history").hidden = true;
        await avatar.start();
    const audioInterface = new sdk.BrowserAudioInterface();
    const localOutput = audioInterface.output.bind(audioInterface), localInterrupt = audioInterface.interrupt.bind(audioInterface);
    audioInterface.output = async (data, rate) => { if (!avatar.send(data, rate ?? 16000)) return localOutput(data, rate); };
    audioInterface.interrupt = () => { avatar.interrupt(); return localInterrupt(); };
    let voiceWatch, lastVoiceEnd = 0; audioInterface.setOutputLevelCallback(({ rms }) => { if (rms < 0.005) return; lastVoiceEnd = audioInterface.nextPlayTime; id("voiceCompanion").classList.add("is-speaking"); if (voiceWatch) return; voiceWatch = setInterval(() => { if (!agent || !audioInterface.playbackContext || audioInterface.playbackContext.state === "closed" || audioInterface.playbackContext.currentTime >= lastVoiceEnd) { clearInterval(voiceWatch); voiceWatch = null; id("voiceCompanion").classList.remove("is-speaking"); } }, 100); });
              // Load the SDK's fixed capture processor from same origin without widening CSP.
        audioInterface.loadWorklet = async (ctx) => ctx.audioWorklet.addModule("/capture-worklet.js");
        const running = new sdk.ConversationAgent({
            apiKey: "", platform: "browser", baseUrl: location.origin + "/voice-runtime/",
            config: { org_id: config.org, workspace_id: config.workspace, app_id: config.app, version: id("liveVoice").value, user_identifier_type: "custom", user_identifier: crypto.randomUUID(), interaction_type: sdk.InteractionType.CALL, input_sample_rate: 16000, output_sample_rate: 16000, agent_variables: { scene, user_name: "friend" } },
            audioInterface,
            transcriptCallback: async msg => onTranscript(msg),
            textCallback: async msg => { if (msg.text) id("stageBubble").textContent = String(msg.text).slice(0, 92); },
            endCallback: async () => { if (agent === running) { agent = null; void avatar.stop(); resetButton(); status("Live voice ended."); } }
        });
        agent = running; await running.start(); await running.waitForConnect(10);
        if (agent !== running) return;
        busy = false; button.disabled = false; button.textContent = "STOP LIVE VOICE";
        status("Live voice is on. Speak naturally; stop when finished.");
    } catch (error) {
        const old = agent; agent = null;
        if (old) { try { await old.stop(); } catch (_) {} }
        await avatar.stop(); resetButton(); status(error.message || "Live voice unavailable. Use the turn-by-turn controls.");
    }
});
window.addEventListener("pagehide", () => { if (agent) agent.stop(); void avatar.stop(); });
