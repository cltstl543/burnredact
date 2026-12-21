/**
 * BurnRedact — Zero-Dependency Binary PDF 1.4 Rasterized Burn-In Writer
 *
 * Rebuilds an array of high-DPI rasterized JPEG page images into a clean,
 * standards-compliant PDF 1.4 binary with:
 * - ZERO /Font objects & ZERO text layer (physically impossible to copy redacted text)
 * - ZERO /Info metadata dictionary (no Author, Creator, Producer, CreationDate)
 * - ZERO XMP, ZERO /Annots, ZERO /AcroForm
 */

const enc = new TextEncoder();

function concatBytes(arrays) {
  const total = arrays.reduce((s, a) => s + a.length, 0);
  const out = new Uint8Array(total);
  let pos = 0;
  for (const a of arrays) {
    out.set(a, pos);
    pos += a.length;
  }
  return out;
}

/**
 * @param {Array<{ jpegBytes: Uint8Array, widthPx: number, heightPx: number, widthPt?: number, heightPt?: number }>} pages
 * @returns {Uint8Array} Valid clean PDF 1.4 binary
 */
export function buildCleanRasterPdf(pages) {
  if (!Array.isArray(pages) || pages.length === 0) {
    throw new Error('At least one rasterized page is required to build a PDF');
  }

  const parts = [];
  const offsets = [0]; // object 0 is free head
  let cursor = 0;

  const pushBytes = (u8) => {
    parts.push(u8);
    cursor += u8.length;
  };
  const pushStr = (s) => pushBytes(enc.encode(s));

  // PDF 1.4 header with binary comment marker
  pushBytes(new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34, 0x0a, 0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));

  // Object numbering:
  // 1: Catalog
  // 2: Pages tree
  // For each page i (0..N-1):
  //   imgId     = 3 + i*3
  //   contentId = 4 + i*3
  //   pageId    = 5 + i*3
  const pageIds = pages.map((_, i) => 5 + i * 3);

  const startObj = (id) => {
    offsets[id] = cursor;
    pushStr(`${id} 0 obj\n`);
  };
  const endObj = () => pushStr('\nendobj\n');

  // 1: Catalog
  startObj(1);
  pushStr('<< /Type /Catalog /Pages 2 0 R >>');
  endObj();

  // 2: Pages
  startObj(2);
  pushStr(`<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pages.length} >>`);
  endObj();

  pages.forEach((p, i) => {
    const imgId = 3 + i * 3;
    const contentId = 4 + i * 3;
    const pageId = 5 + i * 3;

    const wPt = Number((p.widthPt || p.widthPx * 0.75).toFixed(2));
    const hPt = Number((p.heightPt || p.heightPx * 0.75).toFixed(2));
    const jpeg = p.jpegBytes instanceof Uint8Array ? p.jpegBytes : new Uint8Array(p.jpegBytes);

    // Image XObject
    startObj(imgId);
    pushStr(
      `<< /Type /XObject /Subtype /Image /Width ${p.widthPx} /Height ${p.heightPx} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n`
    );
    pushBytes(jpeg);
    pushStr('\nendstream');
    endObj();

    // Content stream drawing only the burned image full-bleed
    const streamCmd = `q\n${wPt} 0 0 ${hPt} 0 0 cm\n/Im0 Do\nQ\n`;
    const streamBytes = enc.encode(streamCmd);
    startObj(contentId);
    pushStr(`<< /Length ${streamBytes.length} >>\nstream\n`);
    pushBytes(streamBytes);
    pushStr('endstream');
    endObj();

    // Page object
    startObj(pageId);
    pushStr(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${wPt} ${hPt}] /Resources << /XObject << /Im0 ${imgId} 0 R >> >> /Contents ${contentId} 0 R >>`
    );
    endObj();
  });

  // Cross-reference table
  const xrefStart = cursor;
  const totalObjs = 3 + pages.length * 3;
  pushStr(`xref\n0 ${totalObjs}\n`);
  pushStr('0000000000 65535 f \n');
  for (let id = 1; id < totalObjs; id++) {
    pushStr(`${String(offsets[id]).padStart(10, '0')} 00000 n \n`);
  }

  // Trailer — intentionally NO /Info dictionary!
  pushStr(`trailer\n<< /Size ${totalObjs} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`);
  return concatBytes(parts);
}

/**
 * Generates a REAL binary PDF containing classic real-world privacy leaks:
 * - /Info dictionary with Author, Creator, Producer, CreationDate
 * - Selectable text with phone, valid China 18-digit ID, email, API key, salary
 * - A FAKE black rectangle drawn over the sensitive lines while leaving text selectable underneath!
 */
export function buildLeakySamplePdf() {
  const parts = [];
  const offsets = [0];
  let cursor = 0;
  const pushStr = (s) => {
    const b = enc.encode(s);
    parts.push(b);
    cursor += b.length;
  };
  const startObj = (id) => {
    offsets[id] = cursor;
    pushStr(`${id} 0 obj\n`);
  };
  const endObj = () => pushStr('\nendobj\n');

  pushStr('%PDF-1.4\n');

  // 1: Catalog
  startObj(1);
  pushStr('<< /Type /Catalog /Pages 2 0 R >>');
  endObj();

  // 2: Pages
  startObj(2);
  pushStr('<< /Type /Pages /Kids [3 0 R] /Count 1 >>');
  endObj();

  // 3: Page
  startObj(3);
  pushStr('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>');
  endObj();

  // 4: Standard Helvetica Font
  startObj(4);
  pushStr('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  endObj();

  // 5: Content stream with REAL selectable PII + FAKE black-box overlays drawn on top!
  const stream = [
    'BT',
    '/F1 20 Tf 56 770 Td (CONFIDENTIAL CANDIDATE RESUME - SAMPLE) Tj',
    '/F1 12 Tf 0 -34 Td (Name: Alex Chen  |  Role: Senior Systems Engineer) Tj',
    '0 -26 Td (Phone: 13800138000) Tj',
    '0 -22 Td (Email: alex.chen@acme-corp.io) Tj',
    '0 -22 Td (Resident ID: 11010519900307451X) Tj',
    '0 -22 Td (Current Salary: $185,000 + Equity) Tj',
    '0 -22 Td (Internal Demo API Key: sk-live-9f8e7d6c5b4a3210fedcba987654) Tj',
    '0 -36 Td (Notice the black boxes below? Someone tried to "redact" this PDF in Preview,) Tj',
    '0 -18 Td (but every single digit underneath is still 100% selectable and copyable!) Tj',
    'ET',
    // Draw FAKE black rectangles directly over Phone, ID, and API Key lines!
    '0 0 0 rg',
    '100 706 110 15 re f',
    '128 662 155 15 re f',
    '185 618 235 15 re f',
  ].join('\n');

  startObj(5);
  pushStr(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
  endObj();

  // 6: Leaky /Info metadata dictionary
  startObj(6);
  pushStr(
    '<< /Title (Alex_Chen_Resume_FINAL_v3.docx) /Author (Alex Chen - MacBookPro) /Creator (Microsoft Word 2026) /Producer (macOS Quartz PDFContext) /CreationDate (D:20261220213000+08\'00\') /ModDate (D:20261220214500+08\'00\') >>'
  );
  endObj();

  const xrefStart = cursor;
  pushStr('xref\n0 7\n0000000000 65535 f \n');
  for (let id = 1; id <= 6; id++) {
    pushStr(`${String(offsets[id]).padStart(10, '0')} 00000 n \n`);
  }
  pushStr(`trailer\n<< /Size 7 /Root 1 0 R /Info 6 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`);
  return concatBytes(parts);
}
