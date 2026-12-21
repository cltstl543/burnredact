#!/usr/bin/env node
/**
 * BurnRedact CLI — Zero-Dependency Privacy X-Ray & Lossless Metadata Scrubber
 *
 * Usage:
 *   burnredact inspect <file> [--terms "a,b"] [--fail-on-leak] [--json]
 *   burnredact scrub <image.jpg|png> [-o clean.jpg|png] [--json]
 *   burnredact verify <file> [--json]
 *   burnredact sample [--out <dir>]
 */

import fs from 'node:fs';
import path from 'node:path';
import {
  inspectBuffer,
  scrubBuffer,
  verifyCleanBuffer,
  buildLeakySamplePdf,
  buildSampleExifSegment,
} from '../src/index.js';

const VERSION = '1.0.0';

function parseArgs(argv) {
  const positionals = [];
  const flags = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const k = a.slice(2);
      const next = argv[i + 1];
      if (!next || next.startsWith('-')) flags[k] = true;
      else {
        flags[k] = next;
        i++;
      }
    } else if (a === '-o') flags.out = argv[++i];
    else if (a === '-h') flags.help = true;
    else if (a === '-v') flags.version = true;
    else positionals.push(a);
  }
  return { command: positionals[0] || 'help', args: positionals.slice(1), flags };
}

function printHelp() {
  console.log(`
BurnRedact v${VERSION} — Hidden Metadata X-Ray & Irreversible Privacy Scrubber.

Usage:
  burnredact inspect <file.pdf|jpg|png> [--terms "name,salary"] [--fail-on-leak] [--json]
  burnredact scrub <image.jpg|png> [-o <clean-output>] [--json]
  burnredact verify <clean-file> [--json]
  burnredact sample [--out <dir>]

Options:
  --terms <csv>       Extra custom sensitive words to detect inside PDFs
  --fail-on-leak      Exit with code 1 if any metadata or PII leak is found (CI / pre-commit)
  -o, --out <path>    Output file or directory
  --json              Machine-readable JSON output
  -v, --version       Print version
  -h, --help          Show help
`.trim());
}

function cmdInspect(args, flags) {
  const file = args[0];
  if (!file || !fs.existsSync(file)) {
    console.error(`Error: File not found: ${file || '(missing path)'}`);
    return 1;
  }
  const buf = fs.readFileSync(file);
  const customTerms = flags.terms ? String(flags.terms).split(',').map((s) => s.trim()).filter(Boolean) : [];
  const report = inspectBuffer(buf, { customTerms });

  if (flags.json) {
    console.log(JSON.stringify({ file, ...report }, null, 2));
  } else {
    console.log(`\nBurnRedact Privacy X-Ray: ${file} (${report.format.toUpperCase()})`);
    if (report.leaks.length === 0) {
      console.log('  Status : CLEAN — 0 hidden metadata or recoverable PII leaks detected.\n');
    } else {
      console.log(`  Status : ${report.leaks.length} PRIVACY LEAK(S) DETECTED!`);
      for (const l of report.leaks) {
        console.log(`    - [${l.severity.toUpperCase().padEnd(8)}] ${l.type}: ${l.detail}`);
      }
      console.log('');
    }
  }

  if (flags['fail-on-leak'] && report.leaks.length > 0) return 1;
  return 0;
}

function cmdScrub(args, flags) {
  const file = args[0];
  if (!file || !fs.existsSync(file)) {
    console.error(`Error: File not found: ${file || '(missing path)'}`);
    return 1;
  }
  const buf = fs.readFileSync(file);
  const before = inspectBuffer(buf);
  const scrubbed = scrubBuffer(buf);

  const ext = path.extname(file);
  const outPath = flags.out || path.join(path.dirname(file), `${path.basename(file, ext)}.clean${ext}`);
  fs.mkdirSync(path.dirname(path.resolve(outPath)), { recursive: true });
  fs.writeFileSync(outPath, scrubbed.buffer);

  const verified = verifyCleanBuffer(scrubbed.buffer);
  if (flags.json) {
    console.log(
      JSON.stringify(
        {
          input: file,
          output: outPath,
          format: scrubbed.format,
          removedBytes: scrubbed.removedBytes,
          leaksBefore: before.leaks.length,
          leaksAfter: verified.remainingLeaks,
          verifiedClean: verified.passed,
        },
        null,
        2
      )
    );
  } else {
    console.log(
      `Scrubbed ${file} -> ${outPath} (removed ${scrubbed.removedBytes} metadata bytes · leaks ${before.leaks.length} -> ${verified.remainingLeaks} · Verified: ${verified.passed ? 'PASS' : 'WARN'})`
    );
  }
  return verified.passed ? 0 : 1;
}

function cmdVerify(args, flags) {
  const file = args[0];
  if (!file || !fs.existsSync(file)) {
    console.error(`Error: File not found: ${file || '(missing path)'}`);
    return 1;
  }
  const buf = fs.readFileSync(file);
  const res = verifyCleanBuffer(buf);
  if (flags.json) {
    console.log(JSON.stringify({ file, ...res }, null, 2));
  } else {
    console.log(
      `\nBurnRedact Forensic Verification: ${file} -> ${res.passed ? 'PASS (Physically Clean)' : `FAIL (${res.remainingLeaks} leak(s) or live text layer present)`}\n`
    );
  }
  return res.passed ? 0 : 1;
}

function cmdSample(flags) {
  const outDir = path.resolve(flags.out || './burnredact-samples');
  fs.mkdirSync(outDir, { recursive: true });
  const pdfPath = path.join(outDir, 'leaky-resume-sample.pdf');
  fs.writeFileSync(pdfPath, buildLeakySamplePdf());

  // Minimal valid 1x1 JPEG wrapped with real EXIF+GPS segment
  const tinyJpegPayload = new Uint8Array([
    0xff, 0xd8,
    ...buildSampleExifSegment(),
    0xff, 0xdb, 0x00, 0x43, 0x00,
    ...new Array(64).fill(16),
    0xff, 0xc0, 0x00, 0x0b, 0x08, 0x00, 0x01, 0x00, 0x01, 0x01, 0x01, 0x11, 0x00,
    0xff, 0xda, 0x00, 0x08, 0x01, 0x01, 0x00, 0x00, 0x3f, 0x00, 0x7f, 0x00,
    0xff, 0xd9,
  ]);
  const jpgPath = path.join(outDir, 'leaky-photo-gps-sample.jpg');
  fs.writeFileSync(jpgPath, tinyJpegPayload);
  console.log(`Created sample leaky files:\n  - ${pdfPath}\n  - ${jpgPath}`);
  return 0;
}

function main() {
  const { command, args, flags } = parseArgs(process.argv.slice(2));
  if (flags.version || command === 'version') {
    console.log(VERSION);
    return 0;
  }
  if (flags.help || command === 'help') {
    printHelp();
    return 0;
  }
  try {
    if (command === 'inspect') return cmdInspect(args, flags);
    if (command === 'scrub') return cmdScrub(args, flags);
    if (command === 'verify') return cmdVerify(args, flags);
    if (command === 'sample') return cmdSample(flags);
    console.error(`Unknown command "${command}". Run "burnredact --help".`);
    return 1;
  } catch (err) {
    console.error(`Error: ${err.message}`);
    return 1;
  }
}

process.exitCode = main();
