// Languages and models, in one place.

export const LANGS = {
    hy: { name: 'Armenian', native: 'Հայերեն', flag: '🇦🇲', promptName: 'Eastern Armenian' },
    ru: { name: 'Russian', native: 'Русский', flag: '🇷🇺', promptName: 'Russian' },
    hu: { name: 'Hungarian', native: 'Magyar', flag: '🇭🇺', promptName: 'Hungarian' },
    en: { name: 'English', native: 'English', flag: '🇬🇧', promptName: 'English' },
};

export const isLang = (code) => typeof code === 'string' && Object.hasOwn(LANGS, code);

export const GENDERS = ['m', 'f'];
export const isGender = (g) => GENDERS.includes(g);

// Model names can be overridden from the environment without code changes.
// Set STT_MODEL=mock, LIVE_MODEL=mock and TRANSLATE_PROVIDER=mock to try the app without an API key.
export const MODELS = {
    stt: process.env.STT_MODEL || 'gpt-transcribe',
    chat: process.env.CHAT_MODEL || 'gpt-4.1-mini',
    tts: process.env.TTS_MODEL || 'gpt-4o-mini-tts',
    live: process.env.LIVE_MODEL || 'gpt-live-transcribe',
    voice: process.env.TTS_VOICE || 'alloy',
};

export const TRANSLATE_PROVIDER = process.env.TRANSLATE_PROVIDER || 'openai';

export const LIMITS = {
    audioBytes: 25 * 1024 * 1024, // transcription API maximum
    textChars: 2000,
    ttsChars: 1000,
    contextItems: 6,
    contextChars: 600,
};

export const ROOM_LIMITS = {
    rooms: Number(process.env.MAX_ROOMS) || 200,
    people: 12,
    messages: 200,
    idleMs: 3 * 60 * 60 * 1000, // a room disappears after 3 hours without activity
    soloIdleMs: 30 * 60 * 1000, // private rooms are forgotten sooner
    maxAgeMs: 24 * 60 * 60 * 1000,
    liveMaxMs: (Number(process.env.LIVE_MAX_MINUTES) || 60) * 60 * 1000, // live captions stop by themselves
    backfill: 10, // recent messages translated for someone who joins with a new language
};
