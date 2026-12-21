/**
 * BurnRedact — Zero-Dependency Binary PDF Forensic Inspector
 *
 * Works identically in Node.js and browsers. Inspects:
 * - /Info dictionary metadata (/Author, /Creator, /Producer, /Title, /CreationDate, /ModDate)
 * - Embedded XMP XML streams (<x:xmpmeta>)
 * - Hidden annotations (/Annots) & form fields (/AcroForm)
 * - Recoverable text objects & "Fake Redaction" black-box overlays over live text
 * - PII & Secret hits via scanTextForPii()
 */

import { scanTextForPii } from './pii-scanner.js';

function toU8(input) {
  return input instanceof Uint8Array ? input : new Uint8Array(input);
}

export function isPdf(input) {
  const b = toU8(input);
  return b.length > 5 && b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46 && b[4] === 0x2d; // %PDF-
}

function decodePdfLiteral(raw) {
  return raw
    .replace(/\\n/g, '\n')
    .replace(/\\r/g, '\r')
    .replace(/\\t/g, '\t')
    .replace(/\\\(/g, '(')
    .replace(/\\\)/g, ')')
    .replace(/\\\\/g, '\\');
}

function decodePdfHex(hex) {
  const clean = hex.replace(/\s+/g, '');
  if (clean.length < 2) return '';
  // UTF-16BE BOM FEFF
  if (clean.toUpperCase().startsWith('FEFF')) {
    let out = '';
    for (let i = 4; i + 4 <= clean.length; i += 4) {
      out += String.fromCharCode(parseInt(clean.slice(i, i + 4), 16));
    }
    return out;
  }
  let out = '';
  for (let i = 0; i + 2 <= clean.length; i += 2) {
    out += String.fromCharCode(parseInt(clean.slice(i, i + 2), 16));
  }
  return out;
}

function extractPdfInfoField(latinText, key) {
  // Literal string: /Author (John Doe)
  const litRe = new RegExp(`/${key}\\s*\\(((?:\\\\.|[^\\\\)])*)\\)`);
  const litMatch = latinText.match(litRe);
  if (litMatch && litMatch[1].trim()) {
    return decodePdfLiteral(litMatch[1]).trim();
  }
  // Hex string: /Author <FEFF...>
  const hexRe = new RegExp(`/${key}\\s*<([0-9A-Fa-f\\s]+)>`);
  const hexMatch = latinText.match(hexRe);
  if (hexMatch && hexMatch[1].trim()) {
    return decodePdfHex(hexMatch[1]).trim();
  }
  return null;
}

function extractReadableTextFromPdf(latinText) {
  const chunks = [];
  // Match text operators `(literal) Tj` and `[(a) -10 (b)] TJ`
  const tjRe = /\(((?:\\.|[^\\)]){2,})\)\s*Tj/g;
  let m;
  while ((m = tjRe.exec(latinText)) !== null) {
    chunks.push(decodePdfLiteral(m[1]));
  }
  const tjArrRe = /\[([^\]]+)\]\s*TJ/g;
  while ((m = tjArrRe.exec(latinText)) !== null) {
    const inner = m[1];
    const partRe = /\(((?:\\.|[^\\)])+)\)/g;
    let p;
    const joined = [];
    while ((p = partRe.exec(inner)) !== null) {
      joined.push(decodePdfLiteral(p[1]));
    }
    if (joined.length) chunks.push(joined.join(''));
  }
  return chunks.join('\n');
}

export function inspectPdf(input, options = {}) {
  const bytes = toU8(input);
  if (!isPdf(bytes)) {
    return {
      format: 'unknown',
      metadata: {},
      hasXmp: false,
      hasAnnotations: false,
      hasForms: false,
      hasTextLayer: false,
      fakeRedactionRisk: false,
      extractedText: '',
      piiFindings: [],
      leaks: [],
    };
  }

  // Decode bytes as ISO-8859-1 (1:1 byte-to-char mapping safe for binary PDF inspection)
  let latinText = '';
  const chunkSize = 32768;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    latinText += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }

  const infoKeys = ['Author', 'Creator', 'Producer', 'Title', 'Subject', 'Keywords', 'CreationDate', 'ModDate'];
  const metadata = {};
  for (const key of infoKeys) {
    const val = extractPdfInfoField(latinText, key);
    if (val) metadata[key] = val;
  }

  const xmpMatch = latinText.match(/<x:xmpmeta[\s\S]*?<\/x:xmpmeta>/i);
  const hasXmp = Boolean(xmpMatch);
  const hasAnnotations = /\/Annots\s*\[/.test(latinText) || /\/Subtype\s*\/(Text|FreeText|Redact|Highlight|Square)/.test(latinText);
  const hasForms = /\/AcroForm\b/.test(latinText);
  const hasFontObjects = /\/Type\s*\/Font\b/.test(latinText) || /\/BaseFont\b/.test(latinText);

  const extractedText = options.extraText
    ? `${extractReadableTextFromPdf(latinText)}\n${options.extraText}`.trim()
    : extractReadableTextFromPdf(latinText);
  const hasTextLayer = hasFontObjects || extractedText.length > 0;

  // Detect dark filled rectangle overlays coexisting with live selectable text ("fake redaction")
  const hasDarkRectOverlay =
    /(?:0(?:\.0+)?\s+0(?:\.0+)?\s+0(?:\.0+)?\s+rg|0(?:\.0+)?\s+g)[\s\S]{0,120}\bre\s+f\*?\b/.test(latinText) ||
    /\/Subtype\s*\/Square/.test(latinText);
  const fakeRedactionRisk = hasTextLayer && hasDarkRectOverlay;

  const piiFindings = scanTextForPii(extractedText, { customTerms: options.customTerms });
  const leaks = [];

  if (fakeRedactionRisk) {
    leaks.push({
      severity: 'critical',
      type: 'Fake Black-Box Redaction Detected',
      detail: 'Dark overlay rectangles coexist with a live selectable text layer — hidden text can still be copied!',
    });
  }
  for (const hit of piiFindings) {
    leaks.push({
      severity: hit.severity,
      type: `Recoverable PII (${hit.type})`,
      detail: `Found "${hit.masked}" inside selectable PDF text stream`,
    });
  }
  if (metadata.Author || metadata.Creator || metadata.Producer) {
    leaks.push({
      severity: 'high',
      type: 'PDF Author / OS Identity',
      detail: [
        metadata.Author && `Author: ${metadata.Author}`,
        metadata.Creator && `Creator: ${metadata.Creator}`,
        metadata.Producer && `Producer: ${metadata.Producer}`,
      ]
        .filter(Boolean)
        .join(' · '),
    });
  }
  if (metadata.CreationDate || metadata.ModDate) {
    leaks.push({
      severity: 'medium',
      type: 'PDF Timestamps',
      detail: [metadata.CreationDate, metadata.ModDate].filter(Boolean).join(' / '),
    });
  }
  if (hasXmp) {
    leaks.push({
      severity: 'medium',
      type: 'Embedded XMP History Stream',
      detail: `${xmpMatch[0].length} bytes of Adobe XMP metadata XML`,
    });
  }
  if (hasAnnotations) {
    leaks.push({
      severity: 'medium',
      type: 'PDF Annotations / Comments',
      detail: 'Document contains /Annots objects that may hold hidden comments or un-applied redactions',
    });
  }
  if (hasForms) {
    leaks.push({
      severity: 'low',
      type: 'Interactive Form Fields',
      detail: 'Contains /AcroForm fields that can retain prior values',
    });
  }

  return {
    format: 'pdf',
    pageCountEstimate: (latinText.match(/\/Type\s*\/Page\b/g) || []).length || 1,
    metadata,
    hasXmp,
    hasAnnotations,
    hasForms,
    hasTextLayer,
    fakeRedactionRisk,
    extractedText,
    piiFindings,
    leaks,
  };
}
