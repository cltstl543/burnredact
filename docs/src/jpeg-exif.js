/**
 * BurnRedact — Zero-Dependency Binary JPEG / EXIF / TIFF / GPS / XMP Parser & Lossless Scrubber
 *
 * Works identically in Node.js (Uint8Array / Buffer) and modern browsers!
 * - Decodes TIFF IFD0, ExifIFD, and GPSInfo IFD (both Little-Endian II and Big-Endian MM)
 * - Extracts exact GPS decimal coordinates, camera Make/Model, Software, DateTime, Artist, XMP, COM
 * - Losslessly strips all metadata segments (APP1..APP15, COM) without recompressing image pixels
 */

const IFD0_TAGS = {
  0x010e: 'ImageDescription',
  0x010f: 'Make',
  0x0110: 'Model',
  0x0131: 'Software',
  0x0132: 'DateTime',
  0x013b: 'Artist',
  0x8298: 'Copyright',
  0x8769: 'ExifIFDPointer',
  0x8825: 'GPSInfoIFDPointer',
};

const EXIF_TAGS = {
  0x9003: 'DateTimeOriginal',
  0x9004: 'DateTimeDigitized',
  0x9286: 'UserComment',
  0xa430: 'CameraOwnerName',
  0xa431: 'BodySerialNumber',
  0xa434: 'LensModel',
};

const GPS_TAGS = {
  0x0001: 'GPSLatitudeRef',
  0x0002: 'GPSLatitude',
  0x0003: 'GPSLongitudeRef',
  0x0004: 'GPSLongitude',
  0x0005: 'GPSAltitudeRef',
  0x0006: 'GPSAltitude',
};

const TYPE_SIZES = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 7: 1, 9: 4, 10: 8 };

function toU8(input) {
  return input instanceof Uint8Array ? input : new Uint8Array(input);
}

function readAscii(bytes, start, len) {
  let out = '';
  const end = Math.min(bytes.length, start + len);
  for (let i = start; i < end; i++) {
    if (bytes[i] === 0) break;
    out += String.fromCharCode(bytes[i]);
  }
  return out.trim();
}

function readU16(bytes, off, le) {
  if (off + 2 > bytes.length) return 0;
  return le ? bytes[off] | (bytes[off + 1] << 8) : (bytes[off] << 8) | bytes[off + 1];
}

function readU32(bytes, off, le) {
  if (off + 4 > bytes.length) return 0;
  return le
    ? (bytes[off] | (bytes[off + 1] << 8) | (bytes[off + 2] << 16) | (bytes[off + 3] << 24)) >>> 0
    : ((bytes[off] << 24) | (bytes[off + 1] << 16) | (bytes[off + 2] << 8) | bytes[off + 3]) >>> 0;
}

function parseIfd(bytes, tiffStart, ifdOffset, le, tagMap) {
  const result = {};
  const base = tiffStart + ifdOffset;
  if (base + 2 > bytes.length) return result;
  const count = readU16(bytes, base, le);

  for (let i = 0; i < count; i++) {
    const entryOff = base + 2 + i * 12;
    if (entryOff + 12 > bytes.length) break;
    const tag = readU16(bytes, entryOff, le);
    const type = readU16(bytes, entryOff + 2, le);
    const num = readU32(bytes, entryOff + 4, le);
    const name = tagMap[tag];
    if (!name) continue;

    const unitSize = TYPE_SIZES[type] || 1;
    const byteLen = unitSize * num;
    const valOff = byteLen <= 4 ? entryOff + 8 : tiffStart + readU32(bytes, entryOff + 8, le);
    if (valOff < 0 || valOff + byteLen > bytes.length) continue;

    if (type === 2) {
      result[name] = readAscii(bytes, valOff, num);
    } else if (type === 3) {
      result[name] = num === 1 ? readU16(bytes, valOff, le) : Array.from({ length: num }, (_, k) => readU16(bytes, valOff + k * 2, le));
    } else if (type === 4) {
      result[name] = num === 1 ? readU32(bytes, valOff, le) : Array.from({ length: num }, (_, k) => readU32(bytes, valOff + k * 4, le));
    } else if (type === 5) {
      const vals = [];
      for (let k = 0; k < num; k++) {
        const n = readU32(bytes, valOff + k * 8, le);
        const d = readU32(bytes, valOff + k * 8 + 4, le);
        vals.push(d ? n / d : 0);
      }
      result[name] = num === 1 ? vals[0] : vals;
    } else if (type === 1 || type === 7) {
      result[name] = num === 1 ? bytes[valOff] : readAscii(bytes, valOff, Math.min(num, 128));
    }
  }
  return result;
}

function dmsToDecimal(dms, ref) {
  if (!Array.isArray(dms) || dms.length < 3) return null;
  const val = dms[0] + dms[1] / 60 + dms[2] / 3600;
  const sign = ref === 'S' || ref === 'W' ? -1 : 1;
  return Number((val * sign).toFixed(6));
}

export function isJpeg(input) {
  const b = toU8(input);
  return b.length > 3 && b[0] === 0xff && b[1] === 0xd8;
}

export function inspectJpeg(input) {
  const bytes = toU8(input);
  if (!isJpeg(bytes)) {
    return { format: 'unknown', metadataBytes: 0, leaks: [], exif: {}, gps: null, xmp: null, comments: [] };
  }

  let offset = 2;
  let metadataBytes = 0;
  const exif = {};
  let gps = null;
  let xmp = null;
  const comments = [];
  const segmentsFound = [];

  while (offset + 4 <= bytes.length) {
    if (bytes[offset] !== 0xff) break;
    while (offset < bytes.length && bytes[offset] === 0xff) offset++;
    if (offset >= bytes.length) break;
    const marker = bytes[offset++];

    // SOS (Start of Scan) or EOI -> compressed image data begins
    if (marker === 0xda || marker === 0xd9) break;
    // Standalone markers without length
    if ((marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) continue;

    if (offset + 2 > bytes.length) break;
    const segLen = (bytes[offset] << 8) | bytes[offset + 1];
    if (segLen < 2 || offset + segLen > bytes.length) break;
    const payloadStart = offset + 2;
    const payloadLen = segLen - 2;

    // APP1..APP15 or COM
    if ((marker >= 0xe1 && marker <= 0xef) || marker === 0xfe) {
      metadataBytes += segLen + 2;
      segmentsFound.push(`0xFF${marker.toString(16).toUpperCase()} (${segLen} B)`);

      if (marker === 0xfe) {
        const commentText = readAscii(bytes, payloadStart, payloadLen);
        if (commentText) comments.push(commentText);
      } else if (marker === 0xe1) {
        const header6 = readAscii(bytes, payloadStart, 6);
        if (header6 === 'Exif') {
          const tiffStart = payloadStart + 6;
          if (tiffStart + 8 <= bytes.length) {
            const endian = readAscii(bytes, tiffStart, 2);
            const le = endian === 'II';
            const firstIfd = readU32(bytes, tiffStart + 4, le);
            const ifd0 = parseIfd(bytes, tiffStart, firstIfd, le, IFD0_TAGS);
            for (const [k, v] of Object.entries(ifd0)) {
              if (!k.endsWith('Pointer') && v !== '') exif[k] = v;
            }
            if (typeof ifd0.ExifIFDPointer === 'number') {
              const sub = parseIfd(bytes, tiffStart, ifd0.ExifIFDPointer, le, EXIF_TAGS);
              for (const [k, v] of Object.entries(sub)) {
                if (v !== '') exif[k] = v;
              }
            }
            if (typeof ifd0.GPSInfoIFDPointer === 'number') {
              const gpsRaw = parseIfd(bytes, tiffStart, ifd0.GPSInfoIFDPointer, le, GPS_TAGS);
              const lat = dmsToDecimal(gpsRaw.GPSLatitude, gpsRaw.GPSLatitudeRef);
              const lng = dmsToDecimal(gpsRaw.GPSLongitude, gpsRaw.GPSLongitudeRef);
              if (lat !== null && lng !== null) {
                gps = {
                  latitude: lat,
                  longitude: lng,
                  altitudeMeters: typeof gpsRaw.GPSAltitude === 'number' ? Number(gpsRaw.GPSAltitude.toFixed(1)) : null,
                };
              }
            }
          }
        } else {
          const xmpPrefix = readAscii(bytes, payloadStart, 29);
          if (xmpPrefix.includes('ns.adobe.com/xap')) {
            xmp = new TextDecoder('utf-8', { fatal: false }).decode(
              bytes.subarray(payloadStart + 29, payloadStart + payloadLen)
            );
          }
        }
      }
    }

    offset += segLen;
  }

  const leaks = [];
  if (gps) {
    leaks.push({
      severity: 'critical',
      type: 'GPS Location',
      detail: `Exact coordinates embedded: ${gps.latitude}, ${gps.longitude}`,
    });
  }
  if (exif.Make || exif.Model) {
    leaks.push({
      severity: 'high',
      type: 'Camera / Device',
      detail: [exif.Make, exif.Model, exif.LensModel].filter(Boolean).join(' · '),
    });
  }
  if (exif.DateTimeOriginal || exif.DateTime) {
    leaks.push({
      severity: 'medium',
      type: 'Capture Timestamp',
      detail: exif.DateTimeOriginal || exif.DateTime,
    });
  }
  if (exif.Artist || exif.CameraOwnerName || exif.Copyright) {
    leaks.push({
      severity: 'high',
      type: 'Author / Owner Identity',
      detail: [exif.Artist, exif.CameraOwnerName, exif.Copyright].filter(Boolean).join(' · '),
    });
  }
  if (exif.Software) {
    leaks.push({
      severity: 'low',
      type: 'Editing Software',
      detail: exif.Software,
    });
  }
  if (xmp) {
    leaks.push({
      severity: 'medium',
      type: 'XMP Metadata Stream',
      detail: `${xmp.length} chars of embedded Adobe XMP XML`,
    });
  }
  for (const c of comments) {
    leaks.push({ severity: 'medium', type: 'JPEG Comment (COM)', detail: c.slice(0, 120) });
  }

  return {
    format: 'jpeg',
    metadataBytes,
    segmentsFound,
    exif,
    gps,
    xmp,
    comments,
    leaks,
  };
}

/**
 * Losslessly strips ALL metadata segments (APP1..APP15, COM) from a JPEG
 * without touching or recompressing the image pixel scan data!
 */
export function scrubJpegBuffer(input) {
  const bytes = toU8(input);
  if (!isJpeg(bytes)) {
    throw new Error('Input is not a valid JPEG file');
  }

  const parts = [bytes.subarray(0, 2)]; // SOI 0xFFD8
  let offset = 2;
  let removedBytes = 0;
  let removedSegments = 0;

  while (offset < bytes.length) {
    if (bytes[offset] !== 0xff) {
      parts.push(bytes.subarray(offset));
      break;
    }
    const markerStart = offset;
    while (offset < bytes.length && bytes[offset] === 0xff) offset++;
    if (offset >= bytes.length) break;
    const marker = bytes[offset++];

    // SOS -> copy remaining compressed scan + EOI verbatim
    if (marker === 0xda) {
      parts.push(bytes.subarray(markerStart));
      break;
    }
    if (marker === 0xd9) {
      parts.push(bytes.subarray(markerStart, offset));
      break;
    }
    if ((marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) {
      parts.push(bytes.subarray(markerStart, offset));
      continue;
    }

    if (offset + 2 > bytes.length) break;
    const segLen = (bytes[offset] << 8) | bytes[offset + 1];
    const segEnd = offset + segLen;
    if (segLen < 2 || segEnd > bytes.length) break;

    // Strip APP1..APP15 (0xE1..0xEF) and COM (0xFE); keep APP0 (JFIF) and all decoding tables
    const isMetadata = (marker >= 0xe1 && marker <= 0xef) || marker === 0xfe;
    if (isMetadata) {
      removedBytes += segEnd - markerStart;
      removedSegments += 1;
    } else {
      parts.push(bytes.subarray(markerStart, segEnd));
    }
    offset = segEnd;
  }

  const totalLen = parts.reduce((s, p) => s + p.length, 0);
  const out = new Uint8Array(totalLen);
  let pos = 0;
  for (const p of parts) {
    out.set(p, pos);
    pos += p.length;
  }
  return { buffer: out, removedBytes, removedSegments };
}

/**
 * Builds a minimal valid APP1 EXIF segment containing Make, Model, Software,
 * Artist, DateTimeOriginal, and exact GPS coordinates (used for tests & live sample demo).
 */
export function buildSampleExifSegment({
  make = 'Apple',
  model = 'iPhone 16 Pro',
  software = 'iOS 19.2 Photos',
  artist = 'Alex Chen',
  dateTime = '2026:12:20 21:42:10',
  lat = 39.9042,
  lng = 116.4074,
} = {}) {
  const buf = new Uint8Array(512);
  const dv = new DataView(buf.buffer);
  const writeStr = (off, s) => {
    for (let i = 0; i < s.length; i++) buf[off + i] = s.charCodeAt(i);
    buf[off + s.length] = 0;
    return s.length + 1;
  };

  // Marker FF E1 + length placeholder + "Exif\0\0"
  buf[0] = 0xff;
  buf[1] = 0xe1;
  writeStr(4, 'Exif');
  buf[9] = 0;

  const tiff = 10;
  // Little-endian TIFF header "II" + 42 + IFD0 offset (8)
  buf[tiff] = 0x49;
  buf[tiff + 1] = 0x49;
  dv.setUint16(tiff + 2, 42, true);
  dv.setUint32(tiff + 4, 8, true);

  // IFD0 at tiff + 8: 6 entries (Make, Model, Software, DateTime, Artist, GPSPointer)
  const ifd0 = tiff + 8;
  dv.setUint16(ifd0, 6, true);
  const gpsIfdOff = 8 + 2 + 6 * 12 + 4; // relative to tiff
  let dataPtr = gpsIfdOff + 2 + 4 * 12 + 4; // relative to tiff

  const writeEntry = (base, idx, tag, type, count, valOrOff) => {
    const o = base + 2 + idx * 12;
    dv.setUint16(o, tag, true);
    dv.setUint16(o + 2, type, true);
    dv.setUint32(o + 4, count, true);
    dv.setUint32(o + 8, valOrOff, true);
  };

  const addAscii = (idx, tag, str) => {
    const len = writeStr(tiff + dataPtr, str);
    writeEntry(ifd0, idx, tag, 2, len, dataPtr);
    dataPtr += len;
  };

  addAscii(0, 0x010f, make);
  addAscii(1, 0x0110, model);
  addAscii(2, 0x0131, software);
  addAscii(3, 0x0132, dateTime);
  addAscii(4, 0x013b, artist);
  writeEntry(ifd0, 5, 0x8825, 4, 1, gpsIfdOff);
  dv.setUint32(ifd0 + 2 + 6 * 12, 0, true);

  // GPS IFD: 4 entries (LatRef, Lat, LngRef, Lng)
  const gpsBase = tiff + gpsIfdOff;
  dv.setUint16(gpsBase, 4, true);

  const toDms = (deg) => {
    const abs = Math.abs(deg);
    const d = Math.floor(abs);
    const mFloat = (abs - d) * 60;
    const m = Math.floor(mFloat);
    const s = Math.round((mFloat - m) * 60 * 100);
    return [
      [d, 1],
      [m, 1],
      [s, 100],
    ];
  };

  const writeRationals = (dms) => {
    const startOff = dataPtr;
    for (const [n, den] of dms) {
      dv.setUint32(tiff + dataPtr, n, true);
      dv.setUint32(tiff + dataPtr + 4, den, true);
      dataPtr += 8;
    }
    return startOff;
  };

  // LatRef inline ("N\0\0\0" or "S\0\0\0")
  writeEntry(gpsBase, 0, 0x0001, 2, 2, lat >= 0 ? 0x4e : 0x53);
  const latOff = writeRationals(toDms(lat));
  writeEntry(gpsBase, 1, 0x0002, 5, 3, latOff);
  writeEntry(gpsBase, 2, 0x0003, 2, 2, lng >= 0 ? 0x45 : 0x57);
  const lngOff = writeRationals(toDms(lng));
  writeEntry(gpsBase, 3, 0x0004, 5, 3, lngOff);
  dv.setUint32(gpsBase + 2 + 4 * 12, 0, true);

  const totalBytes = tiff + dataPtr;
  dv.setUint16(2, totalBytes - 2, false); // JPEG segment length is big-endian
  return buf.slice(0, totalBytes);
}
