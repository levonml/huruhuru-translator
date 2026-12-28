# HuRuHuRu: conversation translator

Helps people who don't share a language talk in everyday situations.
Languages: **Armenian (Eastern) · Russian · Hungarian · English**, in any direction.

When the app opens you choose a mode. You can switch back any time: ⌂ in one-phone mode, ← in a room.
The interface is shown in your language (the flags at the top of the mode screen).

## Modes

### 📱 One phone
Two people share one phone.
- **Face to face:** put the phone on the table. The top half is turned upside down for the person across from you, and each person reads everything in their own language.
- **Side by side** (⇆): for when you're standing next to each other.
- **Hold** 🎙 to talk and release to send. Or **tap** 🎙 once, speak, and it stops by itself when you pause.
- ⌨ opens a text box. Latin-letter typing works ("barev inchpes es", "privet kak dela").
- ↩ translates a translation back into your language so you can check the meaning. ✎ edits what you said and translates it again.

### 👥 Room
Everyone uses their own phone, which works well for groups and longer talks.
1. Choose **Room**, pick your language and create the room. An invite with a **QR code** appears.
2. The others scan it with their phone camera (or open the link, or type the 6-letter code on the mode screen) and pick their language. **Guests don't need the access code.**
3. Hold 🎙 or type. Each message appears in every person's own language, with the original underneath.

If a phone loses its connection or reloads, it rejoins the room automatically. Someone who joins later gets the recent messages translated into their language.

### 🎧 Live captions
The phone listens continuously, with no buttons to press while someone talks. Use it for a guide, a doctor, a story, or a relative explaining something.
1. Choose **Live captions** and pick the language **you** want to read.
2. Under **Speaker's language**, choose what the speaker talks, put the phone near them, and press **Start listening**.
3. Their words appear live as they speak. Each finished sentence is translated about a second later.
4. Others can scan the QR code (**Invite**) and read along on their own phones, each in their own language.
5. 🔊 reads every new sentence aloud, which works well with earphones. Switch the speaker's language at any time, for example when someone else starts talking.

Live captions stop by themselves after 60 minutes (`LIVE_MAX_MINUTES`), or when the host leaves.

### 🤫 Private translator
For following a presentation or talk in your own language, just for you. It doesn't wait for the end of a sentence: a dimmed draft translation appears after a few words, corrects itself while the speaker continues, and settles when the sentence is finished.
1. Choose **Private translator** and pick the language **you** want to read.
2. Choose the **speaker's language** and press **Start listening**. Sit close to the speaker or a loudspeaker: distance matters most for quality.
3. 🔊 reads finished sentences aloud. Use earphones. If the reading falls behind, it speeds up a little and skips older sentences.
4. **Save the text** copies or downloads the talk. The last 10 talks are kept on your device and listed when you open this mode.

Good to know:
- Nobody else can join, and the server forgets the text when you leave (or 30 minutes after you disappear). Audio and text are still sent to OpenAI to be processed.
- Keep the screen on and the app open: phones stop the microphone otherwise.
- With Bluetooth earphones, some phones record from the earphones instead of their own microphone. Wired ones are safer.
- After the time limit (`LIVE_MAX_MINUTES`), press Start again to continue the same talk.

## Run locally

```bash
npm install
# create .env with at least:  API_KEY=sk-...   (and optionally ACCESS_CODE=...)
npm start              # http://localhost:3000
npm test               # tests (no API key needed)
```

To try everything without an API key or costs, use fake AI responses:

```bash
API_KEY= STT_MODEL=mock LIVE_MODEL=mock TRANSLATE_PROVIDER=mock npm start
```

Browsers only allow the microphone on `https://` or `localhost`. To use the app on a phone, deploy it (below).

## Deploy (e.g. Render)

1. Push this repo to GitHub and create a **Web Service** on render.com from it.
2. Build command `npm install`, start command `npm start`.
3. Environment variables:
   - `API_KEY`: your OpenAI key.
   - `ACCESS_CODE`: any code you like. **Set this**, otherwise anyone with the URL spends your credit. Rooms use their own room code, so guests don't need it.
   - `TRUST_PROXY=1`.
4. Open the `https://…onrender.com` URL on your phone, enter the code, and choose **Add to Home Screen**.

Rooms live in the server's memory. A restart, a redeploy or Render's free tier going to sleep ends all rooms, so run **one** instance. One-phone conversations are stored on the phone and aren't affected.

## Configuration

| Variable | Default | Purpose |
|---|---|---|
| `API_KEY` | – | OpenAI key (also read from `OPENAI_API_KEY`) |
| `ACCESS_CODE` | none | Shared code for one-phone mode and for creating rooms |
| `RATE_LIMIT_PER_MIN` | 40 | Requests per minute per IP |
| `TRUST_PROXY` | off | Set to `1` behind a hosting proxy |
| `STT_MODEL` | `gpt-transcribe` | Speech recognition for 🎙 messages |
| `LIVE_MODEL` | `gpt-live-transcribe` | Word-by-word recognition for live captions |
| `CHAT_MODEL` | `gpt-4.1-mini` | Translation (fast, non-reasoning) |
| `TTS_MODEL` / `TTS_VOICE` | `gpt-4o-mini-tts` / `alloy` | Read aloud |
| `TRANSLATE_PROVIDER` | `openai` | Translation backend; see `lib/translate.js` to add another (e.g. Claude) |
| `LIVE_MAX_MINUTES` | 60 | Live captions and the private translator stop by themselves after this long |
| `MAX_ROOMS` | 200 | Rooms at the same time |

## Code map

- `index.js`: Express server.
  - `POST /api/turn`: one-phone mode; audio or text in, NDJSON stream out.
  - `POST /api/tts`: read aloud.
  - `POST /api/rooms`: create a room.
  - `/api/rooms/:code/…`: turn, tts and QR code, authorised by each person's room token.
- `lib/ws-server.js`: the room WebSocket protocol (join, presence, live audio in, messages out).
- `lib/rooms.js`: rooms, people, and translating each message into every language present.
- `lib/live.js` + `lib/segmenter.js`: streaming transcription, and cutting it into sentences at full stops and pauses.
- `lib/drafter.js`: translates the unfinished sentence every few words (private translator).
- `lib/translate.js`: the translation prompt and provider switch. Also `lib/stt.js`, `lib/tts.js`, `lib/validate.js`, `lib/guard.js`, `lib/config.js`.
- `public/` (plain JS, no build step):
  - `app.js`: mode screen and routing.
  - `phone.js`: one-phone mode.
  - `room.js`: rooms, live captions and the private translator.
  - `talks.js`: talks saved on the device, copy and download.
  - `common.js`: interface text in 4 languages, and shared helpers.
  - `mic.js` + `recorder.js`: hold or tap recording.
  - `live-audio.js` + `pcm-worklet.js`: continuous 24 kHz audio for live captions.
- `scripts/make-icons.js`: regenerates the icons. `scripts/probe-live.js` is a small paid test of the live transcription API.

## Known limitations

- Windows desktop browsers show flag emoji as letters (AM, RU…). Phones and macOS show flags.
- In face-to-face mode the on-screen keyboard isn't rotated for the top person. Voice works best for them.
- Armenian text-to-speech quality is weaker than for the other languages.
- Live captions and the private translator follow one speaker's language at a time. Switch it when the other person talks.
