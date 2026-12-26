// Press-and-hold or tap-for-hands-free microphone buttons.
// One recording at a time; `owner` says which button (person) it belongs to.
import { startRecording, primeAudio, isSupported } from './recorder.js';
import { unlockAudio } from './common.js';

const HOLD_MS = 350; // shorter press = tap → hands-free mode (stops on silence)
const MIN_RECORDING_MS = 400;

/**
 * @param {object} h
 * @param {(owner, state: 'idle'|'recording'|'handsfree') => void} h.onState
 * @param {(owner, level: number) => void} [h.onLevel]
 * @param {(owner, blob: Blob) => void} h.onRecorded
 * @param {(owner) => void} h.onNothing nothing usable was recorded
 * @param {(owner) => void} h.onDenied no microphone access
 */
export function createMic({ onState, onLevel, onRecorded, onNothing, onDenied }) {
    let rec = null;

    async function down(owner, e) {
        e?.preventDefault();
        unlockAudio();
        primeAudio();
        if (rec) {
            if (rec.owner === owner && rec.handsFree) finish();
            return;
        }
        if (!isSupported()) return onDenied(owner);

        const r = { owner, pressT: performance.now(), handsFree: false, starting: true, released: false, handle: null };
        rec = r;
        onState(owner, 'recording');
        try {
            r.handle = await startRecording({
                onLevel: (v) => onLevel?.(owner, v),
                onAutoStop: (reason) => (reason === 'nospeech' ? cancel(true) : finish()),
            });
        } catch {
            if (rec === r) rec = null;
            onState(owner, 'idle');
            return onDenied(owner);
        }
        r.starting = false;
        if (rec !== r) return r.handle.cancel(); // cancelled while the mic was starting
        // Released while the mic was starting (e.g. the permission prompt): continue hands-free.
        if (r.released) goHandsFree(r);
    }

    function up(owner) {
        const r = rec;
        if (!r || r.owner !== owner || r.handsFree || r.released) return;
        r.released = true;
        if (r.starting) return;
        if (performance.now() - r.pressT < HOLD_MS) goHandsFree(r);
        else finish();
    }

    function goHandsFree(r) {
        r.handsFree = true;
        r.handle.setHandsFree(true);
        onState(r.owner, 'handsfree');
    }

    async function finish() {
        const r = rec;
        if (!r?.handle) return;
        rec = null;
        onState(r.owner, 'idle');
        const tooShort = r.handle.durationMs < MIN_RECORDING_MS;
        const silent = r.handsFree && !r.handle.heardSpeech;
        const blob = await r.handle.stop();
        if (!blob || tooShort || silent || blob.size < 1000) {
            if (!tooShort || r.handsFree) onNothing(r.owner);
            return;
        }
        onRecorded(r.owner, blob);
    }

    async function cancel(showHint = false) {
        const r = rec;
        if (!r) return;
        rec = null;
        onState(r.owner, 'idle');
        await r.handle?.cancel();
        if (showHint) onNothing(r.owner);
    }

    function bind(button, owner) {
        button.addEventListener('pointerdown', (e) => {
            button.setPointerCapture?.(e.pointerId);
            down(owner, e);
        });
        button.addEventListener('pointerup', () => up(owner));
        button.addEventListener('pointercancel', () => up(owner));
        button.addEventListener('contextmenu', (e) => e.preventDefault());
        button.addEventListener('keydown', (e) => {
            if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) down(owner, e);
        });
        button.addEventListener('keyup', (e) => {
            if (e.key === ' ' || e.key === 'Enter') up(owner);
        });
    }

    return {
        bind,
        cancel: () => cancel(false),
        get busy() {
            return Boolean(rec);
        },
    };
}
