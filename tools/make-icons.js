// 產生桌面圖示 PNG（180、192、512）：深藍底、白色的魚和浪。不用外部套件，自己編 PNG。
// 執行：node tools/make-icons.js
import { writeFileSync, mkdirSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';

const out = fileURLToPath(new URL('../icons/', import.meta.url));
const BG = [11, 61, 92], FG = [255, 255, 255];

const CRC = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}

// (x, y) 是 0–1 的座標，回傳這一點是不是白色
function inside(x, y) {
  const body = ((x - 0.46) / 0.27) ** 2 + ((y - 0.45) / 0.15) ** 2 <= 1;
  const tail = x >= 0.68 && x <= 0.87 && Math.abs(y - 0.45) <= (x - 0.68) * 0.95;
  const eye = (x - 0.32) ** 2 + (y - 0.42) ** 2 <= 0.026 ** 2;
  const wy = 0.76 + 0.03 * Math.sin((x - 0.14) * 4 * Math.PI / 0.72);
  const wave = x >= 0.14 && x <= 0.86 && Math.abs(y - wy) <= 0.022;
  return ((body || tail) && !eye) || wave;
}

function png(size) {
  const S = 4; // 每個像素取 4×4 個點平均，邊緣才平滑
  const raw = Buffer.alloc(size * (size * 3 + 1));
  for (let py = 0; py < size; py++) {
    raw[py * (size * 3 + 1)] = 0;
    for (let px = 0; px < size; px++) {
      let hit = 0;
      for (let sy = 0; sy < S; sy++) for (let sx = 0; sx < S; sx++) {
        if (inside((px + (sx + 0.5) / S) / size, (py + (sy + 0.5) / S) / size)) hit++;
      }
      const a = hit / (S * S);
      const o = py * (size * 3 + 1) + 1 + px * 3;
      for (let c = 0; c < 3; c++) raw[o + c] = Math.round(BG[c] * (1 - a) + FG[c] * a);
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; ihdr[9] = 2; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0)),
  ]);
}

mkdirSync(out, { recursive: true });
for (const n of [180, 192, 512]) {
  writeFileSync(`${out}icon-${n}.png`, png(n));
  console.log(`icons/icon-${n}.png`);
}
