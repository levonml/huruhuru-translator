// Generates the PWA icons (two overlapping speech bubbles) without any dependencies.
// Run: node scripts/make-icons.js
import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
import { fileURLToPath } from 'url';

const outDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public', 'icons');
fs.mkdirSync(outDir, { recursive: true });

const BG_TOP = [26, 26, 46];
const BG_BOTTOM = [15, 52, 96];
const A = [79, 172, 254];
const B = [255, 184, 107];

// Shapes in a 0..1 coordinate space; content stays inside the maskable safe zone.
const bubbles = [
    { cx: 0.42, cy: 0.42, r: 0.2, tail: [0.3, 0.6], color: A },
    { cx: 0.6, cy: 0.58, r: 0.18, tail: [0.72, 0.76], color: B },
];

function coverage(x, y, px, b) {
    // Circle plus a small triangular tail, antialiased over one pixel.
    const d = Math.hypot(x - b.cx, y - b.cy) - b.r;
    let c = Math.min(1, Math.max(0, 0.5 - d / px));
    const [tx, ty] = b.tail;
    const dx = x - tx, dy = y - ty;
    const toCenter = Math.hypot(b.cx - tx, b.cy - ty);
    const along = (dx * (b.cx - tx) + dy * (b.cy - ty)) / toCenter;
    const across = Math.abs(dx * (b.cy - ty) - dy * (b.cx - tx)) / toCenter;
    if (along > 0 && along < toCenter && across < (along / toCenter) * b.r * 0.55) c = 1;
    return c;
}

function render(size) {
    const px = 1 / size;
    const raw = Buffer.alloc((size * 4 + 1) * size);
    for (let j = 0; j < size; j++) {
        raw[j * (size * 4 + 1)] = 0; // filter: none
        for (let i = 0; i < size; i++) {
            const x = (i + 0.5) / size, y = (j + 0.5) / size;
            const g = y;
            let rgb = BG_TOP.map((v, k) => v + (BG_BOTTOM[k] - v) * g);
            for (const b of bubbles) {
                const c = coverage(x, y, px, b);
                rgb = rgb.map((v, k) => v + (b.color[k] - v) * c * 0.95);
            }
            const o = j * (size * 4 + 1) + 1 + i * 4;
            raw[o] = rgb[0];
            raw[o + 1] = rgb[1];
            raw[o + 2] = rgb[2];
            raw[o + 3] = 255;
        }
    }
    return png(size, size, raw);
}

function crc32(buf) {
    let c, crc = 0xffffffff;
    for (let n = 0; n < buf.length; n++) {
        c = (crc ^ buf[n]) & 0xff;
        for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
        crc = (crc >>> 8) ^ c;
    }
    return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(td));
    return Buffer.concat([len, td, crc]);
}

function png(w, h, raw) {
    const ihdr = Buffer.alloc(13);
    ihdr.writeUInt32BE(w, 0);
    ihdr.writeUInt32BE(h, 4);
    ihdr[8] = 8; // bit depth
    ihdr[9] = 6; // RGBA
    return Buffer.concat([
        Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
        chunk('IHDR', ihdr),
        chunk('IDAT', zlib.deflateSync(raw)),
        chunk('IEND', Buffer.alloc(0)),
    ]);
}

for (const size of [180, 192, 512]) {
    fs.writeFileSync(path.join(outDir, `icon-${size}.png`), render(size));
}

const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
<defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1a1a2e"/><stop offset="1" stop-color="#0f3460"/></linearGradient></defs>
<rect width="100" height="100" rx="22" fill="url(#g)"/>
<path d="M30 60 L36 54 L42 62 Z" fill="#4facfe"/><circle cx="42" cy="42" r="20" fill="#4facfe"/>
<path d="M72 76 L66 70 L62 74 Z" fill="#ffb86b"/><circle cx="60" cy="58" r="18" fill="#ffb86b" fill-opacity="0.95"/>
</svg>
`;
fs.writeFileSync(path.join(outDir, 'icon.svg'), svg);
console.log('icons written to', outDir);
