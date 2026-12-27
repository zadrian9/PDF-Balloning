# AGENTS.md — PrintBalloon Handoff & Engineering Continuity

This document tracks architecture invariants, completed milestones, known browser gotchas, and next-step checklists so any engineer or AI coding session can pick up seamlessly. **Update this file at the end of every milestone or phase.**

---

## 1. Mission & Non-Negotiable Constraints

- **Product:** **PrintBalloon** — a clean-room, 100% client-side technical drawing ballooning and inspection workbench for CAD vector PDFs and scanned raster prints.
- **Zero Backend / Static Hosting:** Must build cleanly to static assets deployable on **GitHub Pages** (`base: './'` in `vite.config.ts`, automated via `.github/workflows/deploy.yml`).
- **Strict Data Privacy (ITAR / Proprietary Prints):** Engineering prints, extracted text, OCR crops, and inspection data must **never** leave the browser. Zero external API calls, zero telemetry, zero remote OCR endpoints, zero external font CDNs (`@fontsource/plus-jakarta-sans` and `@fontsource/ibm-plex-mono` are bundled locally).
- **Source of Truth Spec:** `public/assets/aistudio/PROJECT_SPEC_9d8c76ce.md` (Phases 1–3).

---

## 2. Locked User Preferences

- **Theme:** Light mode default with Light/Dark mode toggle (`@custom-variant dark (&:where(.dark, .dark *));` in `src/index.css`).
- **Workspace Layout:** Resizable **Left/Right (Side-by-Side) split** by default, with one-click toolbar toggle to **Top/Bottom split**.
- **Default Balloon Style:** Red ring (`#DC2626`) with white fill (`#FFFFFF`) and bold red numeral (`#DC2626`) on both SVG overlay and stamped vector PDF exports.
- **Units & Title-Block Tolerances:** **Follows units on the loaded print** (`unitPreference: 'auto'`), scanning PDF vector text on load for Inch vs. Metric cues (`detectPrintUnitsFromText`), with manual override in Settings.

---

## 3. Current Status (Milestone Tracker)

### Phase 1 — Core Ballooning, Hybrid Capture & Exports (MVP) — COMPLETE
- [x] Vite + React 19 + TypeScript (`strict: true`) with `base: './'` and `.github/workflows/deploy.yml`.
- [x] Multi-page PDF & raster image loader (images wrapped into 1-page PDF via `pdf-lib` for a unified pipeline).
- [x] Revision Swap (`Swap Rev`) preserving normalized balloons across PDF updates.
- [x] Interactive `DrawingCanvas` with Select/Drag, Click Balloon, and Hybrid Box Capture (PDF.js vector text first, lazy local `tesseract.js` WASM OCR fallback with `0° / 90° / 270°` orientation).
- [x] Built-in local 2-sheet Sample CAD Print generator (`0°` ANSI B Sheet 1 + `90°` rotated Sheet 2).
- [x] `dimensionParser.ts` supporting qty, Ø/R, symmetric/asymmetric bilateral, inline/stacked limits, angles, decimal title-block lookup, auto print-unit detection, and live `Min`/`Max` recalculation.
- [x] Dual-mode `InspectionTable` (`AS9102 Form 3` Fields 1–4 header + Fields 5–12 grid, `Shop Sheet` toggle, 20-symbol GD&T insert bar, live filter, `Renumber 1..N`, delete).
- [x] 100% local exports: rotation-aware vector ballooned PDF (`pdf-lib`), AS9102 Rev C Form 3 (`.xlsx`), Shop Inspection Sheet (`.xlsx`), CSV, and `.balloon.json` save/load.
- [x] Fixed PDF.js v6 browser compatibility (`pdfjs-dist/legacy/build/pdf.mjs` + legacy worker) and React 19 StrictMode per-canvas render cancellation queue.
- [x] Vitest unit & integration test suite passing (`npm test`).

### Phase 2 — Power Drafting UX, Grouping, ISO 2768 & Resilience — COMPLETE
- [x] **CAD-Grade Viewport Navigation:** `Ctrl/Cmd + Wheel` zoom centered on cursor, Middle-click drag & `Spacebar + Left-drag` pan, plus `Fit Width` / `Fit Page` / `100%` buttons via `DrawingCanvasHandle`.
- [x] **Multi-Select, Alignment & Editing Ergonomics:** Shift+Click & marquee box multi-select, multi-balloon drag, floating contextual toolbar (Align Left/Right/Top/Bottom, Distribute H/V, Group, Re-read Text/OCR, Add Sub), 4 capture box corner resize handles, 80-step **Undo / Redo** (`Ctrl+Z` / `Ctrl+Y` / `Ctrl+Shift+Z`), and global shortcuts (`V`, `B`, `C`, `Delete`/`Backspace`, Arrow / `Shift+Arrow` nudge, `Escape`).
- [x] **Sub-Balloon Grouping & Numbering:** Grouped sub-balloons in decimal (`5.1`, `5.2`) or alpha (`5A`, `5B`) styles (`renumberPreservingGroups`), **Freeze Numbering / Insert Between**, and drag-and-drop row reordering in `InspectionTable`.
- [x] **Smart OCR Auto-Orientation & Parser Upgrades:** `'auto'` OCR mode comparing `270°` vs `90°` confidence on tall vertical capture boxes (`h > w * 1.4`), complete **ISO 2768-1 (`f/m/c/v`) & ISO 2768-2 (`H/K/L`)** lookup tables (`src/utils/iso2768.ts`) integrated into `dimensionParser.ts`, one-click row & whole-drawing Inch ↔ mm conversion (`× 25.4`), and an inline GD&T Feature Control Frame (FCF) Builder.
- [x] **IndexedDB Auto-Save & Crash Recovery:** Debounced (~1s) IndexedDB persistence (`src/state/persistence.ts`) storing project JSON + `originalPdfBytes`, `"Resume previous session?"` banner, and a local Recent Drawings manager on the empty state.
- [x] **Expanded Balloon & Zone Styling:** Vector shapes (`circle`, `hexagon`, `square`, `flag`), fill opacity, font scale, leader styles (`none`, `line`, `arrow`), and ASME/ISO zone border margin calibration rendered identically on the SVG overlay and `pdf-lib` rotation-compensated PDF exports.
- [x] Comprehensive Vitest unit tests covering ISO 2768-1/2 brackets, unit conversion, FCF formatting, alignment/distribution, polygon shapes, arrowheads, rotated non-circular PDF exports, and grouped renumbering.

### Phase 3 — Full AS9102 Rev C FAIR Package, Templates, Diff, Local Auto-Ballooning & Offline PWA — COMPLETE
- [x] **Full 3-Tab AS9102 Rev C FAIR Package:** `FairFormsModal.tsx` (`Form 1` Part Accountability + Sub-Assemblies, `Form 2` Materials/Processes/Functional Tests, `Shop Template`) and `generateAs9102FullFairWorkbook` exporting a 3-worksheet `.xlsx` where Form 2 & Form 3 Fields 1–4 stay formula-linked (`'Form 1 - Part Accountability'!A3`, etc.) to Form 1, with Delta FAIR (`Added` / `Modified` / `Deleted`) highlighting and strikethrough.
- [x] **Customizable Shop Floor Inspection Templates:** Configurable `N = 1, 3, 5, 10` measured sample columns, column visibility/renaming, live Excel `IF(AND(MIN(...), MAX(...)))` Pass/Fail status formulas, Excel conditional formatting highlighting out-of-tolerance values in red, and `.template.json` export/import.
- [x] **Revision Swap Visual Diff Overlay:** Swapping a PDF revision retains the prior revision in memory and composites it over the current sheet via `mix-blend-mode: multiply` (Rev A red vs. Rev B cyan) with opacity slider, quick toggle, and `Added` / `Modified` / `Deleted` Delta FAIR status tagging rendered consistently on both the SVG overlay and exported vector PDFs.
- [x] **Local Auto-Ballooning (Zero Cloud / Zero Telemetry):**
  - *Tier A (Vector PDFs):* `detectVectorCalloutCandidates` (`src/utils/autoBalloon.ts`) scans either a user-dragged `Auto Area (A)` or the full active sheet (`Auto Page`), strips border zone labels and title-block boilerplate, spatially clusters stacked asymmetric tolerances/limits/prefixes into single callouts across `0°` and rotated pages, and previews clickable ghost candidates for review before committing.
  - *Tier B (Pluggable Provider Registry):* `AutoDetectProvider` interface (`registerAutoDetectProvider`) with built-in local connected-component scan fallback (`localScanAutoDetectProvider`) and clean extension hook for future lazy-loaded ONNX Runtime Web / Rust WASM models.
- [x] **Offline-First PWA Compliance:** `vite-plugin-pwa` with precached app shell + local fonts + PDF.js worker, relative `./` manifest paths for GitHub Pages subpath safety, valid PNG icons (`192x192`, `512x512`, `maskable`, `180x180` Apple touch icon), in-app `PWAInstallButton` (Chromium prompt + iOS Safari guide), and `OfflineIndicator` banner.

### Pro Extras (Post-Phase 3 Enhancements) — COMPLETE
- [x] **Sauvola Adaptive + CAD Line-Removal Scan Detector (`src/utils/scanDetector.ts`):** O(1) integral-image Sauvola local adaptive thresholding for unevenly illuminated scans, morphological horizontal/vertical run-length CAD line removal (`stripLongCadLines`), stacked-region text clustering, and an in-app **Local Auto-Ballooning Engine** selector (`Auto`, `Vector PDF Only`, `Sauvola + Line Strip`) in Settings.
- [x] **Custom Balloon Style Presets (`src/utils/stylePresets.ts`):** 5 built-in engineering presets (`ASME Red Ring`, `Aerospace Solid Red`, `QA Blueprint Hex`, `Critical Inspection Flag`, `High-Contrast Ink Square`) with live miniature SVG badges, save/delete custom presets persisted in `localStorage`, and `.json` team Import/Export.
- [x] **Multi-Sheet Batch Export & Complete FAIR Package ZIP (`src/utils/exportBatch.ts`):** Local browser-side `jszip` bundling for **Full Inspection Package (`.zip`)** (all-sheets vector PDF, `sheets/` individual per-sheet vector PDFs, 3-tab AS9102 FAIR `.xlsx`, Shop Sheet `.xlsx`, CSV, and `.balloon.json`), **Batch Per-Sheet PDFs (`.zip`)**, and **Current Sheet Only (PDF)**.
- [x] **Full-App Audit Hardening:** Live editable `Measured 1..N` columns + in-table `PASS/FAIL` & out-of-tolerance highlights in Shop Sheet mode (`results` synced to `measuredValues[0]`), complete AS9102 Form 2 fields (`Code`, `Func. Test #`, `Comments`, `Prepared By/Date`) in `FairFormsModal`, click-to-center balloon viewport scrolling (`focusBalloon`), safe multi-sheet Revision Diff bounds checking, `PDFDocumentProxy.destroy()` memory cleanup, odd-spread stacked-limit precision fix (`midDec`), surface roughness `0..max` limit extraction, and unilateral Min/Max Excel Pass/Fail formulas.

### Phase 4 — Production QA Suite (7 Robustness Additions) — COMPLETE
1. [x] **100% Air-Gapped Self-Hosted OCR Bundle:** Serve `tesseract.js` worker (`worker.min.js`), WASM core (`tesseract-core-*.wasm.js`), and `eng.traineddata.gz` locally from `public/ocr/` (precached by PWA Workbox) so even first-run OCR makes zero external CDN requests.
2. [x] **Title-Block Auto-Extractor (`src/utils/titleBlockExtractor.ts`):** Automatically extract Part Number, Part Name, Drawing Number, Revision, Material, and Finish/Special Process from PDF title-block vector text on file load to pre-populate AS9102 Form 1 & Form 2 (plus an on-demand extract button in `FairFormsModal`).
3. [x] **CMM / Gage CSV Results Import (`src/utils/cmmImport.ts`):** RFC-4180 CSV/TSV importer matching CMM/Keyence/Mitutoyo exports by Characteristic No. into Form 3 `Results` and Shop `Meas 1..N` columns (auto-scaling sample count as needed, fully undoable).
4. [x] **Inspection Completion & Quality Summary Bar:** Compact metrics bar above `InspectionTable` displaying `% Inspected`, `Pass`, `Fail`, `Open NCR`, and `Critical/Key` counts with one-click filter chips (`All`, `Unmeasured`, `Failed`, `Critical/Key`, `Delta`).
5. [x] **Manual Leader Arrowhead & Revision Cloud Markups:** Draggable leader arrow target (`leaderTarget`) for manual balloons without capture boxes, plus a `Cloud (R)` tool to place scalloped engineering Revision Clouds (persisted in `.balloon.json`/IndexedDB and stamped as true vector paths onto exported PDFs).
6. [x] **Inline "Re-parse" Button & Expanded Dimension Parser:** One-click inline re-parse button inside the `Requirement` cell after manual edits, plus parser support for European comma decimals (`12,5 ±0,1`), chamfers (`.030 X 45°`, `C0.5`), ASME boxed BASIC dimensions (`[25.00]`, `BASIC`), and unilateral `MAX`/`MIN` callouts (`R.030 MAX`, `.015 MIN`).
7. [x] **Multi-Sheet Thumbnail Drawer & Keyboard Shortcuts Modal (`?`):** Collapsible sheet thumbnail sidebar with lazy-rendered previews and per-sheet balloon/fail indicators, plus a `?` keyboard shortcut reference modal.
8. [x] **Post-Phase 4 Full Audits & Hardening (Passes 1–4):** Restrict table row drag-to-reorder to the grip handle so text selection inside cell inputs works natively; sync FCF Builder `featureType` updates to the exact inserted balloon; support European comma-decimal manual measurements in live PASS/FAIL evaluation and Shop Sheet Excel numeric parsing; align AS9102 Form 3 Excel Field 9 (`Results`) fallback and Shop Sheet cached Pass/Fail with visible limit columns; neutralize leading-space CSV formula triggers while preserving signed tolerances; clamp auto-detected boxes within `0..1`, clamp scan `drawImage` source bounds, and fix `270°` vertical vector text anchor; guard Undo/Redo behind Settings/Shortcuts modals, ignore Alt+key tool switches, and clean up splitter drag on `pointercancel`/`blur`; gate revision-cloud, balloon, and leader-handle pointer capture to Select mode with `pointercancel`/`window.blur` cleanup; clear inline thumbnail canvas sizing in `SheetThumbnailDrawer`; add PNG raster fallback with `bitmap.close()` cleanup in `wrapImageFileAsPdf`; clear Revision Cloud selection on auto-commit; align modal backdrop dismissal to `onMouseDown`; retry-safe OCR worker singleton + crop upscale cap; WinAnsi-safe PDF label sanitization; strict hex-color & coordinate sanitization on `.balloon.json`/preset imports; full `fairForm1`/`fairForm2` Undo/Redo; Form 1 Field 26; `MAX R` / `MIN Ø` & `C1045` chamfer guards; and safe IndexedDB handle cleanup.

### Phase 5 — Shop-Floor & Metrology Power Suite (5 Additions) — COMPLETE
1. [x] **USB Digital Gage / Rapid Inspection Mode:** `Gage Mode` toggle in `InspectionTable` enabling `Enter` / `Shift+Enter` auto-advance down measurement columns (and across Shop Sheet `Meas 1..N` columns) while automatically switching sheets and panning/centering the active balloon on the drawing canvas for keyboard-wedge calipers and micrometers.
2. [x] **Pre-Export AS9102 FAIR Readiness Audit (`src/utils/fairReadiness.ts`, `FairReadinessModal.tsx`):** One-click QA audit checking Form 1–2 headers, Partial FAI justification, duplicate/blank/skipped balloon numbers, `FAIL` readings missing NCR #, unmeasured Critical/Key/Safety characteristics, missing tooling, and Form 1 Field 19 `faiComplete` conflicts, with readiness score %, click-to-jump remediation, and quick-export buttons.
3. [x] **ISO 286-1/2 Hole & Shaft Fit Lookup (`src/utils/iso286.ts`):** Complete local ISO 286 lookup tables up to `500 mm` (`IT5–IT12`, holes `C–S`, shafts `c–s`, including ISO 286 $\Delta$ rules and fine `c/r/s` sub-steps) integrated into `dimensionParser.ts` for callouts like `Ø25 H7`, `12 g6`, `20 JS7`, and `Ø50 H7/g6`.
4. [x] **Per-Sheet Rotate (`90° CW / CCW`):** Toolbar sheet rotation controls (`rotateCurrentSheet` + `rotatePdfPageBytes` + `rotateNormalizedPoint`/`Rect`) that update the active PDF page's native `/Rotate` entry while transforming all balloons, capture boxes, leader targets, zones, and revision clouds on that sheet in sync.
5. [x] **Printable Vector PDF FAIR & Shop Report (`src/utils/exportPdfReport.ts`):** Multi-page landscape Letter vector PDF summary report (Page 1 Form 1 + Form 2 + KPIs + sign-off boxes, Page 2+ paginated Form 3/Shop characteristic table with PASS/FAIL badges and GD&T ASCII-safe text), available standalone and bundled inside Full Inspection Package `.zip`.

### Phase 6 — AI Agent, WebMCP, Headless CLI & Local MCP Support — COMPLETE
1. [x] **Machine-Readable Docs & Schema:** Published `public/llms.txt` (linked in `index.html`) and Draft 2020-12 `public/balloon-project.schema.json` (both precached by PWA Workbox).
2. [x] **In-Browser Agent API & WebMCP (`src/utils/agentBridge.ts`):** Mounted `window.printBalloon` and auto-registered 10 W3C WebMCP tools on `navigator.modelContext` (when available) with clean teardown and live store controller ref.
3. [x] **Local Headless CLI & Zero-Dependency MCP Server (`src/cli/`):** Added shared pure headless tools (`agentTools.ts`), `npm run cli` (`printballoon-cli.ts`), and stdio JSON-RPC 2.0 `npm run mcp` (`printballoon-mcp.ts`) for Claude Code, Cursor, Gemini CLI, and Codex.
4. [x] **Toolbar Responsive Overflow Fix (`Toolbar.tsx`, `src/index.css`):** Locked Left/Right toolbar groups with `shrink-0`, made Center `flex-1 min-w-0 overflow-x-auto no-scrollbar`, defined `.no-scrollbar`, and tightened responsive label breakpoints so buttons never overlap or clip `Export`.
5. [x] **Public Repo & GitHub Pages CI Readiness:** Added `README.md`, updated `.github/workflows/deploy.yml` to Node 22 with lockfile-tolerant `npm ci` / `npm install`, added `dev-dist/` and `.aistudio/` to `.gitignore`, and removed the conflicting `esbuild` devDependency so clean CI installs succeed.
6. [x] **In-App Help & Reference Modal (`ShortcutsModal.tsx`, `Toolbar.tsx`):** Expanded the `?` modal into a 3-tab reference (**General Use** 5-step workflow + callout syntax cheatsheet + privacy overview, **Keyboard Shortcuts**, and **AI Agents** with direct `./llms.txt` & `./balloon-project.schema.json` links plus copy-ready `window.printBalloon`, CLI, and MCP config snippets).
7. [x] **Pre-Ship Full Audit & Hardening:** Aligned `public/balloon-project.schema.json` 1:1 with `ProjectFileV1` (`version`, `shopTemplate.name`, `decimal.x1..x4`, `zoneGrid.margins`, `balloonStyle.radiusPx`/`strokeColor`/`showCaptureBoxes`), enforced strict mutable field allowlist in `agentBridge.updateBalloon`, fixed synchronous consecutive `addProgrammaticBalloon` numbering, excluded `Deleted` Delta items from `fairReadiness` & PDF report KPI denominators, mapped `⌴`/`⌵`/`↧` in PDF reports, added optional `PRINTBALLOON_MCP_ROOT` path confinement + sequential stdio queue in `printballoon-mcp.ts`, switched `vite.config.ts` to `import.meta.dirname` with Workbox `globIgnores` for `assets/aistudio/`, and set `package.json` to `printballoon@1.0.0`.
8. [x] **Bulk Edit, PDF Report Branding & Customizable Diagonal Watermarks:** Added contextual **Multi-Row Bulk Edit Bar** in `InspectionTable` (`Select N` filtered rows + one-step undoable `bulkUpdateBalloons` for Designator, Tooling, and Delta Status), local **Company Logo** (canvas-downscaled PNG/JPEG with strict base64 validation—zero SVG/script URLs) & **Custom Header Stamp** embedded on Page 1 of `exportPdfReport.ts`, and **Customizable Diagonal Watermarks** (presets, custom text, color, `5%–35%` opacity, independent toggles) stamped cleanly across both rotation-aware Ballooned Drawing PDFs (`0°/90°/180°/270°` in `exportPdf.ts`) and Printable FAIR PDF Reports (`exportPdfReport.ts`), persisted across `localStorage`, IndexedDB, `.balloon.json`, and `window.printBalloon`.
9. [x] **V1.0 Final Audit & Documentation Sync:** Fixed React 19 synchronous match-counting and enum validation in `bulkUpdateBalloons` (preventing no-op undo snapshots), intersected Bulk Edit selection against live `balloons` with auto-reset and `Enter`-to-apply tooling in `InspectionTable`, rejected SVG/`>10 MB` logo files upfront with `maxLength={160}` header note alignment in `SettingsModal`, added strict argument/branding sanitization in `agentBridge.ts`, expanded Vitest coverage to 81 tests across 9 suites, and synced `README.md`, `AGENTS.md`, and the in-app `?` Help & Reference modal for V1.0 release.

---

## 4. Critical Engineering Gotchas (Do Not Regress!)

1. **Always use PDF.js `legacy` build (`pdfjs-dist/legacy/build/pdf.mjs` + `pdfjs-dist/legacy/build/pdf.worker.min.mjs?url`):**
   - `pdfjs-dist@6.5+` default build calls TC39 ES2026 `Map.prototype.getOrInsertComputed` unpolyfilled, which breaks PDF loading in browsers without native ES2026 support. The `legacy` build bundles Mozilla's official polyfills and works universally.
2. **Never detach `originalPdfBytes`:**
   - Always pass `originalPdfBytes.slice()` to `pdfjsLib.getDocument({ data })`, `PDFDocument.load(...)`, and IndexedDB `store.put(...)`.
3. **Serialize per-canvas `page.render()` with `renderTask.cancel()`:**
   - React 19 `<StrictMode>` runs `useEffect` twice on mount. `pdfEngine.ts` uses `activeCanvasRenders` (`WeakMap<HTMLCanvasElement, ActiveCanvasRender>`) to cancel and await any prior `RenderTask` before calling `page.render({ canvas, viewport, background: '#FFFFFF', transform })`. Never pass both `canvas` and `canvasContext` in `pdfjs-dist` v6. Both `canvasRef` and `prevCanvasRef` (diff overlay) share this safe per-canvas queue.
4. **DPR clamping for D/E-size engineering prints:**
   - `renderPdfPageToCanvas` clamps `effectiveDpr` so `maxSide <= 8192` and `area <= 32_000_000`.
5. **Normalized `0..1` visual top-left coordinates & 4-angle PDF rotation math:**
   - All balloons and capture boxes live in normalized `0..1` visual top-left space (`src/utils/coordinateMath.ts`).
   - Vector PDF export (`src/utils/exportPdf.ts`) compensates both point coordinates, polygon shapes, arrowheads, AND text rotation/centering for `0°`, `90°`, `180°`, and `270°` `/Rotate` pages.
6. **Relative GitHub Pages paths & Offline PWA:**
   - Keep `base: './'` in `vite.config.ts`, relative `./` manifest `id`/`start_url`/`scope`/icons, and `?url` worker imports so `dist/index.html` emits `./assets/...` and `./manifest.webmanifest` with zero 404s under `/<repo>/` subpaths. Keep Workbox strictly offline with zero external CDN runtime caches.
7. **Do not pin legacy `esbuild` alongside Vite 8.4+:**
   - `vite@8.4+` declares `peerOptional esbuild@"^0.27.0 || ^0.28.0"`. Pinning an older `esbuild` (such as `^0.25.0`) in `package.json` causes `npm install` to fail with `ERESOLVE` on GitHub Actions. Let Vite manage its own bundler dependencies.

---

## 5. Key File Map

- `README.md` & `.github/workflows/deploy.yml` — Public project documentation (features, keyboard shortcuts, AI agent/CLI/MCP usage, local dev) and Node 22 GitHub Pages deployment workflow.
- `public/ocr/` — Self-hosted, air-gapped Tesseract OCR assets (`worker.min.js`, `tesseract-core-*-lstm.wasm.js`, `eng.traineddata.gz`), precached locally by PWA Workbox with zero external CDN requests.
- `src/types.ts` — Core schemas (`BalloonItem` with optional `leaderTarget`, `RevisionCloud`, `BalloonDeltaStatus`, `FairHeader`, `FairForm1Data`, `FairForm2Data`, `ShopTemplateConfig`, `ExportBrandingConfig`, `BulkBalloonPatch`, `AutoDetectCandidate`, `ToleranceDefaults`, `ZoneGridConfig`, `BalloonStyle`, `NumberingConfig`, `StoredSessionRecord`, `ProjectFileV1`).
- `src/state/useProjectStore.ts` — Central workspace state, 80-step Undo/Redo history (including `revisionClouds`, manual leaders & `bulkUpdateBalloons`), `exportBranding` state + localStorage/IndexedDB sync, multi-select/alignment/grouping, print unit & title-block auto-extraction, per-sheet rotation (`rotateCurrentSheet`), programmatic agent actions (`loadProjectJsonText`, `importCmmCsvText`, `addProgrammaticBalloon`), CMM CSV import, inline re-parse, live Min/Max recalc, Revision Diff state, Auto-Ballooning candidate review state, IndexedDB auto-save, theme/layout persistence.
- `src/state/persistence.ts` — `.balloon.json` serialization/validation (including Form 1, Form 2, Shop Template, strict `sanitizeExportBranding`, Delta tags, manual leaders, Revision Clouds) and local IndexedDB crash-recovery / recent sessions database.
- `src/utils/iso2768.ts` & `src/utils/iso286.ts` — Complete ISO 2768-1/2 general tolerance tables and ISO 286-1/2 hole & shaft fit calculators (`H7`, `g6`, `JS7`, `K7`, `P7`, `H7/g6` up to `500 mm`).
- `src/utils/coordinateMath.ts` — Normalized transforms, `0°/90°/180°/270°` PDF math, per-sheet `±90°` point/rect rotation (`rotateNormalizedPoint`/`Rect`), perimeter & point leader segments, arrowhead wings, scalloped revision cloud SVG paths (`buildRevisionCloudPath`), polygon shape vertices, alignment/distribution math, drawing zone lookup.
- `src/utils/dimensionParser.ts` — Callout regex/grammar parser (including ISO 286 fits, European comma decimals, chamfers, ASME boxed BASIC dims, prefix/suffix `MAX`/`MIN`), ASME decimal & ISO 2768 lookup, unit auto-detection, Inch ↔ mm conversion (`× 25.4`), GD&T FCF formatter, live Min/Max math.
- `src/utils/fairReadiness.ts` — Shared sample pass/fail evaluator (`evaluateBalloonSamples`) and pre-export AS9102 FAIR readiness audit engine (`evaluateFairReadiness`).
- `src/utils/titleBlockExtractor.ts` — Vector PDF title-block heuristic extractor mapping Part No., Part Name, Drawing No., Rev, Material, and Finish/Special Process into AS9102 Form 1 & Form 2.
- `src/utils/cmmImport.ts` — RFC-4180 CSV/TSV parser and Characteristic No. normalizer/matcher merging CMM/gage inspection readings into Form 3 and Shop Sheet sample columns.
- `src/utils/autoBalloon.ts` & `src/utils/scanDetector.ts` — Tier A local vector PDF callout detector, Tier B Sauvola adaptive binarization + CAD line-removal scan detector, and pluggable `AutoDetectProvider` registry.
- `src/utils/stylePresets.ts` — Built-in & custom balloon style preset catalog, `localStorage` persistence, and JSON import/export.
- `src/utils/pdfEngine.ts` — Legacy PDF.js worker loader, image-to-PDF wrapper, per-sheet `/Rotate` mutator (`rotatePdfPageBytes`), serialized DPR-clamped canvas renderer, vector text box extractor, local 2-sheet sample print generator.
- `src/utils/ocrEngine.ts` — Air-gapped lazy `tesseract.js` Web Worker resolving local `./ocr/` paths with `2.5x` upscale, `'auto'` vertical confidence selection (`270°` vs `90°`), `0°/90°/270°` rotation, and Otsu binarization.
- `src/utils/exportPdf.ts`, `src/utils/exportPdfReport.ts` & `src/utils/exportBatch.ts` — `pdf-lib` rotation-aware vector stamping (balloons, manual leaders, scalloped revision clouds, diagonal watermarks), multi-page printable vector PDF FAIR & Shop report generator (with local company logo, custom header stamp, and diagonal watermarks), and `jszip` batch / complete FAIR package ZIP builders.
- `src/utils/exportExcel.ts` — `exceljs` full 3-tab AS9102 Rev C FAIR (Forms 1–3 with cross-sheet synced formulas), customizable Shop Inspection Sheet (`N=1/3/5/10`, live Pass/Fail formulas & OOT conditional formatting), template JSON serializer, and CSV exporter.
- `src/hooks/usePWAInstall.ts` & `src/components/PWAInstallButton.tsx` — Standalone detection, Chromium `beforeinstallprompt` install button, iOS Safari install guide, and offline status indicator.
- `public/llms.txt` & `public/balloon-project.schema.json` — Machine-readable AI agent reference and Draft 2020-12 JSON Schema for `.balloon.json` files.
- `src/utils/agentBridge.ts` — In-browser `window.printBalloon` automation API (including `bulkUpdateBalloons` and `setExportBranding`) and W3C WebMCP (`navigator.modelContext`) tool registration bridge.
- `src/cli/agentTools.ts`, `src/cli/printballoon-cli.ts`, `src/cli/printballoon-mcp.ts` — Local zero-cloud headless CLI (`npm run cli`) and stdio JSON-RPC 2.0 MCP server (`npm run mcp`).
- `src/components/Toolbar.tsx`, `DrawingCanvas.tsx`, `InspectionTable.tsx`, `SheetThumbnailDrawer.tsx`, `SettingsModal.tsx`, `FairFormsModal.tsx`, `FairReadinessModal.tsx`, `ShortcutsModal.tsx` — Main workbench UI (including Multi-Row Bulk Edit Bar, PDF Branding & Watermark settings, USB Digital Gage Mode, FAIR Readiness Audit modal, per-sheet rotation, Quality Summary Bar, inline Re-parse, Revision Cloud editor, multi-sheet thumbnails, and `?` 3-tab Help & Reference modal).

---

## 6. Local-First & GitHub Workflow Compliance

- **License & Git Identity:** Dual-licensed under **GNU AGPLv3** (`LICENSE`) + **Commercial License** (`@zadrian9` in `README.md`), with repo-local git author identity configured.
- **PWA Cache & Auto-Update:** `vite.config.ts` sets `workbox.cacheId: 'printballoon'`, `skipWaiting: true`, `clientsClaim: true`, and `cleanupOutdatedCaches: true`, paired with `registerSW({ immediate: true, onRegisterError })` in `src/main.tsx` and `[hidden] { display: none !important; }` in `src/index.css`.
- **Accessible 3-Tab Help Modal (`?`):** `ShortcutsModal.tsx` shares `WEBMCP_TOOL_NAMES` from `agentBridge.ts` as a single source of truth, displays a live `navigator.modelContext` status badge, supports `ArrowLeft`/`ArrowRight` tab switching, restores focus on close, and includes a clipboard fallback.
- **Dual Local Storage, Storage Meter & Persistence Lock:** `persistence.ts` & `useProjectStore.ts` use a singleton IndexedDB connection (`DB_VERSION = 2`), `visibilitychange`/`pagehide` debounced save flushing, `BroadcastChannel` multi-tab sync, a first-run storage picker modal (`StorageSetupModal.tsx`), optional **Direct Local Folder** (`showDirectoryPicker`) with serialized per-ID writes (`assets/<id>.pdf` + `<id>.printballoon.json`), `window.focus` auto-rescan, and `savedAt` reconciliation, Merge-vs-Replace prompt on `.balloon.json` import, a **Browser Cache Storage Bar**, and **Lock Offline Storage** (`navigator.storage.persist()`).

## 7. Verification Checklist (Run Before Every Commit)

```bash
npx tsc --noEmit                      # Zero strict TypeScript errors
npm test                              # Vitest unit & integration suite (10 suites / 89 tests passing)
npm run cli -- parse "Ø25 H7"         # Local headless CLI smoke check
npm run build                         # Confirm dist/index.html uses relative ./assets/ paths & emits sw.js + manifest.webmanifest
```
