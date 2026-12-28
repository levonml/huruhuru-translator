// Continuous microphone streaming for live captions (24 kHz PCM16, 200 ms chunks).
import { getStream, primeAudio } from './recorder.js';

let moduleLoaded = null;

/**
 * @param {{onChunk: (pcm: ArrayBuffer) => void, onLevel?: (level: number) => void, distant?: boolean}} options
 *   distant: the speaker is across the room, not next to the phone
 * @returns {Promise<{stop: () => void}>}
 */
export async function startPcmStream({ onChunk, onLevel, distant = false }) {
    const stream = await getStream({ distant });
    const ctx = primeAudio();
    if (!ctx.audioWorklet) throw new Error('This browser cannot stream audio');
    moduleLoaded ??= ctx.audioWorklet.addModule('pcm-worklet.js');
    await moduleLoaded;

    const source = ctx.createMediaStreamSource(stream);
    const node = new AudioWorkletNode(ctx, 'pcm24k', { processorOptions: { inputRate: ctx.sampleRate } });
    const mute = ctx.createGain(); // keeps the node running without playing the mic back
    mute.gain.value = 0;
    node.port.onmessage = (e) => {
        onChunk(e.data.pcm);
        onLevel?.(Math.min(1, e.data.level * 8));
    };
    source.connect(node);
    node.connect(mute);
    mute.connect(ctx.destination);

    let stopped = false;
    return {
        stop() {
            if (stopped) return;
            stopped = true;
            node.port.postMessage('stop');
            source.disconnect();
            node.disconnect();
            mute.disconnect();
            onLevel?.(0);
        },
    };
}
