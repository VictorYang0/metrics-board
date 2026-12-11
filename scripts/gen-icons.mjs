import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { deflateSync } from 'node:zlib';

const OUT_DIR = path.join(import.meta.dirname, '..', 'public', 'icons');

const crcTable = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (const byte of buf) c = crcTable[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, crc]);
}

function encodePng(size, pixels) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;

  const stride = size * 4;
  const raw = Buffer.alloc((stride + 1) * size);
  for (let y = 0; y < size; y += 1) {
    raw[y * (stride + 1)] = 0;
    pixels.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }

  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

function insideRoundedRect(x, y, size, radius) {
  if (x < 0 || y < 0 || x > size || y > size) return false;
  const dx = Math.max(Math.abs(x - size / 2) - (size / 2 - radius), 0);
  const dy = Math.max(Math.abs(y - size / 2) - (size / 2 - radius), 0);
  return dx * dx + dy * dy <= radius * radius;
}

function mix(a, b, t) {
  return Math.round(a + (b - a) * t);
}

function renderIcon(size, { fullBleed }) {
  const pixels = Buffer.alloc(size * size * 4);
  const radius = fullBleed ? 0 : size * 0.22;

  const barWidth = size * 0.125;
  const barGap = size * 0.055;
  const heights = [0.2, 0.34, 0.48].map((h) => h * size);
  const totalWidth = barWidth * 3 + barGap * 2;
  const startX = (size - totalWidth) / 2;
  const baseline = size * 0.76;

  const bars = heights.map((height, index) => {
    const left = startX + index * (barWidth + barGap);
    return { left, right: left + barWidth, top: baseline - height, bottom: baseline };
  });

  const samples = [
    [1 / 6, 1 / 6],
    [3 / 6, 1 / 6],
    [5 / 6, 1 / 6],
    [1 / 6, 3 / 6],
    [3 / 6, 3 / 6],
    [5 / 6, 3 / 6],
    [1 / 6, 5 / 6],
    [3 / 6, 5 / 6],
    [5 / 6, 5 / 6],
  ];

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      let bgHits = 0;
      let barHits = 0;

      for (const [ox, oy] of samples) {
        const sx = x + ox;
        const sy = y + oy;
        const inBg = fullBleed || insideRoundedRect(sx, sy, size, radius);
        if (!inBg) continue;
        bgHits += 1;
        if (bars.some((bar) => sx >= bar.left && sx <= bar.right && sy >= bar.top && sy <= bar.bottom)) {
          barHits += 1;
        }
      }

      const alpha = bgHits / samples.length;
      if (alpha === 0) continue;

      const t = y / size;
      const bg = [mix(43, 18, t), mix(127, 86, t), mix(255, 201, t)];
      const barRatio = bgHits === 0 ? 0 : barHits / bgHits;
      const offset = (y * size + x) * 4;
      pixels[offset] = mix(bg[0], 255, barRatio);
      pixels[offset + 1] = mix(bg[1], 255, barRatio);
      pixels[offset + 2] = mix(bg[2], 255, barRatio);
      pixels[offset + 3] = Math.round(alpha * 255);
    }
  }

  return encodePng(size, pixels);
}

const targets = [
  { file: 'icon-192.png', size: 192, fullBleed: false },
  { file: 'icon-512.png', size: 512, fullBleed: false },
  { file: 'icon-maskable-512.png', size: 512, fullBleed: true },
  { file: 'apple-touch-icon.png', size: 180, fullBleed: true },
];

await mkdir(OUT_DIR, { recursive: true });
for (const target of targets) {
  const png = renderIcon(target.size, { fullBleed: target.fullBleed });
  await writeFile(path.join(OUT_DIR, target.file), png);
  console.log(`已生成 icons/${target.file}（${target.size}×${target.size}）`);
}
