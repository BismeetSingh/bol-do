# Boli Bazaar — local prototype

A fictional conversation rehearsal: describe a scene, practise a turn, and receive a Sarvam-generated partner response. It does not predict a real person's feelings.

## Run
By default this is a loopback-only prototype. With Node.js 18 or newer and the project dependencies installed, run `npm start` in this folder and open http://127.0.0.1:4318.

For a fresh setup, install the locked dependencies with `npm ci --ignore-scripts`. Copy `.env.example` to `.env` only if `.env` does not already exist, then configure the needed values locally. Never commit or share `.env`.

## Services
- `SARVAM_API_KEY`: turn-by-turn transcription, fictional replies and speech.
- `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_AI_TOKEN`: optional generated still scene images. The scene description is sent to Cloudflare.
- `VOICE_ORG_ID`, `VOICE_WORKSPACE_ID`, `VOICE_APP_ID` and `VOICE_AGENT_API_KEY`: optional Sarvam Voice Agents live English. The Voice Agents key is separate from the model API key. The local proxy is pinned to committed agent versions 2 and 3; a different agent needs compatible versions and scene variables.
- `SIMLI_API_KEY`: optional animated preset for live English. The fictional partner's generated audio is sent to Simli. Presets are separate from the generated scene and consume provider minutes.

The UI explains what is sent before each optional feature. Use synthetic or non-sensitive scenes for demos. Starting live voice sends microphone audio and the scene to Sarvam until stopped. Turn-by-turn recording stops after 25 seconds and sends its transcript for a response. The avatar has a bounded session and falls back to voice only.

## Current limits
Generated images are stills and may not match the scene. The animated preset is not the person in that image. Live English and the preset have been exercised with users, but interruption timing, startup reliability and lip-sync quality have not been comprehensively validated. The agent sometimes responded during pauses in an interview answer.

The last npm audit reported two high-severity findings through the Sarvam SDK's `speaker` dependency, with no fix available at that time. The browser build maps away `speaker`; this local prototype is not security-reviewed for public or untrusted use.
## Experimental Render demo

Hosted mode requires Render's `RENDER`, `PORT`, and `RENDER_EXTERNAL_URL` and a private `DEMO_PASSWORD` of at least 24 characters. HTTP Basic sign-in uses username `demo` and that password. Configure provider keys as private environment variables, not in the repository.

A best-effort per-process quota limits provider-backed routes. It resets on restart and is not a billing cap. Free services can sleep and take time to wake. This prototype is not security-reviewed for public or untrusted use.