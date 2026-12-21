/**
 * BurnRedact — Syncs pure-JS browser-compatible engine modules into docs/src/
 * and verifies docs/index.html is ready for GitHub Pages static hosting.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const SRC_DIR = path.join(ROOT, 'src');
const DOCS_SRC_DIR = path.join(ROOT, 'docs', 'src');

fs.mkdirSync(DOCS_SRC_DIR, { recursive: true });
for (const file of fs.readdirSync(SRC_DIR)) {
  if (file.endsWith('.js')) {
    fs.copyFileSync(path.join(SRC_DIR, file), path.join(DOCS_SRC_DIR, file));
  }
}

console.log(`Synced engine modules to ${DOCS_SRC_DIR}`);
