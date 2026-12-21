/**
 * BurnRedact — Zero-Dependency Binary PNG Chunk Inspector & Lossless Scrubber
 *
 * Detects hidden PNG text/EXIF chunks including Stable Diffusion / ComfyUI /
 * Midjourney AI generation prompts embedded inside `tEXt` / `iTXt` / `zTXt` chunks!
 */

const PNG_SIG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

// Critical & color-space chunks required to render pixels faithfully
const KEEP_CHUNKS = new Set([
  'IHDR',
  'PLTE',
  'IDAT',
  'IEND',
  'tRNS',
  'gAMA',
  'cHRM',
  'sRGB',
  'iCCP',
  'sBIT',
  'bKGD',
  'pHYs',
]);

const PRIVACY_CHUNKS = new Set(['tEXt', 'iTXt', 'zTXt', 'eXIf', 'tIME']);

function toU8(input) {
  return input instanceof Uint8Array ? input : new Uint8Array(input);
}

export function isPng(input) {
  const b = toU8(input);
  if (b.length < 8) return false;
  for (let i = 0; i < 8; i++) {
    if (b[i] !== PNG_SIG[i]) return false;
  }
  return true;
}

function readU32BE(b, o) {
  return ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
}

export function inspectPng(input) {
  const bytes = toU8(input);
  if (!isPng(bytes)) {
    return { format: 'unknown', metadataBytes: 0, chunks: [], textEntries: [], leaks: [] };
  }

  let offset = 8;
  let metadataBytes = 0;
  const chunks = [];
  const textEntries = [];
  const leaks = [];
  const decoder = new TextDecoder('utf-8', { fatal: false });

  while (offset + 12 <= bytes.length) {
    const len = readU32BE(bytes, offset);
    const type = String.fromCharCode(
      bytes[offset + 4],
      bytes[offset + 5],
      bytes[offset + 6],
      bytes[offset + 7]
    );
    const dataStart = offset + 8;
    const chunkEnd = dataStart + len + 4; // +4 CRC
    if (chunkEnd > bytes.length) break;

    chunks.push({ type, length: len });

    if (PRIVACY_CHUNKS.has(type)) {
      metadataBytes += len + 12;
      const data = bytes.subarray(dataStart, dataStart + len);

      if (type === 'tEXt' || type === 'iTXt') {
        const nul = data.indexOf(0);
        const key = nul > 0 ? decoder.decode(data.subarray(0, nul)) : type;
        const valBytes = nul > 0 ? data.subarray(nul + 1) : data;
        const val = decoder.decode(valBytes).replace(/\0+/g, ' ').trim();
        textEntries.push({ chunk: type, key, value: val });

        const isAiPrompt = /prompt|workflow|parameters|negative prompt|steps:|sampler:/i.test(
          `${key} ${val}`
        );
        leaks.push({
          severity: isAiPrompt ? 'high' : 'medium',
          type: isAiPrompt ? `Hidden AI Prompt (${key})` : `PNG Text Chunk (${key})`,
          detail: val.slice(0, 140),
        });
      } else if (type === 'eXIf') {
        leaks.push({
          severity: 'high',
          type: 'Embedded PNG EXIF Chunk',
          detail: `${len} bytes of raw EXIF camera/location metadata`,
        });
      } else if (type === 'tIME') {
        leaks.push({
          severity: 'low',
          type: 'PNG Modification Timestamp',
          detail: 'Embedded file modification date/time',
        });
      } else if (type === 'zTXt') {
        const nul = data.indexOf(0);
        const key = nul > 0 ? decoder.decode(data.subarray(0, nul)) : 'zTXt';
        leaks.push({
          severity: 'medium',
          type: `Compressed PNG Text (${key})`,
          detail: `${len} bytes of compressed metadata`,
        });
      }
    }

    offset = chunkEnd;
    if (type === 'IEND') break;
  }

  return {
    format: 'png',
    metadataBytes,
    chunks,
    textEntries,
    leaks,
  };
}

/**
 * Losslessly removes all metadata/text/EXIF/tIME chunks from a PNG
 * without touching pixel IDAT streams!
 */
export function scrubPngBuffer(input) {
  const bytes = toU8(input);
  if (!isPng(bytes)) {
    throw new Error('Input is not a valid PNG file');
  }

  const parts = [bytes.subarray(0, 8)];
  let offset = 8;
  let removedBytes = 0;
  let removedChunks = 0;

  while (offset + 12 <= bytes.length) {
    const len = readU32BE(bytes, offset);
    const type = String.fromCharCode(
      bytes[offset + 4],
      bytes[offset + 5],
      bytes[offset + 6],
      bytes[offset + 7]
    );
    const chunkEnd = offset + 12 + len;
    if (chunkEnd > bytes.length) break;

    if (KEEP_CHUNKS.has(type)) {
      parts.push(bytes.subarray(offset, chunkEnd));
    } else {
      removedBytes += chunkEnd - offset;
      removedChunks += 1;
    }

    offset = chunkEnd;
    if (type === 'IEND') break;
  }

  const totalLen = parts.reduce((s, p) => s + p.length, 0);
  const out = new Uint8Array(totalLen);
  let pos = 0;
  for (const p of parts) {
    out.set(p, pos);
    pos += p.length;
  }
  return { buffer: out, removedBytes, removedChunks };
}
