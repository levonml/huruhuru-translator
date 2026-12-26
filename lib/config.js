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
export const MODELS = {
    stt: process.env.STT_MODEL || 'gpt-transcribe',
    chat: process.env.CHAT_MODEL || 'gpt-4.1-mini',
    tts: process.env.TTS_MODEL || 'gpt-4o-mini-tts',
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
