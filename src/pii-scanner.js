/**
 * BurnRedact — High-Precision Bilingual PII & Secret Scanner
 *
 * Uses real mathematical checksums (China GB 11643-1999 18-digit Resident ID
 * mod-11 check + Luhn bank card check) to keep false positives near zero.
 */

export function isValidChinaId(id) {
  const s = String(id || '').toUpperCase();
  if (!/^[1-9]\d{5}(19|20)\d{2}(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])\d{3}[\dX]$/.test(s)) {
    return false;
  }
  const weights = [7, 9, 10, 5, 8, 4, 2, 1, 6, 3, 7, 9, 10, 5, 8, 4, 2];
  const checkMap = ['1', '0', 'X', '9', '8', '7', '6', '5', '4', '3', '2'];
  let sum = 0;
  for (let i = 0; i < 17; i++) {
    sum += Number(s[i]) * weights[i];
  }
  return checkMap[sum % 11] === s[17];
}

export function isValidLuhn(raw) {
  const digits = String(raw || '').replace(/\D/g, '');
  if (digits.length < 13 || digits.length > 19) return false;
  let sum = 0;
  let alt = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let n = Number(digits[i]);
    if (alt) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
    alt = !alt;
  }
  return sum % 10 === 0;
}

export function maskValue(val) {
  const s = String(val || '');
  if (s.length <= 6) return '*'.repeat(s.length);
  return `${s.slice(0, 3)}${'*'.repeat(Math.min(8, s.length - 5))}${s.slice(-2)}`;
}

const DETECTORS = [
  {
    type: 'API Key / Secret',
    severity: 'critical',
    regex: /\b(?:sk-[A-Za-z0-9_-]{20,}|ghp_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|AKIA[0-9A-Z]{16}|AIza[0-9A-Za-z_-]{30,})\b/g,
  },
  {
    type: 'China Resident ID',
    severity: 'critical',
    regex: /\b[1-9]\d{5}(?:19|20)\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])\d{3}[\dXx]\b/g,
    validate: isValidChinaId,
  },
  {
    type: 'US SSN',
    severity: 'critical',
    regex: /\b(?!000|666|9\d{2})\d{3}-(?!00)\d{2}-(?!0000)\d{4}\b/g,
  },
  {
    type: 'Bank / Credit Card',
    severity: 'critical',
    regex: /\b(?:\d[ -]?){13,19}\b/g,
    validate: (m) => {
      const digits = m.replace(/\D/g, '');
      return (digits.length === 16 || digits.length === 15 || digits.length === 19) && isValidLuhn(digits);
    },
  },
  {
    type: 'Phone Number',
    severity: 'high',
    regex: /(?:\+?86[- ]?)?\b1[3-9]\d{9}\b|\b(?:\+1[-.\s]?)?\(?\d{3}\)?[-.\s]\d{3}[-.\s]\d{4}\b/g,
  },
  {
    type: 'Email Address',
    severity: 'high',
    regex: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g,
  },
  {
    type: 'IPv4 Address',
    severity: 'medium',
    regex: /\b(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)\b/g,
    validate: (ip) => !ip.startsWith('0.') && ip !== '127.0.0.1',
  },
];

export function scanTextForPii(text, options = {}) {
  if (!text) return [];
  const findings = [];
  const seen = new Set();

  for (const det of DETECTORS) {
    det.regex.lastIndex = 0;
    let m;
    while ((m = det.regex.exec(text)) !== null) {
      const raw = m[0].trim();
      if (det.validate && !det.validate(raw)) continue;
      const key = `${det.type}:${raw}`;
      if (seen.has(key)) continue;
      seen.add(key);
      findings.push({
        type: det.type,
        severity: det.severity,
        match: raw,
        masked: maskValue(raw),
        index: m.index,
      });
    }
  }

  // Optional custom user terms (names, company, salary, etc.)
  const customTerms = Array.isArray(options.customTerms) ? options.customTerms : [];
  for (const term of customTerms) {
    const clean = String(term || '').trim();
    if (clean.length < 2) continue;
    const idx = text.toLowerCase().indexOf(clean.toLowerCase());
    if (idx !== -1) {
      findings.push({
        type: 'Custom Term',
        severity: 'high',
        match: clean,
        masked: maskValue(clean),
        index: idx,
      });
    }
  }

  return findings;
}
