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
- **Workspace Layout:** Resizable **Top/Bottom split** by default (wide landscape print above inspection table), with one-click toolbar toggle to **Side-by-Side split**.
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

### Phase 3 — Full AS9102 Rev C FAIR Package, Templates & Local Automation — NEXT UP
- 3-tab AS9102 FAIR workbook (Forms 1, 2, 3) with synced headers.
- Custom inspection templates (`N=1, 3, 5, 10` measured columns + Excel conditional pass/fail formatting).
- Visual revision diff overlay (`mix-blend-mode: multiply`, Added/Modified/Deleted delta tags).
- Local Tier A vector auto-ballooning + pluggable Tier B `AutoDetectProvider`.
- Offline PWA caching (Service Worker + manifest).

---

## 4. Critical Engineering Gotchas (Do Not Regress!)

1. **Always use PDF.js `legacy` build (`pdfjs-dist/legacy/build/pdf.mjs` + `pdfjs-dist/legacy/build/pdf.worker.min.mjs?url`):**
   - `pdfjs-dist@6.5+` default build calls TC39 ES2026 `Map.prototype.getOrInsertComputed` unpolyfilled, which breaks PDF loading in browsers without native ES2026 support. The `legacy` build bundles Mozilla's official polyfills and works universally.
2. **Never detach `originalPdfBytes`:**
   - Always pass `originalPdfBytes.slice()` to `pdfjsLib.getDocument({ data })`, `PDFDocument.load(...)`, and IndexedDB `store.put(...)`.
3. **Serialize per-canvas `page.render()` with `renderTask.cancel()`:**
   - React 19 `<StrictMode>` runs `useEffect` twice on mount. `pdfEngine.ts` uses `activeCanvasRenders` (`WeakMap<HTMLCanvasElement, ActiveCanvasRender>`) to cancel and await any prior `RenderTask` before calling `page.render({ canvas, viewport, background: '#FFFFFF', transform })`. Never pass both `canvas` and `canvasContext` in `pdfjs-dist` v6.
4. **DPR clamping for D/E-size engineering prints:**
   - `renderPdfPageToCanvas` clamps `effectiveDpr` so `maxSide <= 8192` and `area <= 32_000_000`.
5. **Normalized `0..1` visual top-left coordinates & 4-angle PDF rotation math:**
   - All balloons and capture boxes live in normalized `0..1` visual top-left space (`src/utils/coordinateMath.ts`).
   - Vector PDF export (`src/utils/exportPdf.ts`) compensates both point coordinates, polygon shapes, arrowheads, AND text rotation/centering for `0°`, `90°`, `180°`, and `270°` `/Rotate` pages.
6. **Relative GitHub Pages paths:**
   - Keep `base: './'` in `vite.config.ts` and `?url` worker imports so `dist/index.html` emits `./assets/...` paths with zero 404s under `/<repo>/` subpaths.

---

## 5. Key File Map

- `src/types.ts` — Core schemas (`BalloonItem`, `FairHeader`, `ToleranceDefaults`, `ZoneGridConfig`, `BalloonStyle`, `NumberingConfig`, `StoredSessionRecord`, `ProjectFileV1`).
- `src/state/useProjectStore.ts` — Central workspace state, 80-step Undo/Redo history, multi-select/alignment/grouping, print unit auto-detection, live Min/Max recalc, IndexedDB auto-save, theme/layout persistence.
- `src/state/persistence.ts` — `.balloon.json` serialization/validation and local IndexedDB crash-recovery / recent sessions database.
- `src/utils/iso2768.ts` — Complete ISO 2768-1 (`f/m/c/v` linear, broken edges, angular) and ISO 2768-2 (`H/K/L` flatness/straightness, perpendicularity, symmetry, circular runout) lookup tables.
- `src/utils/coordinateMath.ts` — Normalized transforms, `0°/90°/180°/270°` PDF math, perimeter leader segment, arrowhead wings, polygon shape vertices, alignment/distribution math, drawing zone lookup.
- `src/utils/dimensionParser.ts` — Callout regex/grammar parser, ASME decimal & ISO 2768 lookup, unit auto-detection, Inch ↔ mm conversion (`× 25.4`), GD&T FCF formatter, live Min/Max math.
- `src/utils/pdfEngine.ts` — Legacy PDF.js worker loader, image-to-PDF wrapper, serialized DPR-clamped canvas renderer, vector text box extractor, local 2-sheet sample print generator.
- `src/utils/ocrEngine.ts` — Lazy `tesseract.js` Web Worker with `2.5x` upscale, `'auto'` vertical confidence selection (`270°` vs `90°`), `0°/90°/270°` rotation, and Otsu binarization.
- `src/utils/exportPdf.ts` — `pdf-lib` rotation-aware vector stamping (`circle`, `hexagon`, `square`, `flag`, arrowheads, fill opacity, upright centered numerals, optional boxes).
- `src/utils/exportExcel.ts` — `exceljs` AS9102 Rev C Form 3, Shop Floor Inspection Sheet, and CSV exporters.
- `src/components/Toolbar.tsx`, `DrawingCanvas.tsx`, `InspectionTable.tsx`, `SettingsModal.tsx` — Main workbench UI.

---

## 6. Verification Checklist (Run Before Every Commit)

```bash
npx tsc --noEmit   # Zero strict TypeScript errors
npm test           # Vitest unit & integration suite (all passing)
npm run build      # Confirm dist/index.html uses relative ./assets/ paths
```
