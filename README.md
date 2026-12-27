# PrintBalloon

**PrintBalloon** is a 100% client-side, air-gapped technical drawing ballooning and **AS9102 Rev C FAIR** inspection workbench that runs entirely in the browser.

Open CAD-exported vector PDFs or scanned raster engineering prints, capture dimensional callouts and GD&T frames, record shop-floor measurements, audit FAIR readiness, and export vector-stamped ballooned PDFs, formatted Excel workbooks, and printable inspection reports—without any drawing or measurement data ever leaving your device.

---

## Privacy & Air-Gapped Guarantee

- **Zero backend & zero uploads:** Every PDF render, text extraction, OCR crop, Excel export, PDF stamp, and ZIP archive runs locally in your browser.
- **No external API calls or CDNs:** Fonts, PDF.js workers, and Tesseract WASM/English OCR assets (`public/ocr/`) are self-hosted and bundled into the static app.
- **Offline-first PWA:** Installable as a standalone desktop or tablet app and fully functional with network access disabled after first load.
- **Dual local storage & crash recovery:** Choose **Browser Cache (IndexedDB)** or **Direct Local Folder** (File System Access API with timestamp reconciliation, Storage Usage Meter, and **Lock Offline Storage**), or import/export portable `.balloon.json` files with Merge-vs-Replace support.

---

## Key Features

### Drawing Viewer & Ballooning
- **Multi-sheet PDF & image support:** Load multi-page vector PDFs or raster scans (PNG/JPG/WebP wrapped automatically into PDF), with a collapsible **Sheet Thumbnail Drawer** and built-in 2-sheet sample print.
- **Hybrid Box Capture (`C`):** Extracts exact PDF vector text first and falls back automatically to local on-device Tesseract WASM OCR with `Auto / 0° / 90° / 270°` orientation support.
- **Local Auto-Ballooning:** Automatically detect and cluster dimensional callouts across a dragged region (**Auto Area `A`**) or full sheet (**Auto Page**) for one-click review before committing, using both vector PDF clustering and a local Sauvola adaptive + CAD line-removal scan detector.
- **Per-Sheet Rotate (`90° CW / CCW`):** Fix sideways scans in one click—rotates the PDF page and keeps all balloons, capture boxes, leader arrows, zones, and revision clouds aligned.
- **Revision Swap & Visual Diff:** Swap in a new PDF revision underneath existing balloons, overlay Rev A (red) vs. Rev B (cyan) with an opacity slider, draw scalloped **Revision Clouds (`R`)**, and tag characteristics as `Added`, `Modified`, or `Deleted` for Delta FAIRs.
- **CAD-Grade Editing:** Cursor-centered `Ctrl/Cmd + Wheel` zoom, `Space + Drag` / middle-click pan, multi-select marquee, align/distribute tools, draggable leader arrows, grouped sub-balloons (`5.1` or `5A`), **Freeze Numbering**, 80-step Undo/Redo, and customizable balloon shape/color presets.

### Dimension Parsing & Metrology Standards
- **Smart Callout Parser:** Extracts quantity (`4X`), feature type (`Ø`, `R`, Chamfer, Thread, Angle, GD&T, Surface), bilateral symmetric/asymmetric tolerances, stacked limits, European comma decimals (`12,5 ±0,1`), boxed `BASIC` dimensions, and unilateral `MAX`/`MIN` callouts—plus an inline **Re-parse** button and **GD&T Feature Control Frame Builder**.
- **Built-In Standards Lookup:**
  - **ASME decimal** title-block defaults (auto-detecting Inch vs. mm from the loaded print, with one-click Inch ↔ mm conversion).
  - **ISO 2768-1** (`f/m/c/v`) and **ISO 2768-2** (`H/K/L`) general tolerances.
  - **ISO 286-1/2** hole & shaft fits up to `500 mm` (e.g., `Ø25 H7`, `12 g6`, `20 JS7`, `Ø50 H7/g6`).
- **Title-Block Auto-Extractor:** Reads Part Number, Part Name, Drawing Number, Revision, Material, and Finish/Special Process from vector PDF title blocks to pre-fill AS9102 Form 1 & Form 2.

### Shop-Floor Inspection & QA Readiness
- **Dual-Mode Table, Bulk Edit & Large-Assembly Pagination:** Switch between **AS9102 Form 3** (Fields 1–12) and a customizable **Shop Sheet** (`N = 1, 3, 5, 10` samples) with live `PASS`/`FAIL` badges, out-of-tolerance highlighting, Quality Summary filter chips (`All`, `Unmeasured`, `Failed`, `Critical/Key`, `Delta`), automatic 100-row pagination (with `Show All`) for 500+ characteristic prints, and a contextual **Bulk Edit Bar** (`Shift+Click` or `Select N` filtered rows) to update Designator, Tooling, or Delta Status across multiple characteristics in one undoable step.
- **USB Digital Gage / Rapid Inspection Mode:** Toggle **Gage Mode** to stream readings from keyboard-wedge calipers or micrometers—pressing `Enter` (`Shift+Enter` for previous) advances to the next measurement cell and automatically centers the next balloon on the print.
- **CMM / Gage CSV Import:** Import CSV/TSV inspection exports (CMM, Keyence, Mitutoyo) matched by Characteristic Number directly into Form 3 and Shop sample columns.
- **Pre-Export FAIR Readiness Audit:** Checks Form 1–2 completeness, Partial FAI justification, duplicate/blank/skipped balloon numbers, `FAIL` readings missing NCR #, unmeasured Critical/Key/Safety characteristics, and Form 1 Field 19 conflicts with click-to-jump navigation.

### Exports, Branding & Custom Watermarks (100% Local)
- **Company Logo & Custom Header Stamp:** Upload a local PNG/JPEG/WebP company logo (downscaled locally in-browser) and add a custom document-control header note in **Settings** to brand your printable FAIR PDF reports.
- **Customizable Diagonal Watermarks:** Configure watermark text (presets like `CONTROLLED COPY`, `PRELIMINARY`, `FOR REFERENCE ONLY`, `ITAR / PROPRIETARY`, `APPROVED FAIR`, or any custom label), color, opacity (`5%–35%`), and independent toggles for **Ballooned Drawing PDFs** (rotation-aware across `0°/90°/180°/270°`) and **Printable FAIR PDF Reports**.
- **Ballooned Vector PDF:** Rotation-aware (`0°/90°/180°/270°`) vector stamping of balloons, leaders, capture boxes, revision clouds, and optional diagonal watermarks (all sheets, current sheet only, or per-sheet `.zip`).
- **AS9102 Rev C FAIR Workbook (`.xlsx`):** Full 3-tab workbook (**Form 1**, **Form 2**, **Form 3**) with formula-synced header fields and Delta FAIR formatting.
- **Shop Inspection Sheet (`.xlsx`):** Customizable template with live Excel `PASS`/`FAIL` formulas and out-of-tolerance conditional formatting.
- **Printable FAIR & Shop Report (`.pdf`):** Multi-page landscape Letter vector PDF report covering Forms 1–3 with optional company logo, custom header stamp, diagonal watermark, PASS/FAIL badges, and sign-off blocks.
- **Full Inspection Package (`.zip`):** Bundles all-sheets & per-sheet ballooned PDFs, printable PDF report, AS9102 FAIR `.xlsx`, Shop Sheet `.xlsx`, CSV, and `.balloon.json` in one click.

---

## Keyboard Shortcuts

| Shortcut | Action |
| --- | --- |
| `V` | Select / Marquee / Drag balloons & leaders |
| `B` | Manual Balloon placement |
| `C` | Box Capture (Vector text / Local OCR) |
| `A` | Auto Area callout detection |
| `R` | Revision Cloud markup |
| `Ctrl/Cmd + Z` / `Y` | Undo / Redo (80-step history) |
| `Delete` / `Backspace` | Delete selected balloon(s) or cloud |
| `Arrows` / `Shift + Arrows` | Fine / coarse nudge selected balloon(s) |
| `Shift + Click` | Multi-select balloons or table rows (opens Bulk Edit Bar) |
| `Enter` / `Shift + Enter` | Advance / step back in measurement cells (auto-centers in Gage Mode) |
| `Ctrl/Cmd + Wheel` | Cursor-centered zoom |
| `Space + Drag` | Pan viewport (or middle-click drag) |
| `Esc` | Cancel active drag, dismiss auto-detect candidates, or close modal |
| `?` | Open in-app **Help & Reference** (General Use, Keyboard Shortcuts, AI Agents) |

---

## AI Agent & Automation Support (100% Local)

PrintBalloon supports both browser-based and terminal/desktop AI agents without compromising air-gapped print privacy (copy-ready setup snippets are also available in-app under **`?` → AI Agents**):

- **Machine-Readable Docs & Schema:** Served directly at `./llms.txt` and `./balloon-project.schema.json` (Draft 2020-12 JSON Schema for `.balloon.json`).
- **In-Browser Agent API & WebMCP:** Exposes `window.printBalloon` and registers W3C **WebMCP** tools (`navigator.modelContext`) so browser agents can inspect state, parse ASME/ISO 2768/ISO 286 callouts, add/edit balloons, record measurements, import CMM CSVs, run FAIR readiness audits, and trigger local exports.
- **Headless Local CLI:**
  ```bash
  npm run cli -- parse "Ø25 H7"
  npm run cli -- audit ./part.balloon.json --strict
  npm run cli -- import-cmm ./part.balloon.json ./cmm.csv --out ./part_measured.balloon.json
  npm run cli -- export ./part.balloon.json --format as9102 --out ./part_FAIR.xlsx
  npm run cli -- export ./part.balloon.json --format pdf-report --out ./part_report.pdf
  npm run cli -- init --part "PB-1000" --name "Bracket" --callouts "Ø25 H7;4.500 ±.005" --out ./starter.balloon.json
  ```
- **Local MCP Server (Claude Code, Cursor, Gemini CLI, Codex):** *(Optionally set `PRINTBALLOON_MCP_ROOT` in `env` to confine MCP file reads/writes to a specific workspace folder.)*
  ```json
  {
    "mcpServers": {
      "printballoon": {
        "command": "npm",
        "args": ["run", "--silent", "mcp"],
        "cwd": "/path/to/PrintBalloon"
      }
    }
  }
  ```

---

## Local Development

Requires **Node.js 20.19+ or 22+**.

```bash
npm install
npm run dev       # Start local dev server on http://localhost:3000
npm run lint      # Strict TypeScript check (tsc --noEmit)
npm test          # Run Vitest unit & integration test suite
npm run build     # Build static production bundle & PWA into dist/
npm run preview   # Preview production build locally
```

---

## Deploying to GitHub Pages

PrintBalloon is preconfigured for static GitHub Pages deployment (`base: './'` in `vite.config.ts` and an automated workflow in `.github/workflows/deploy.yml`).

1. Push the repository to GitHub (default branch `main`).
2. In your repository, go to **Settings → Pages**.
3. Under **Build and deployment → Source**, select **GitHub Actions**.
4. Push to `main` (or trigger the workflow manually under **Actions → Deploy PrintBalloon to GitHub Pages**).

The workflow automatically runs TypeScript checking, the Vitest test suite, and `npm run build`, then publishes `./dist` to GitHub Pages.

---

## Tech Stack

- **UI & Build:** React 19, TypeScript, Tailwind CSS v4, Vite, `vite-plugin-pwa`, Lucide Icons
- **PDF & OCR:** `pdfjs-dist` (legacy worker build), `pdf-lib`, self-hosted `tesseract.js` WASM
- **Exports & Archiving:** `exceljs`, `jszip`
- **Testing:** Vitest

---

## License

PrintBalloon is dual-licensed:

- **Open Source:** [GNU Affero General Public License v3.0 (AGPL-3.0)](./LICENSE)
- **Commercial License:** Proprietary or closed-source commercial use requires a separate commercial license—please contact `@zadrian9`.
