// Microphone capture with level metering and silence detection.

const MIME_CANDIDATES = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'];
const SILENCE_MS = 1200; // hands-free: stop after this much quiet once speech was heard
const NO_SPEECH_MS = 8000; // hands-free: give up if nobody speaks
const MAX_MS = 60000;

let stream = null;
let streamDistant = false;
let ctx = null;

function pickMime() {
    if (typeof MediaRecorder === 'undefined') return null;
    return MIME_CANDIDATES.find((m) => MediaRecorder.isTypeSupported?.(m)) ?? '';
}

export function extFor(mime = '') {
    if (mime.includes('mp4')) return 'mp4';
    if (mime.includes('ogg')) return 'ogg';
    return 'webm';
}

export function isSupported() {
    return Boolean(navigator.mediaDevices?.getUserMedia) && pickMime() !== null;
}

/** Call from a user gesture so iOS lets the AudioContext run. */
export function primeAudio() {
    if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)();
    if (ctx.state === 'suspended') ctx.resume();
    return ctx;
}

// The mic stream is kept open between turns: re-opening it costs time on every press.
// `distant`: the speaker is across the room. Noise suppression would remove faraway voices, so it is off.
export async function getStream({ distant = false } = {}) {
    if (stream && streamDistant === distant && stream.getAudioTracks().every((t) => t.readyState === 'live')) return stream;
    releaseStream();
    stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: !distant, autoGainControl: true },
    });
    streamDistant = distant;
    return stream;
}

export function releaseStream() {
    stream?.getTracks().forEach((t) => t.stop());
    stream = null;
}

/**
 * Start recording.
 * @param {{onLevel?: (level: number) => void, onAutoStop?: (reason: 'silence'|'nospeech'|'max') => void}} handlers
 */
export async function startRecording({ onLevel, onAutoStop } = {}) {
    const s = await getStream();
    const mime = pickMime();
    const rec = new MediaRecorder(s, mime ? { mimeType: mime } : undefined);
    const chunks = [];
    rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);

    const ac = primeAudio();
    const source = ac.createMediaStreamSource(s);
    const analyser = ac.createAnalyser();
    analyser.fftSize = 1024;
    source.connect(analyser);
    const buf = new Float32Array(analyser.fftSize);

    const t0 = performance.now();
    let floor = null;
    let heardSpeech = false;
    let lastLoud = t0;
    let handsFree = false;
    let stopped = false;
    let raf = 0;

    const tick = () => {
        if (stopped) return;
        analyser.getFloatTimeDomainData(buf);
        let sum = 0;
        for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
        const rms = Math.sqrt(sum / buf.length);
        const now = performance.now();

        // Slowly-adapting noise floor, so the threshold works in quiet rooms and noisy cafés.
        floor = floor == null ? rms : rms < floor ? rms : floor * 0.995 + rms * 0.005;
        const threshold = Math.max(0.012, floor * 3);
        if (rms > threshold) {
            heardSpeech = true;
            lastLoud = now;
        }
        onLevel?.(Math.min(1, rms * 8));

        const elapsed = now - t0;
        if (elapsed > MAX_MS) return onAutoStop?.('max');
        if (handsFree) {
            if (heardSpeech && now - lastLoud > SILENCE_MS) return onAutoStop?.('silence');
            if (!heardSpeech && elapsed > NO_SPEECH_MS) return onAutoStop?.('nospeech');
        }
        raf = requestAnimationFrame(tick);
    };

    rec.start();
    raf = requestAnimationFrame(tick);

    const finish = () =>
        new Promise((resolve) => {
            if (stopped) return resolve(null);
            stopped = true;
            cancelAnimationFrame(raf);
            source.disconnect();
            onLevel?.(0);
            rec.onstop = () => resolve(new Blob(chunks, { type: rec.mimeType || mime || 'audio/webm' }));
            if (rec.state === 'inactive') rec.onstop();
            else rec.stop();
        });

    return {
        get heardSpeech() {
            return heardSpeech;
        },
        get durationMs() {
            return performance.now() - t0;
        },
        setHandsFree(v) {
            handsFree = v;
            lastLoud = performance.now();
        },
        /** @returns {Promise<Blob|null>} */
        stop: finish,
        cancel: () => finish().then(() => null),
    };
}
