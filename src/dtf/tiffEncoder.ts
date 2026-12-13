/**
 * Pure binary Little-Endian Baseline + Extended TIFF 6.0 encoder.
 * Zero DOM/Canvas dependencies in `encodeImageDataToTiffBytes` so it runs cleanly
 * in both browser main thread, Web Workers, and Node unit tests.
 *
 * Supports:
 * - SamplesPerPixel = 4 (RGBA with ExtraSamples = [2] Unassociated Alpha)
 * - SamplesPerPixel = 5 (RGBA + Spot White mask with ExtraSamples = [2, 0]
 *   and Photoshop ImageResources tag 34377 / 8BIM 0x03EE channel names)
 * - PackBits compression (Compression = 32773), 1 row per strip
 * - XResolution / YResolution / ResolutionUnit = 2 (Inches)
 */

const TIFF_TYPE_BYTE = 1;
const TIFF_TYPE_ASCII = 2;
const TIFF_TYPE_SHORT = 3;
const TIFF_TYPE_LONG = 4;
const TIFF_TYPE_RATIONAL = 5;

const TAG_NEW_SUBFILE_TYPE = 254;
const TAG_IMAGE_WIDTH = 256;
const TAG_IMAGE_LENGTH = 257;
const TAG_BITS_PER_SAMPLE = 258;
const TAG_COMPRESSION = 259;
const TAG_PHOTOMETRIC_INTERPRETATION = 262;
const TAG_STRIP_OFFSETS = 273;
const TAG_SAMPLES_PER_PIXEL = 277;
const TAG_ROWS_PER_STRIP = 278;
const TAG_STRIP_BYTE_COUNTS = 279;
const TAG_X_RESOLUTION = 282;
const TAG_Y_RESOLUTION = 283;
const TAG_PLANAR_CONFIGURATION = 284;
const TAG_RESOLUTION_UNIT = 296;
const TAG_SOFTWARE = 305;
const TAG_EXTRA_SAMPLES = 338;
const TAG_IMAGE_RESOURCES = 34377;

const COMPRESSION_PACKBITS = 32773;
const PHOTOMETRIC_RGB = 2;
const PLANAR_CHUNKY = 1;
const RESOLUTION_UNIT_INCH = 2;
const EXTRA_SAMPLE_UNASSOCIATED_ALPHA = 2;
const EXTRA_SAMPLE_UNSPECIFIED = 0;

interface TiffIfdEntry {
  tag: number;
  type: number;
  count: number;
  inlineValue?: number;
  dataBytes?: Uint8Array;
}

function writeUint16LE(buf: Uint8Array, offset: number, value: number): void {
  buf[offset] = value & 0xff;
  buf[offset + 1] = (value >>> 8) & 0xff;
}

function writeUint32LE(buf: Uint8Array, offset: number, value: number): void {
  buf[offset] = value & 0xff;
  buf[offset + 1] = (value >>> 8) & 0xff;
  buf[offset + 2] = (value >>> 16) & 0xff;
  buf[offset + 3] = (value >>> 24) & 0xff;
}

function uint16ArrayToBytesLE(values: number[]): Uint8Array {
  const out = new Uint8Array(values.length * 2);
  for (let i = 0; i < values.length; i++) {
    writeUint16LE(out, i * 2, values[i]);
  }
  return out;
}

function uint32ArrayToBytesLE(values: number[]): Uint8Array {
  const out = new Uint8Array(values.length * 4);
  for (let i = 0; i < values.length; i++) {
    writeUint32LE(out, i * 4, values[i]);
  }
  return out;
}

function asciiToNullTerminatedBytes(text: string): Uint8Array {
  const out = new Uint8Array(text.length + 1);
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    out[i] = code >= 0x20 && code <= 0x7e ? code : 0x5f;
  }
  out[text.length] = 0;
  return out;
}

function sanitizeSpotChannelName(name: string | undefined): string {
  const trimmed = (name ?? 'W1').trim();
  if (!trimmed) return 'W1';
  let ascii = '';
  for (let i = 0; i < trimmed.length && ascii.length < 64; i++) {
    const code = trimmed.charCodeAt(i);
    if (code >= 0x20 && code <= 0x7e) {
      ascii += trimmed[i];
    }
  }
  return ascii || 'W1';
}

function encodePascalString(text: string): Uint8Array {
  const len = Math.min(255, text.length);
  const out = new Uint8Array(1 + len);
  out[0] = len;
  for (let i = 0; i < len; i++) {
    const code = text.charCodeAt(i);
    out[1 + i] = code >= 0x20 && code <= 0x7e ? code : 0x5f;
  }
  return out;
}

/**
 * Builds Photoshop TIFF Tag 34377 (ImageResources) containing an 8BIM resource
 * 0x03EE (Alpha Channel Names) with Pascal strings for Transparency + Spot channel.
 * Photoshop Image Resource blocks are always big-endian regardless of TIFF byte order.
 */
function buildPhotoshopSpotImageResources(spotChannelName: string): Uint8Array {
  const alphaPascal = encodePascalString('Transparency');
  const spotPascal = encodePascalString(sanitizeSpotChannelName(spotChannelName));
  const payloadLen = alphaPascal.length + spotPascal.length;
  const paddedPayloadLen = payloadLen + (payloadLen % 2);

  // Header: '8BIM' (4) + resourceId 0x03EE (2) + empty Pascal name padded (2) + uint32BE size (4)
  const block = new Uint8Array(12 + paddedPayloadLen);
  block[0] = 0x38; // '8'
  block[1] = 0x42; // 'B'
  block[2] = 0x49; // 'I'
  block[3] = 0x4d; // 'M'
  block[4] = 0x03;
  block[5] = 0xee;
  block[6] = 0x00; // Empty Pascal string length
  block[7] = 0x00; // Even-byte padding for resource name
  block[8] = (payloadLen >>> 24) & 0xff;
  block[9] = (payloadLen >>> 16) & 0xff;
  block[10] = (payloadLen >>> 8) & 0xff;
  block[11] = payloadLen & 0xff;

  block.set(alphaPascal, 12);
  block.set(spotPascal, 12 + alphaPascal.length);
  return block;
}

/**
 * Encodes one uncompressed scanline with TIFF PackBits (Compression = 32773).
 * Returns the number of bytes written to `out`.
 */
export function packBitsEncodeRow(
  src: Uint8Array,
  srcLen: number,
  out: Uint8Array
): number {
  let i = 0;
  let outPos = 0;

  while (i < srcLen) {
    // Measure run of identical bytes starting at i (max 128)
    const first = src[i];
    let runLen = 1;
    const maxRun = Math.min(128, srcLen - i);
    while (runLen < maxRun && src[i + runLen] === first) {
      runLen++;
    }

    if (runLen >= 2) {
      // Signed byte -(runLen - 1) encoded as uint8 (257 - runLen)
      out[outPos++] = (257 - runLen) & 0xff;
      out[outPos++] = first;
      i += runLen;
      continue;
    }

    // Collect literal sequence until a beneficial repeat run (>= 3, or >= 2 at row end)
    let litLen = 1;
    const maxLit = Math.min(128, srcLen - i);
    while (litLen < maxLit) {
      const curIdx = i + litLen;
      const cur = src[curIdx];
      let nextRun = 1;
      const rem = Math.min(3, srcLen - curIdx);
      while (nextRun < rem && src[curIdx + nextRun] === cur) {
        nextRun++;
      }
      if (nextRun >= 3 || (nextRun === 2 && curIdx + 2 === srcLen)) {
        break;
      }
      litLen++;
    }

    out[outPos++] = litLen - 1;
    for (let k = 0; k < litLen; k++) {
      out[outPos++] = src[i + k];
    }
    i += litLen;
  }

  return outPos;
}

function toRationalDpi(dpi: number | undefined): [number, number] {
  const safeDpi = typeof dpi === 'number' && Number.isFinite(dpi) && dpi > 0 ? dpi : 300;
  if (Number.isInteger(safeDpi)) {
    return [safeDpi, 1];
  }
  return [Math.round(safeDpi * 1000), 1000];
}

export function encodeImageDataToTiffBytes(params: {
  rgba: Uint8ClampedArray | Uint8Array;
  width: number;
  height: number;
  spotWhiteMask?: Uint8Array;
  dpi?: number;
  spotChannelName?: string;
}): Uint8Array {
  const { rgba, width, height, spotWhiteMask, dpi = 300, spotChannelName } = params;

  if (!Number.isInteger(width) || width <= 0 || !Number.isInteger(height) || height <= 0) {
    throw new Error(`Invalid TIFF image dimensions: ${width}x${height}`);
  }

  const pixelCount = width * height;
  if (rgba.length < pixelCount * 4) {
    throw new Error(
      `RGBA buffer too small for ${width}x${height} image (expected ${pixelCount * 4} bytes, got ${rgba.length})`
    );
  }
  if (spotWhiteMask && spotWhiteMask.length < pixelCount) {
    throw new Error(
      `Spot white mask too small for ${width}x${height} image (expected ${pixelCount} bytes, got ${spotWhiteMask.length})`
    );
  }

  const hasSpot = Boolean(spotWhiteMask);
  const samplesPerPixel = hasSpot ? 5 : 4;
  const rowsPerStrip = 1;
  const numStrips = height;
  const rowByteLen = width * samplesPerPixel;

  const rowBuffer = new Uint8Array(rowByteLen);
  const scratchOut = new Uint8Array(rowByteLen + Math.ceil(rowByteLen / 128) + 8);

  const strips: Uint8Array[] = new Array(numStrips);
  const stripByteCounts = new Array<number>(numStrips);

  for (let y = 0; y < height; y++) {
    const srcRowStart = y * width;
    if (hasSpot && spotWhiteMask) {
      for (let x = 0; x < width; x++) {
        const px = srcRowStart + x;
        const rgbaOffset = px * 4;
        const dstOffset = x * 5;
        rowBuffer[dstOffset] = rgba[rgbaOffset];
        rowBuffer[dstOffset + 1] = rgba[rgbaOffset + 1];
        rowBuffer[dstOffset + 2] = rgba[rgbaOffset + 2];
        rowBuffer[dstOffset + 3] = rgba[rgbaOffset + 3];
        rowBuffer[dstOffset + 4] = spotWhiteMask[px];
      }
    } else {
      for (let x = 0; x < width; x++) {
        const px = srcRowStart + x;
        const rgbaOffset = px * 4;
        const dstOffset = x * 4;
        rowBuffer[dstOffset] = rgba[rgbaOffset];
        rowBuffer[dstOffset + 1] = rgba[rgbaOffset + 1];
        rowBuffer[dstOffset + 2] = rgba[rgbaOffset + 2];
        rowBuffer[dstOffset + 3] = rgba[rgbaOffset + 3];
      }
    }

    const compressedLen = packBitsEncodeRow(rowBuffer, rowByteLen, scratchOut);
    strips[y] = scratchOut.slice(0, compressedLen);
    stripByteCounts[y] = compressedLen;
  }

  const [dpiNum, dpiDen] = toRationalDpi(dpi);
  const bitsPerSampleBytes = uint16ArrayToBytesLE(
    hasSpot ? [8, 8, 8, 8, 8] : [8, 8, 8, 8]
  );
  const xResBytes = uint32ArrayToBytesLE([dpiNum, dpiDen]);
  const yResBytes = uint32ArrayToBytesLE([dpiNum, dpiDen]);
  const softwareBytes = asciiToNullTerminatedBytes('EZ DTF Studio');
  const stripByteCountsBytes =
    numStrips > 1 ? uint32ArrayToBytesLE(stripByteCounts) : undefined;

  // ExtraSamples fits inline in 4 bytes for both count=1 ([2]) and count=2 ([2, 0])
  const extraSamplesInline = hasSpot
    ? EXTRA_SAMPLE_UNASSOCIATED_ALPHA | (EXTRA_SAMPLE_UNSPECIFIED << 16)
    : EXTRA_SAMPLE_UNASSOCIATED_ALPHA;

  const entries: TiffIfdEntry[] = [
    { tag: TAG_NEW_SUBFILE_TYPE, type: TIFF_TYPE_LONG, count: 1, inlineValue: 0 },
    { tag: TAG_IMAGE_WIDTH, type: TIFF_TYPE_LONG, count: 1, inlineValue: width },
    { tag: TAG_IMAGE_LENGTH, type: TIFF_TYPE_LONG, count: 1, inlineValue: height },
    {
      tag: TAG_BITS_PER_SAMPLE,
      type: TIFF_TYPE_SHORT,
      count: samplesPerPixel,
      dataBytes: bitsPerSampleBytes,
    },
    { tag: TAG_COMPRESSION, type: TIFF_TYPE_SHORT, count: 1, inlineValue: COMPRESSION_PACKBITS },
    {
      tag: TAG_PHOTOMETRIC_INTERPRETATION,
      type: TIFF_TYPE_SHORT,
      count: 1,
      inlineValue: PHOTOMETRIC_RGB,
    },
    {
      tag: TAG_STRIP_OFFSETS,
      type: TIFF_TYPE_LONG,
      count: numStrips,
      inlineValue: 0,
      dataBytes: numStrips > 1 ? new Uint8Array(numStrips * 4) : undefined,
    },
    { tag: TAG_SAMPLES_PER_PIXEL, type: TIFF_TYPE_SHORT, count: 1, inlineValue: samplesPerPixel },
    { tag: TAG_ROWS_PER_STRIP, type: TIFF_TYPE_LONG, count: 1, inlineValue: rowsPerStrip },
    {
      tag: TAG_STRIP_BYTE_COUNTS,
      type: TIFF_TYPE_LONG,
      count: numStrips,
      inlineValue: numStrips === 1 ? stripByteCounts[0] : undefined,
      dataBytes: stripByteCountsBytes,
    },
    { tag: TAG_X_RESOLUTION, type: TIFF_TYPE_RATIONAL, count: 1, dataBytes: xResBytes },
    { tag: TAG_Y_RESOLUTION, type: TIFF_TYPE_RATIONAL, count: 1, dataBytes: yResBytes },
    { tag: TAG_PLANAR_CONFIGURATION, type: TIFF_TYPE_SHORT, count: 1, inlineValue: PLANAR_CHUNKY },
    { tag: TAG_RESOLUTION_UNIT, type: TIFF_TYPE_SHORT, count: 1, inlineValue: RESOLUTION_UNIT_INCH },
    {
      tag: TAG_SOFTWARE,
      type: TIFF_TYPE_ASCII,
      count: softwareBytes.length,
      dataBytes: softwareBytes,
    },
    {
      tag: TAG_EXTRA_SAMPLES,
      type: TIFF_TYPE_SHORT,
      count: hasSpot ? 2 : 1,
      inlineValue: extraSamplesInline,
    },
  ];

  if (hasSpot) {
    const imageResourcesBytes = buildPhotoshopSpotImageResources(spotChannelName ?? 'W1');
    entries.push({
      tag: TAG_IMAGE_RESOURCES,
      type: TIFF_TYPE_BYTE,
      count: imageResourcesBytes.length,
      dataBytes: imageResourcesBytes,
    });
  }

  // TIFF 6.0 requires IFD entries to be sorted strictly ascending by tag ID
  entries.sort((a, b) => a.tag - b.tag);

  const ifdOffset = 8;
  const ifdSize = 2 + entries.length * 12 + 4;
  let cursor = (ifdOffset + ifdSize + 1) & ~1;

  // Assign offsets for out-of-line tag values
  const valueOffsets = new Map<number, number>();
  let stripOffsetsEntry: TiffIfdEntry | undefined;
  for (const entry of entries) {
    if (entry.tag === TAG_STRIP_OFFSETS) {
      stripOffsetsEntry = entry;
    }
    if (entry.dataBytes && entry.dataBytes.length > 4) {
      cursor = (cursor + 1) & ~1;
      valueOffsets.set(entry.tag, cursor);
      cursor += entry.dataBytes.length;
    }
  }

  // Assign word-aligned offsets for each compressed strip
  const stripOffsets = new Array<number>(numStrips);
  for (let y = 0; y < numStrips; y++) {
    cursor = (cursor + 1) & ~1;
    stripOffsets[y] = cursor;
    cursor += strips[y].length;
  }

  if (stripOffsetsEntry) {
    if (numStrips === 1) {
      stripOffsetsEntry.inlineValue = stripOffsets[0];
    } else {
      stripOffsetsEntry.dataBytes = uint32ArrayToBytesLE(stripOffsets);
    }
  }

  const totalSize = cursor;
  const out = new Uint8Array(totalSize);

  // TIFF Header: Little-endian ('II'), magic 42, IFD0 offset = 8
  out[0] = 0x49;
  out[1] = 0x49;
  writeUint16LE(out, 2, 42);
  writeUint32LE(out, 4, ifdOffset);

  // IFD0 entry count
  writeUint16LE(out, ifdOffset, entries.length);

  // Write IFD0 entries + out-of-line data blocks
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    const pos = ifdOffset + 2 + i * 12;
    writeUint16LE(out, pos, entry.tag);
    writeUint16LE(out, pos + 2, entry.type);
    writeUint32LE(out, pos + 4, entry.count);

    if (entry.dataBytes && entry.dataBytes.length > 4) {
      const dataOffset = valueOffsets.get(entry.tag)!;
      writeUint32LE(out, pos + 8, dataOffset);
      out.set(entry.dataBytes, dataOffset);
    } else if (entry.dataBytes) {
      out.set(entry.dataBytes, pos + 8);
    } else {
      writeUint32LE(out, pos + 8, entry.inlineValue ?? 0);
    }
  }

  // Next IFD offset = 0 (single-page TIFF)
  writeUint32LE(out, ifdOffset + 2 + entries.length * 12, 0);

  // Write compressed strip payloads
  for (let y = 0; y < numStrips; y++) {
    out.set(strips[y], stripOffsets[y]);
  }

  return out;
}

export function encodeCanvasToTiffBlob(params: {
  compositeCanvas: HTMLCanvasElement;
  spotWhiteMask?: Uint8Array;
  dpi?: number;
  spotChannelName?: string;
}): Blob {
  const { compositeCanvas, spotWhiteMask, dpi = 300, spotChannelName } = params;
  const width = compositeCanvas.width;
  const height = compositeCanvas.height;
  if (width <= 0 || height <= 0) {
    throw new Error('Cannot encode empty canvas to TIFF.');
  }

  const ctx =
    compositeCanvas.getContext('2d', { willReadFrequently: true }) ??
    compositeCanvas.getContext('2d');
  if (!ctx) {
    throw new Error('Could not acquire 2D canvas context for TIFF export.');
  }

  const imageData = ctx.getImageData(0, 0, width, height);
  const bytes = encodeImageDataToTiffBytes({
    rgba: imageData.data,
    width,
    height,
    spotWhiteMask,
    dpi,
    spotChannelName,
  });

  return new Blob([bytes.buffer as ArrayBuffer], { type: 'image/tiff' });
}
