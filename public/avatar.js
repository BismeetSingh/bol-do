export function createAvatar() {
  const byId = id => document.getElementById(id);
  const enabled = byId("avatarEnabled"), face = byId("avatarFace"), scene = byId("scenario");
  const stage = byId("simliStage"), video = byId("simliVideo"), audio = byId("simliAudio");
  const state = byId("avatarState"), suggestion = byId("avatarSuggestion");
  const names = { anna: "Anna", mei: "Mei", mateo: "Mateo" };
  let client = null, active = false, generation = 0, timer = null, flushTimer = null;
  let buffered = new Uint8Array(0);
  function suggest() {
    const s = scene.value.toLowerCase();
    const male = /\b(boyfriend|husband|male|man)\b/.test(s);
    const female = /\b(girlfriend|wife|female|woman)\b/.test(s);
    if (male && !female) return "mateo";
    if (female && !male) return "anna";
    if (/\b(interview|interviewer)\b/.test(s)) return "mei";
    return "anna";
  }
  function selected() { return face.value === "auto" ? suggest() : face.value; }
  function showSuggestion() {
    suggestion.textContent = face.value === "auto" ? `Suggested: ${names[suggest()]} (simple keyword match). You can change it.` : `Selected: ${names[face.value]}.`;
  }
  scene.addEventListener("input", showSuggestion);
  face.addEventListener("change", showSuggestion);
  showSuggestion();
  function unlock() {
    if (!enabled.checked) return;
    const bytes = new Uint8Array(3244), view = new DataView(bytes.buffer);
    for (const [offset, word] of [[0, "RIFF"], [8, "WAVE"], [12, "fmt "], [36, "data"]]) {
      for (let i = 0; i < 4; i++) bytes[offset + i] = word.charCodeAt(i);
    }
    view.setUint32(4, 3236, true); view.setUint32(16, 16, true); view.setUint16(20, 1, true);
    view.setUint16(22, 1, true); view.setUint32(24, 16000, true); view.setUint32(28, 32000, true);
    view.setUint16(32, 2, true); view.setUint16(34, 16, true); view.setUint32(40, 3200, true);
    audio.src = "data:audio/wav;base64," + btoa(String.fromCharCode(...bytes));
    audio.play().catch(() => {});
  }
  async function stop(message = "Avatar off.") {
    generation++; active = false;
    clearTimeout(timer); clearTimeout(flushTimer); timer = null; flushTimer = null;
    buffered = new Uint8Array(0);
    const old = client; client = null;
    if (old) { try { old.ClearBuffer(); } catch {} try { await old.stop(); } catch {} }
    audio.pause(); audio.srcObject = null; video.srcObject = null; stage.hidden = true;
    state.textContent = message;
  }
  async function start() {
    if (!enabled.checked) return false;
    const current = ++generation, chosen = selected();
    stage.hidden = false; state.textContent = `Connecting ${names[chosen]}...`;
    try {
      const sdk = (await import("/simli-sdk.js")).default;
      const response = await fetch(`/api/simli-session?face=${encodeURIComponent(chosen)}`, { method: "POST", headers: { "X-Simli-Avatar": "1" }, signal: AbortSignal.timeout(15000) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Avatar unavailable");
      if (current !== generation) return false;
      const running = new sdk.SimliClient(data.session_token, video, audio, data.iceServers, sdk.LogLevel.ERROR, "p2p", "websockets", `ws://${location.host}`);
      client = running;
      running.on("error", () => { if (client === running) void stop("Avatar disconnected. Voice-only fallback."); });
      running.on("stop", () => { if (client === running) void stop("Avatar ended. Voice-only fallback."); });
      timer = setTimeout(() => { if (client === running) void stop("Avatar time limit reached. Voice-only fallback."); }, 110000);
      await Promise.race([running.start(), new Promise((_, reject) => setTimeout(() => reject(new Error("Avatar connection timed out")), 15000))]);
      if (current !== generation || client !== running) return false;
      running.sendAudioData(new Uint8Array(6000));
      const deadline = Date.now() + 6000;
      while (!audio.srcObject || !audio.srcObject.getAudioTracks().length) {
        if (current !== generation || Date.now() > deadline) throw new Error("Avatar audio did not connect");
        await new Promise(resolve => setTimeout(resolve, 100));
      }
      await Promise.race([audio.play(), new Promise((_, reject) => setTimeout(() => reject(new Error("Avatar sound did not start")), 5000))]);
      if (current !== generation || client !== running) return false;
      active = true; state.textContent = `${names[chosen]} is ready. Partner speech goes to Simli.`;
      return true;
    } catch {
      if (current === generation) await stop("Avatar unavailable. Continuing with voice only.");
      return false;
    }
  }
  function flush() {
    clearTimeout(flushTimer); flushTimer = null;
    if (!active || !client || !buffered.length) return;
    const chunk = buffered; buffered = new Uint8Array(0);
    try { client.sendAudioData(chunk); } catch { void stop("Avatar disconnected. Voice-only fallback."); }
  }
  function send(raw, rate) {
    if (!active || !client) return false;
    if (!(raw instanceof Uint8Array) || rate !== 16000 || raw.length % 2) {
      void stop("Avatar audio format unsupported. Voice-only fallback."); return false;
    }
    try {
      const joined = new Uint8Array(buffered.length + raw.length);
      joined.set(buffered); joined.set(raw, buffered.length); buffered = joined;
      while (buffered.length >= 6000) {
        client.sendAudioData(buffered.slice(0, 6000)); buffered = buffered.slice(6000);
      }
      clearTimeout(flushTimer);
      if (buffered.length) flushTimer = setTimeout(flush, 120);
      return true;
    } catch { void stop("Avatar disconnected. Voice-only fallback."); return false; }
  }
  function interrupt() {
    clearTimeout(flushTimer); flushTimer = null; buffered = new Uint8Array(0);
    if (client) { try { client.ClearBuffer(); } catch {} }
  }
  return { unlock, start, stop, send, interrupt };
}
