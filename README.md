# HuRuHuRu: conversation translator

Helps people who don't share a language talk in everyday situations.
Languages: **Armenian (Eastern) · Russian · Hungarian · English**, in any direction.

## How it works

- **One phone, two people.** Put the phone on the table. The top half is turned upside down for the person across from you, and each person reads everything in their own language.
- Switch to **side by side** (⇆) when you're standing next to each other.
- **Speak or type.**
  - **Hold** 🎙 to talk and release to send. Or **tap** 🎙 once, speak, and it stops by itself when you pause.
  - ⌨ opens a text box. Latin-letter typing works ("barev inchpes es", "privet kak dela"), so nobody has to switch keyboards.
- **Fast.** Your words appear as they are recognised, and the translation streams in word by word.
- **Text first.** Nothing is read aloud unless you want it: tap 🔊 on any message, or turn on 🔇→🔊 to have translations read to you automatically.
- **Check and fix.** ↩ translates the translation back into your language so you can check the meaning. ✎ edits what you said and translates it again.
- **Natural, informal translation.** It uses recent messages as context, and an optional gender setting makes Russian grammar right (я пошёл / я пошла).
- The conversation is stored only on the phone (localStorage). The server keeps nothing.

## Run locally

```bash
npm install
cp .env.example .env   # put your OpenAI key in API_KEY
npm start              # http://localhost:3000
npm test               # unit tests (no API key needed)
```

Browsers only allow the microphone on `https://` or `localhost`. To use the app on a phone, deploy it (below).

## Deploy (e.g. Render)

1. Push this repo to GitHub and create a **Web Service** on render.com from it.
2. Build command `npm install`, start command `npm start`.
3. Environment variables:
   - `API_KEY`: your OpenAI key.
   - `ACCESS_CODE`: any code you like. **Set this**, otherwise anyone with the URL spends your credit.
   - `TRUST_PROXY=1`.
4. Open the `https://…onrender.com` URL on your phone, enter the code, and choose **Add to Home Screen**.

Railway and Fly.io work the same way: any Node 20+ host with HTTPS.

## Configuration

| Variable | Default | Purpose |
|---|---|---|
| `API_KEY` | – | OpenAI key (also read from `OPENAI_API_KEY`) |
| `ACCESS_CODE` | none | Shared code required by the API |
| `RATE_LIMIT_PER_MIN` | 40 | Requests per minute per IP |
| `TRUST_PROXY` | off | Set to `1` behind a hosting proxy |
| `STT_MODEL` | `gpt-transcribe` | Speech recognition |
| `CHAT_MODEL` | `gpt-4.1-mini` | Translation (fast, non-reasoning) |
| `TTS_MODEL` / `TTS_VOICE` | `gpt-4o-mini-tts` / `alloy` | Read aloud |
| `TRANSLATE_PROVIDER` | `openai` | Translation backend; see `lib/translate.js` to add another (e.g. Claude) |

## Code map

- `index.js`: Express server. `POST /api/turn` (audio or text in, NDJSON stream out), `POST /api/tts`, access code and rate limit.
- `lib/translate.js`: the translation prompt and the provider switch.
- `lib/stt.js`, `lib/tts.js`, `lib/validate.js`, `lib/guard.js`, `lib/config.js`.
- `public/`: the app (plain JS, no build step). `app.js` is the UI, `recorder.js` handles the mic, hold or tap and silence detection. `sw.js` and the manifest make it installable.
- `scripts/make-icons.js`: regenerates the icons.

## Known limitations

- Windows desktop browsers show flag emoji as letters (AM, RU…). Phones and macOS show flags.
- In face-to-face mode the on-screen keyboard isn't rotated for the top person. Voice works best for them.
- Armenian text-to-speech quality is weaker than for the other languages.

## Next steps

- **Rooms:** each person joins from their own phone with a QR code (for groups and longer talks).
- **Live mode:** continuous listening that translates phrase by phrase at natural pauses, using realtime transcription.
