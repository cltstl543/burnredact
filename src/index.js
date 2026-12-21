import { isJpeg, inspectJpeg, scrubJpegBuffer, buildSampleExifSegment } from './jpeg-exif.js';
import { isPng, inspectPng, scrubPngBuffer } from './png-chunks.js';
import { isPdf, inspectPdf } from './pdf-inspector.js';
import { buildCleanRasterPdf, buildLeakySamplePdf } from './pdf-builder.js';
import { scanTextForPii, isValidChinaId, isValidLuhn, maskValue } from './pii-scanner.js';

export {
  isJpeg,
  inspectJpeg,
  scrubJpegBuffer,
  buildSampleExifSegment,
  isPng,
  inspectPng,
  scrubPngBuffer,
  isPdf,
  inspectPdf,
  buildCleanRasterPdf,
  buildLeakySamplePdf,
  scanTextForPii,
  isValidChinaId,
  isValidLuhn,
  maskValue,
};

export function inspectBuffer(buf, options = {}) {
  if (isJpeg(buf)) return inspectJpeg(buf);
  if (isPng(buf)) return inspectPng(buf);
  if (isPdf(buf)) return inspectPdf(buf, options);
  return { format: 'unsupported', leaks: [] };
}

export function scrubBuffer(buf) {
  if (isJpeg(buf)) return { format: 'jpeg', ...scrubJpegBuffer(buf) };
  if (isPng(buf)) return { format: 'png', ...scrubPngBuffer(buf) };
  throw new Error(
    'CLI lossless scrub supports JPEG & PNG directly. For true irreversible PDF burn-in redaction, use the offline BurnRedact Web Studio.'
  );
}

export function verifyCleanBuffer(buf, options = {}) {
  const report = inspectBuffer(buf, options);
  const passed =
    report.format !== 'unsupported' &&
    report.leaks.length === 0 &&
    (report.format !== 'pdf' || !report.hasTextLayer);
  return {
    passed,
    format: report.format,
    remainingLeaks: report.leaks.length,
    report,
  };
}
