// Translates a sentence while it is still being spoken.
//
// The live transcript grows word by word. Every few words the unfinished text is translated again,
// so the reader can follow along; the final translation replaces the draft when the sentence ends.

const wordsIn = (text) => (text ? text.split(/\s+/).filter(Boolean).length : 0);
const ENDS_WITH_PUNCTUATION = /\p{P}$/u;

export class LiveDrafter {
    /**
     * @param {object} o
     * @param {(p: {text: string, previousDraft: string, signal: AbortSignal}) => Promise<string>} o.translate
     * @param {(draft: string) => void} o.onDraft
     * @param {(err: Error) => void} [o.onError] a draft failed; the next one is tried anyway
     * @param {() => number} [o.now]
     * @param {number} [o.minWords] new words that trigger a draft at once
     * @param {number} [o.maxWaitMs] with fewer new words, wait at most this long
     * @param {number} [o.minGapMs] shortest time between two requests
     * @param {number} [o.settleMs] after this much quiet the last word counts as complete
     */
    constructor({ translate, onDraft, onError, now = Date.now, minWords = 3, maxWaitMs = 800, minGapMs = 600, settleMs = 400 }) {
        Object.assign(this, { translate, onDraft, onError, now, minWords, maxWaitMs, minGapMs, settleMs });
        this.timer = null;
        this.lastStart = -Infinity;
        this.clear();
    }

    clear() {
        this.text = ''; // everything heard of the current sentence
        this.changedAt = 0;
        this.sent = ''; // what the latest request translated
        this.waitingSince = null; // since when there is something new to translate
        this.draft = '';
        this.request = null; // AbortController of the running request
    }

    start() {
        this.timer ??= setInterval(() => this.tick(), 150);
        this.timer.unref?.();
    }

    /** The unfinished sentence, after every change. */
    update(text) {
        if (text === this.text) return;
        this.text = text;
        this.changedAt = this.now();
        this.tick();
    }

    /** Starts a request if it is time to. Runs regularly, and after every change. */
    tick() {
        const now = this.now();
        const text = this.stableText(now);
        if (!text || text === this.sent) return;
        this.waitingSince ??= now;
        if (this.request || now - this.lastStart < this.minGapMs) return;
        const enoughWords = wordsIn(text) - wordsIn(this.sent) >= this.minWords;
        if (enoughWords || now - this.waitingSince >= this.maxWaitMs) this.run(text, now);
    }

    /** Words arrive in pieces (" пой", "дем"), so the last one is left out until it is surely complete. */
    stableText(now) {
        const text = this.text.trim();
        if (ENDS_WITH_PUNCTUATION.test(text) || now - this.changedAt >= this.settleMs) return text;
        return text.replace(/\s*\S+$/, '');
    }

    async run(text, now) {
        const request = new AbortController();
        this.request = request;
        this.sent = text;
        this.lastStart = now;
        this.waitingSince = null;
        try {
            const draft = (await this.translate({ text, previousDraft: this.draft, signal: request.signal })).trim();
            if (this.request !== request) return; // the sentence ended meanwhile
            if (draft) {
                this.draft = draft;
                this.onDraft(draft);
            }
        } catch (err) {
            if (this.request === request) this.onError?.(err);
        } finally {
            if (this.request === request) {
                this.request = null;
                this.tick(); // more words may have arrived
            }
        }
    }

    /** The sentence is finished: forget it. Returns its last draft. */
    reset() {
        const { draft, request } = this;
        this.clear();
        request?.abort();
        return draft;
    }

    stop() {
        clearInterval(this.timer);
        this.timer = null;
        this.reset();
    }
}
