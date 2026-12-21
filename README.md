<div align="center">

# 🔥 BurnRedact

**Your PDF black box didn't delete the text. BurnRedact physically destroys it.**

Hidden Metadata X-Ray (EXIF · GPS · AI PNG Prompts · PDF Author & Text Layers) + True Irreversible Burn-In Redaction  
**100% offline in your browser · 0 bytes uploaded · Zero-dependency CLI**

[![Open Offline Web Studio](https://img.shields.io/badge/Open_Web_Studio-0_Bytes_Uploaded-F97316?style=for-the-badge)](https://cltstl543.github.io/burnredact/)
[![CI](https://github.com/cltstl543/burnredact/actions/workflows/ci.yml/badge.svg)](https://github.com/cltstl543/burnredact/actions/workflows/ci.yml)
[![Zero Dependencies](https://img.shields.io/badge/dependencies-0-10B981.svg)](#)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

English | [简体中文](README_CN.md)

</div>

---

## Why Most "Redactions" Leak Your Secrets

1. **Fake PDF Black Boxes**: Drawing a black rectangle in Preview, Word, or mobile markup tools only paints a layer *on top*. Anyone can select and copy the exact phone number, ID, salary, or API key straight out from underneath.
2. **Hidden Photo GPS & Device Identity**: Raw JPEGs carry `APP1` TIFF/EXIF segments with your exact home GPS coordinates, camera model, timestamp, and owner name.
3. **Hidden AI Prompts Inside PNGs**: Tools like Stable Diffusion and ComfyUI silently embed your full prompt & workflow inside PNG `tEXt` / `iTXt` chunks.
4. **PDF Author & History Metadata**: Exporting from Word/macOS embeds your real OS username, software version, timestamps, and XMP edit history inside `/Info`.

**BurnRedact exposes every hidden leak first, then destroys it irreversibly — 100% locally on your own machine.**

👉 **[Open the Offline Web Studio (includes 1-click Leaky Resume PDF & GPS Photo demos) →](https://cltstl543.github.io/burnredact/)**

---

## What BurnRedact Actually Does Under the Hood

- **Zero-Dependency Binary JPEG / EXIF / GPS Parser & Lossless Scrubber**: Walks raw `0xFFEx` / `0xFFFE` markers and decodes Little-Endian & Big-Endian TIFF IFDs (IFD0, ExifIFD, GPSInfo). In CLI mode, strips all metadata segments byte-for-byte **without recompressing image pixels**.
- **Binary PNG Chunk Inspector & Lossless Scrubber**: Flags `tEXt` / `iTXt` / `zTXt` (including AI generation prompts), `eXIf`, and `tIME` chunks, and strips them cleanly while keeping critical rendering chunks untouched.
- **Checksum-Verified Bilingual PII Scanner**: Catches API keys (`sk-`, `ghp_`, `AKIA`, `AIza`), US SSNs, emails, phone numbers, **Luhn-verified bank cards**, and **GB 11643-1999 mod-11 verified China 18-digit Resident IDs**.
- **True Rasterized PDF 1.4 Rebuilder (`buildCleanRasterPdf`)**: Burns your drawn black or pixelated boxes straight into high-DPI page pixels and writes a brand-new PDF 1.4 binary with **zero `/Font` objects, zero selectable text layer, and zero `/Info` metadata dictionary**.
- **Post-Export Forensic Verification Proof**: Automatically re-scans every exported file right after saving to prove `0 metadata bytes · 0 GPS/EXIF · 0 recoverable text layer`.

---

## CLI Quickstart (Optional — Great for Pre-Commit & CI)

```bash
# macOS / Linux
curl -fsSL https://raw.githubusercontent.com/cltstl543/burnredact/main/install.sh | sh

# Windows PowerShell
irm https://raw.githubusercontent.com/cltstl543/burnredact/main/install.ps1 | iex
```

Run forensic checks from your terminal:

```bash
# 1. X-ray any PDF, JPEG, or PNG for hidden leaks (add --fail-on-leak for CI / git hooks)
node ~/.burnredact/bin/burnredact.js inspect resume.pdf --fail-on-leak

# 2. Losslessly strip 100% of EXIF, GPS, XMP & PNG AI prompts without losing image quality
node ~/.burnredact/bin/burnredact.js scrub photo.jpg -o photo.clean.jpg

# 3. Forensically verify an exported PDF or image has 0 leaks & 0 live text layer
node ~/.burnredact/bin/burnredact.js verify resume.burned.pdf
```

### Real Terminal Output

```text
$ node bin/burnredact.js inspect ./burnredact-samples/leaky-resume-sample.pdf

BurnRedact Privacy X-Ray: leaky-resume-sample.pdf (PDF)
  Status : 7 PRIVACY LEAK(S) DETECTED!
    - [CRITICAL] Fake Black-Box Redaction Detected: Dark overlay rectangles coexist with a live selectable text layer — hidden text can still be copied!
    - [CRITICAL] Recoverable PII (API Key / Secret): Found "sk-********54" inside selectable PDF text stream
    - [CRITICAL] Recoverable PII (China Resident ID): Found "110********1X" inside selectable PDF text stream
    - [HIGH    ] Recoverable PII (Phone Number): Found "138******00" inside selectable PDF text stream
    - [HIGH    ] Recoverable PII (Email Address): Found "ale********io" inside selectable PDF text stream
    - [HIGH    ] PDF Author / OS Identity: Author: Alex Chen - MacBookPro · Creator: Microsoft Word 2026 · Producer: macOS Quartz PDFContext
    - [MEDIUM  ] PDF Timestamps: D:20261220213000+08'00' / D:20261220214500+08'00'
```

---

## Privacy Guarantee & Tests

- **Zero server uploads** — verify it yourself in your browser's Network tab or turn off Wi-Fi before dropping files.
- **Zero runtime dependencies** — run the full binary forensic test suite with Node's native test runner:

```bash
npm test
```

Released under the [MIT License](LICENSE). If BurnRedact caught a hidden leak before you sent a resume, contract, or photo, consider giving it a **★ Star**!
