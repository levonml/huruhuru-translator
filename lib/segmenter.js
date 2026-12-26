// Cuts a live, word-by-word transcript into sentences that can be translated.
//
// Text arrives as small deltas (" Сегодня", " мы", "."). A segment is emitted when:
//  - a sentence ends (. ! ? … or the Armenian full stop ։) and nothing follows for a moment,
//  - a sentence ends and the next one has already started,
//  - the speaker pauses,
//  - a long run-on sentence reaches a comma (or gets far too long).

const esc = (chars) => chars.replace(/[\]\\^-]/g, '\\$&'); // safe inside [...]
const TERMINATORS = esc('.!?…։');
const CLOSERS = esc('"»”\')]');
// A sentence end followed by whitespace and more text.
const INNER_END = new RegExp(`^([\\s\\S]*?[^\\d\\s][${TERMINATORS}]+[${CLOSERS}]*)\\s+(?=\\S)`);
const TAIL_END = new RegExp(`[${TERMINATORS}]+[${CLOSERS}]*\\s*$`);
const SOFT_BREAK = /[,;:—–]\s*$/;

export class Segmenter {
    /**
     * @param {object} o
     * @param {(text: string) => void} o.onPartial the unfinished text, after every change
     * @param {(text: string) => void} o.onSegment a finished piece of text
     * @param {() => number} [o.now]
     */
    constructor({ onPartial, onSegment, now = Date.now, pauseMs = 1200, endGraceMs = 300, softMax = 140, hardMax = 320 }) {
        Object.assign(this, { onPartial, onSegment, now, pauseMs, endGraceMs, softMax, hardMax });
        this.text = '';
        this.lastAt = 0;
    }

    push(delta) {
        if (!delta) return;
        this.text += delta;
        this.lastAt = this.now();
        let m;
        while ((m = INNER_END.exec(this.text))) {
            this.emit(m[1]);
            this.text = this.text.slice(m[0].length);
        }
        if (this.text.length > this.hardMax) {
            const cut = this.text.lastIndexOf(' ', this.hardMax);
            const at = cut > this.softMax / 2 ? cut : this.hardMax;
            this.emit(this.text.slice(0, at));
            this.text = this.text.slice(at);
        }
        this.onPartial(this.text.trim());
    }

    /** Call regularly (e.g. every 150 ms). */
    tick() {
        if (!this.text.trim()) return;
        const idle = this.now() - this.lastAt;
        const endsSentence = TAIL_END.test(this.text);
        const longClause = this.text.length > this.softMax && SOFT_BREAK.test(this.text);
        if (idle >= this.pauseMs || ((endsSentence || longClause) && idle >= this.endGraceMs)) this.flush();
    }

    flush() {
        const text = this.text;
        this.text = '';
        if (text.trim()) {
            this.emit(text);
            this.onPartial('');
        }
    }

    emit(text) {
        const t = text.trim();
        if (t) this.onSegment(t);
    }
}
