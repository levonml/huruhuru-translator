import OpenAI from 'openai';

let client = null;

// Created on first use, so the server (and tests) can start without a key.
export function getOpenAI() {
    if (!client) {
        const apiKey = process.env.OPENAI_API_KEY || process.env.API_KEY;
        if (!apiKey) throw new Error('Missing OpenAI key: set API_KEY in .env');
        client = new OpenAI({ apiKey });
    }
    return client;
}
