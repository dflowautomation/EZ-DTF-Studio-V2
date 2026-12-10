/**
 * Embeds a spec-compliant PNG `pHYs` chunk specifying exact physical DPI
 * (300 DPI = 11811 pixels per meter) so RIP software, Photoshop, Illustrator,
 * and print shops open the PNG at exact actual print size.
 */

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function writeUint32BE(target: Uint8Array, offset: number, value: number): void {
  target[offset] = (value >>> 24) & 0xff;
  target[offset + 1] = (value >>> 16) & 0xff;
  target[offset + 2] = (value >>> 8) & 0xff;
  target[offset + 3] = value & 0xff;
}

function readUint32BE(src: Uint8Array, offset: number): number {
  return (
    ((src[offset] << 24) |
      (src[offset + 1] << 16) |
      (src[offset + 2] << 8) |
      src[offset + 3]) >>>
    0
  );
}

function createPhysChunk(dpi: number): Uint8Array {
  const safeDpi = Number.isFinite(dpi) && dpi > 0 ? dpi : 300;
  const ppm = Math.round(safeDpi / 0.0254); // 300 DPI -> 11811 pixels/meter
  const chunk = new Uint8Array(4 + 4 + 9 + 4);
  writeUint32BE(chunk, 0, 9); // Data length = 9 bytes
  // Chunk type: 'pHYs'
  chunk[4] = 0x70;
  chunk[5] = 0x48;
  chunk[6] = 0x59;
  chunk[7] = 0x73;
  // Data: X ppm, Y ppm, unit = 1 (meters)
  writeUint32BE(chunk, 8, ppm);
  writeUint32BE(chunk, 12, ppm);
  chunk[16] = 1;
  // CRC over type + data (bytes 4..16)
  const crc = crc32(chunk.subarray(4, 17));
  writeUint32BE(chunk, 17, crc);
  return chunk;
}

export function injectPngDpi(pngBuffer: ArrayBuffer, dpi = 300): Blob {
  const src = new Uint8Array(pngBuffer);
  // Verify full 8-byte PNG signature
  if (
    src.length < 33 ||
    src[0] !== 0x89 ||
    src[1] !== 0x50 ||
    src[2] !== 0x4e ||
    src[3] !== 0x47 ||
    src[4] !== 0x0d ||
    src[5] !== 0x0a ||
    src[6] !== 0x1a ||
    src[7] !== 0x0a
  ) {
    return new Blob([src], { type: 'image/png' });
  }

  const physChunk = createPhysChunk(dpi);
  const parts: Uint8Array[] = [];
  parts.push(src.subarray(0, 8)); // PNG signature

  let offset = 8;
  let inserted = false;

  while (offset + 12 <= src.length) {
    const length = readUint32BE(src, offset);
    const totalChunkLen = 12 + length;
    if (offset + totalChunkLen > src.length) {
      parts.push(src.subarray(offset));
      break;
    }

    const type =
      String.fromCharCode(src[offset + 4]) +
      String.fromCharCode(src[offset + 5]) +
      String.fromCharCode(src[offset + 6]) +
      String.fromCharCode(src[offset + 7]);

    if (type === 'pHYs') {
      // Strip existing pHYs so our 300 DPI chunk is authoritative
      offset += totalChunkLen;
      continue;
    }

    parts.push(src.subarray(offset, offset + totalChunkLen));

    if (type === 'IHDR' && !inserted) {
      parts.push(physChunk);
      inserted = true;
    }

    offset += totalChunkLen;
  }

  if (!inserted) {
    return new Blob([src], { type: 'image/png' });
  }

  const totalLen = parts.reduce((acc, p) => acc + p.length, 0);
  const out = new Uint8Array(totalLen);
  let cursor = 0;
  for (const p of parts) {
    out.set(p, cursor);
    cursor += p.length;
  }

  return new Blob([out], { type: 'image/png' });
}

export async function canvasToPngBlobAtDpi(
  canvas: HTMLCanvasElement,
  dpi = 300
): Promise<Blob> {
  const rawBlob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('Failed to encode PNG canvas'));
    }, 'image/png');
  });
  const buffer = await rawBlob.arrayBuffer();
  return injectPngDpi(buffer, dpi);
}
