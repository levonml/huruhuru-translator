import { isLang, isGender, LIMITS } from './config.js';

export class BadRequest extends Error {
    status = 400;
}

function parseContext(raw) {
    if (raw == null || raw === '') return [];
    let list = raw;
    if (typeof raw === 'string') {
        try {
            list = JSON.parse(raw);
        } catch {
            throw new BadRequest('context must be JSON');
        }
    }
    if (!Array.isArray(list)) throw new BadRequest('context must be a list');
    return list
        .filter((c) => c && isLang(c.lang) && typeof c.text === 'string' && c.text.trim())
        .slice(-LIMITS.contextItems)
        .map((c) => ({ lang: c.lang, text: c.text.trim().slice(0, LIMITS.contextChars), self: c.self === true }));
}

/**
 * Validate a /api/turn request body (multipart fields or JSON).
 * @param {object} body
 * @param {boolean} hasAudio whether an audio file was uploaded
 */
export function parseTurn(body = {}, hasAudio = false) {
    const { from, to } = body;
    if (!isLang(from)) throw new BadRequest('Unsupported source language');
    if (!isLang(to)) throw new BadRequest('Unsupported target language');
    if (from === to) throw new BadRequest('Source and target language must differ');

    let text = null;
    if (!hasAudio) {
        text = typeof body.text === 'string' ? body.text.trim() : '';
        if (!text) throw new BadRequest('Send either audio or text');
        if (text.length > LIMITS.textChars) throw new BadRequest(`Text is longer than ${LIMITS.textChars} characters`);
    }

    return {
        from,
        to,
        text,
        context: parseContext(body.context),
        speakerGender: isGender(body.speakerGender) ? body.speakerGender : undefined,
        listenerGender: isGender(body.listenerGender) ? body.listenerGender : undefined,
    };
}

export function parseTts(body = {}) {
    if (!isLang(body.lang)) throw new BadRequest('Unsupported language');
    const text = typeof body.text === 'string' ? body.text.trim() : '';
    if (!text) throw new BadRequest('Missing text');
    if (text.length > LIMITS.ttsChars) throw new BadRequest(`Text is longer than ${LIMITS.ttsChars} characters`);
    return { text, lang: body.lang };
}

/** Body of a room turn: text, unless audio was uploaded. */
export function parseRoomTurn(body = {}, hasAudio = false) {
    if (hasAudio) return { text: null };
    const text = typeof body.text === 'string' ? body.text.trim() : '';
    if (!text) throw new BadRequest('Send either audio or text');
    if (text.length > LIMITS.textChars) throw new BadRequest(`Text is longer than ${LIMITS.textChars} characters`);
    return { text };
}
