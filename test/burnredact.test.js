import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  inspectJpeg,
  scrubJpegBuffer,
  buildSampleExifSegment,
  inspectPng,
  scrubPngBuffer,
  inspectPdf,
  buildCleanRasterPdf,
  buildLeakySamplePdf,
  verifyCleanBuffer,
  scanTextForPii,
  isValidChinaId,
  isValidLuhn,
} from '../src/index.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CLI = path.resolve(__dirname, '..', 'bin', 'burnredact.js');

function makeSampleJpegWithExif() {
  const exifSeg = buildSampleExifSegment({
    make: 'Apple',
    model: 'iPhone 16 Pro',
    artist: 'Alex Chen',
    lat: 39.9042,
    lng: 116.4074,
  });
  return new Uint8Array([
    0xff, 0xd8,
    ...exifSeg,
    0xff, 0xdb, 0x00, 0x05, 0x00, 0x10, 0x10,
    0xff, 0xda, 0x00, 0x04, 0x01, 0x00, 0xaa, 0xbb,
    0xff, 0xd9,
  ]);
}

function makeSamplePngWithPrompt() {
  const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  const makeChunk = (type, dataBytes) => {
    const len = dataBytes.length;
    const out = new Uint8Array(12 + len);
    const dv = new DataView(out.buffer);
    dv.setUint32(0, len, false);
    for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
    out.set(dataBytes, 8);
    // dummy CRC (sufficient for chunk structure parsing)
    dv.setUint32(8 + len, 0x12345678, false);
    return out;
  };
  const ihdr = makeChunk('IHDR', new Uint8Array(13));
  const promptPayload = new TextEncoder().encode('parameters\0masterpiece portrait, Negative prompt: blurry, Steps: 28');
  const textChunk = makeChunk('tEXt', promptPayload);
  const idat = makeChunk('IDAT', new Uint8Array([1, 2, 3, 4]));
  const iend = makeChunk('IEND', new Uint8Array(0));
  const total = sig.length + ihdr.length + textChunk.length + idat.length + iend.length;
  const buf = new Uint8Array(total);
  let p = 0;
  for (const part of [new Uint8Array(sig), ihdr, textChunk, idat, iend]) {
    buf.set(part, p);
    p += part.length;
  }
  return buf;
}

test('JPEG EXIF parser extracts exact GPS coordinates & device identity, and lossless scrub removes 100%', () => {
  const jpeg = makeSampleJpegWithExif();
  const report = inspectJpeg(jpeg);
  assert.equal(report.format, 'jpeg');
  assert.equal(report.exif.Make, 'Apple');
  assert.equal(report.exif.Model, 'iPhone 16 Pro');
  assert.equal(report.exif.Artist, 'Alex Chen');
  assert.ok(Math.abs(report.gps.latitude - 39.9042) < 0.001);
  assert.ok(Math.abs(report.gps.longitude - 116.4074) < 0.001);
  assert.ok(report.leaks.some((l) => l.type === 'GPS Location'));

  const scrubbed = scrubJpegBuffer(jpeg);
  assert.ok(scrubbed.removedBytes > 100);
  const verify = verifyCleanBuffer(scrubbed.buffer);
  assert.equal(verify.passed, true);
  assert.equal(verify.remainingLeaks, 0);
  assert.equal(verify.report.gps, null);
});

test('PNG inspector detects hidden AI prompt tEXt chunk and lossless scrub removes it', () => {
  const png = makeSamplePngWithPrompt();
  const report = inspectPng(png);
  assert.equal(report.format, 'png');
  assert.ok(report.leaks.some((l) => l.type.includes('Hidden AI Prompt')));

  const scrubbed = scrubPngBuffer(png);
  assert.equal(scrubbed.removedChunks, 1);
  const verify = verifyCleanBuffer(scrubbed.buffer);
  assert.equal(verify.passed, true);
  assert.equal(verify.remainingLeaks, 0);
});

test('PII scanner validates real China 18-digit ID mod-11 checksum and Luhn card checksum', () => {
  assert.equal(isValidChinaId('11010519900307451X'), true);
  assert.equal(isValidChinaId('110105199003074518'), false);
  assert.equal(isValidLuhn('4532015112830366'), true);
  assert.equal(isValidLuhn('4532015112830367'), false);

  const hits = scanTextForPii(
    'Contact 13800138000 / alex@test.io / ID 11010519900307451X / Key sk-live-9f8e7d6c5b4a3210fedcba987654'
  );
  const types = new Set(hits.map((h) => h.type));
  assert.ok(types.has('Phone Number'));
  assert.ok(types.has('Email Address'));
  assert.ok(types.has('China Resident ID'));
  assert.ok(types.has('API Key / Secret'));
});

test('PDF forensic inspector catches fake black-box redaction & clean rasterized PDF passes verification', () => {
  const leakyPdf = buildLeakySamplePdf();
  const before = inspectPdf(leakyPdf);
  assert.equal(before.fakeRedactionRisk, true);
  assert.equal(before.metadata.Author, 'Alex Chen - MacBookPro');
  assert.ok(before.piiFindings.length >= 4);

  // Build clean rasterized PDF with a clean JPEG page
  const cleanJpeg = scrubJpegBuffer(makeSampleJpegWithExif()).buffer;
  const burnedPdf = buildCleanRasterPdf([{ jpegBytes: cleanJpeg, widthPx: 1200, heightPx: 1600, widthPt: 595, heightPt: 842 }]);
  const verify = verifyCleanBuffer(burnedPdf);
  assert.equal(verify.passed, true);
  assert.equal(verify.report.hasTextLayer, false);
  assert.equal(verify.report.fakeRedactionRisk, false);
  assert.equal(verify.remainingLeaks, 0);
});

test('CLI inspect --fail-on-leak, scrub, and verify work end-to-end', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'burnredact-cli-'));
  try {
    const jpg = path.join(tmp, 'photo.jpg');
    const clean = path.join(tmp, 'photo.clean.jpg');
    fs.writeFileSync(jpg, makeSampleJpegWithExif());

    let failedOnLeak = false;
    try {
      execFileSync(process.execPath, [CLI, 'inspect', jpg, '--fail-on-leak'], { encoding: 'utf8' });
    } catch (e) {
      failedOnLeak = e.status === 1;
    }
    assert.equal(failedOnLeak, true);

    const scrubRes = JSON.parse(
      execFileSync(process.execPath, [CLI, 'scrub', jpg, '-o', clean, '--json'], { encoding: 'utf8' })
    );
    assert.equal(scrubRes.verifiedClean, true);
    assert.equal(scrubRes.leaksAfter, 0);

    const verRes = JSON.parse(
      execFileSync(process.execPath, [CLI, 'verify', clean, '--json'], { encoding: 'utf8' })
    );
    assert.equal(verRes.passed, true);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
