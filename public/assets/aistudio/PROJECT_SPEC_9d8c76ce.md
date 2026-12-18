# PROJECT_SPEC.md — Local Browser Technical Print Ballooner (Phases 1–3)

## 1. Mission & Non-Negotiable Constraints

Build a **clean-room, 100% client-side web application** for ballooning technical engineering drawings (PDFs and raster scans), extracting dimensional requirements, and exporting vector ballooned PDFs, **AS9102 Rev C FAIR** Excel workbooks, and general-purpose shop inspection sheets.

### Hard Constraints
1. **Zero Backend / Static Hosting:** Must build to static assets deployable on **GitHub Pages** (`https://<user>.github.io/<repo>/`) using relative asset paths (`base: './'`).
2. **Strict Data Privacy (ITAR / Proprietary Prints):** Engineering prints, extracted text, and inspection data must **never** leave the user's browser. Zero external API calls, zero telemetry, zero remote OCR endpoints.
3. **Clean-Room Implementation:** Replicate the engineering workflow and capabilities of modern drawing ballooning tools using original architecture, UI, and open-source libraries.
4. **Mixed Print Support:** Must work smoothly on **both CAD-exported vector PDFs** (primary use case) and **scanned/raster PDFs or image prints**.

---

## 2. Architecture & Tech Stack

- **Framework & Build:** Vite + React 19 + TypeScript (`strict: true`).
- **PDF Rendering & Vector Text:** `pdfjs-dist` (Mozilla PDF.js).
- **Vector PDF Stamping (Export):** `pdf-lib` (stamps true vector circles, leader lines, boxes, and text directly onto original PDF bytes without rasterizing the print).
- **Spreadsheet Export:** `exceljs` (browser-compatible `.xlsx` workbook generation with styling, borders, merged cells, and landscape print setup) + native CSV export.
- **On-Device OCR:** `tesseract.js` (WASM running in a Web Worker, lazy-loaded only when vector text extraction returns empty or when explicitly requested).
- **Local Persistence:** `IndexedDB` (auto-save workspace including PDF bytes + project JSON) and `.balloon.json` manual save/load.
- **Optional Phase 3 Acceleration:** Rust/WASM (`wasm-pack` + `vite-plugin-wasm`) for heavy scan image pre-processing (deskew/adaptive threshold/line removal) and/or `onnxruntime-web` (WebGPU/WASM) for local callout region detection.

### Recommended Repository Layout
```text
print-ballooner/
├── .github/workflows/deploy.yml       # Automated GitHub Pages build & deploy
├── index.html
├── package.json
├── tsconfig.json
├── vite.config.ts
└── src/
    ├── vite-env.d.ts
    ├── main.tsx
    ├── index.css
    ├── types.ts
    ├── state/
    │   ├── useProjectStore.ts         # Central state + Undo/Redo history stack
    │   └── persistence.ts             # IndexedDB auto-save & JSON import/export
    ├── utils/
    │   ├── coordinateMath.ts          # Normalized 0..1 <-> viewport <-> rotated PDF pts
    │   ├── dimensionParser.ts         # Callout regex/grammar parser + min/max + unit conversion
    │   ├── iso2768.ts                 # ISO 2768-1 (f/m/c/v) & ISO 2768-2 (H/K/L) lookup tables
    │   ├── pdfEngine.ts               # PDF.js worker, DPR-safe canvas render, vector text box extraction, zone calc
    │   ├── ocrEngine.ts               # Lazy Tesseract.js worker, crop upscale/threshold, 0/90/270 auto-rotation
    │   ├── exportPdf.ts               # pdf-lib vector balloon, leader line, and box stamping
    │   ├── exportExcel.ts             # AS9102 Rev C (Forms 1, 2, 3) + Shop Sheet (.xlsx) + CSV
    │   └── autoBalloon.ts             # Phase 3: Local vector cluster & optional ONNX callout detector
    └── components/
        ├── Toolbar.tsx
        ├── DrawingCanvas.tsx          # High-DPI canvas + crisp SVG overlay, zoom-to-cursor, pan, multi-select
        ├── InspectionTable.tsx        # Split-pane AS9102 Form 3 / Shop Sheet editor + GD&T palette
        ├── FairFormsModal.tsx         # Phase 3: AS9102 Rev C Form 1 & Form 2 editors
        └── SettingsModal.tsx          # Title-block tolerances, ISO 2768, zone grid, balloon styling
```

---

## 3. Core Engineering Specifications & Pitfalls

### 3.1 Coordinate System (Mandatory)
- Store all balloon positions `(x, y)` and capture boxes `{ x, y, w, h }` in **normalized `0.0 .. 1.0` page coordinates** with `(0, 0)` at the **visual top-left** of the rendered page.
- **Why:** Keeps balloons locked at any zoom level, survives PDF revision swaps, and cleanly maps to `pdf-lib` coordinates.
- **PDF Export Rotation Mapping:** `pdf-lib` uses bottom-left user-space coordinates and does not automatically unrotate `drawCircle`/`drawText` relative to `/Rotate`. Map `(nx, ny)` using `page.getRotation().angle`:
  - `0°`: `(nx * W, (1 - ny) * H)`
  - `90°`: `(ny * W, nx * H)`
  - `180°`: `((1 - nx) * W, ny * H)`
  - `270°`: `((1 - ny) * W, (1 - nx) * H)`
- **Leader Line Attachment:** Connect the balloon circle edge (not center) to the **nearest point on the capture box perimeter** (not the center of the text) so leader lines never cross over numbers or dimension text.

### 3.2 Critical Browser & Build Pitfalls to Avoid
1. **PDF.js ArrayBuffer Detachment:** `pdfjsLib.getDocument({ data })` transfers the `ArrayBuffer` to its Web Worker, detaching it. **Always pass `originalPdfBytes.slice()`** to PDF.js so the untouched `originalPdfBytes` remains intact for `pdf-lib` export and IndexedDB auto-save.
2. **Vite + PDF.js Worker on GitHub Pages:** Import the worker via Vite's explicit `?url` suffix:
   ```ts
   import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
   pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
   ```
   Never hardcode `/pdf.worker.js` root paths (breaks on GitHub Pages `/<repo>/` subpaths).
3. **Large Format Prints (D / E Size) Canvas Limit:** Browsers cap `<canvas>` dimensions (typically ~16,384px or ~268M pixels). Clamp `effectiveDpr` during high zoom (`zoom * dpr`) so `canvas.width * canvas.height` stays safely under browser limits (e.g., max side `8192px`).
4. **Hybrid Capture Priority:** On Box Capture:
   - Step 1: Query `page.getTextContent()` via PDF.js, transform item coordinates into viewport space, collect items intersecting the box, sort top-to-bottom (grouping lines within ~6pt) then left-to-right.
   - Step 2: Only if vector text is empty (scanned print or stroked CAD fonts), crop the region from the rendered canvas, upscale `2.5x`, apply contrast/binarization, and run local `tesseract.js` OCR.

### 3.3 Core Data Model (`src/types.ts`)
Must support:
- **BalloonItem:** `id`, `charNo` (string, e.g., `"1"`, `"5.1"`, `"5A"`), `groupId?`, `page` (1-indexed), `x`, `y`, `box?`, `source` (`'manual' | 'pdf-text' | 'ocr' | 'auto'`), plus:
  - **AS9102 Rev C Form 3 Fields:**
    - Field 5: `charNo` (Char. No.)
    - Field 6: `refLocation` (Reference Location, e.g., `Sht 1, Zone B4`)
    - Field 7: `designator` (`'' | 'Critical' | 'Major' | 'Key' | 'Safety' | 'Minor'`)
    - Field 8: `requirement` (Full callout / GD&T / note text)
    - Field 9: `results` (Measured / attribute result)
    - Field 10: `tooling` (Designed / Qualified Tooling or Gauge)
    - Field 11: `ncrNumber` (Nonconformance Number)
    - Field 12: `comments` (Additional Data / Comments)
  - **Structured Dimensional Fields (Shop Sheet & Tolerance Math):**
    - `qty`, `featureType` (`'Linear' | 'Diameter' | 'Radius' | 'Angle' | 'Thread' | 'GD&T' | 'Surface' | 'Note'`), `nominal`, `tolPlus`, `tolMinus`, `min`, `max`, `units` (`'in' | 'mm' | 'deg' | ''`), `inspectionMethod`, `measuredValues: string[]`.
- **AS9102 Rev C Header & Forms 1/2 (Phase 3):**
  - Form 3 Header: `1. Part Number`, `2. Part Name`, `3. Serial Number`, `4. FAIR Identifier`.
  - Form 1 (Part Number Accountability): Part/Drawing/Rev/Org/PO/FAI Type (Full/Partial)/Reason/Sub-assembly index.
  - Form 2 (Product Accountability): Materials, Special Processes, Functional Tests, Specification Numbers, Suppliers, CoC/Cert Numbers.
- **ToleranceDefaults:** `mode` (`'asme-decimal' | 'iso-2768'`), `units` (`'in' | 'mm'`), decimal defaults (`.X`, `.XX`, `.XXX`, `.XXXX`), `angleDeg`, `isoLinearClass` (`'f' | 'm' | 'c' | 'v'`), `isoGeoClass` (`'H' | 'K' | 'L'`).
- **ZoneGridConfig:** `cols: string[]` (default ASME `['8','7','6','5','4','3','2','1']` or configurable `1..8`), `rows: string[]` (default `['D','C','B','A']`), `margins` (optional border inset).

---

## 4. Phased Implementation Roadmap & Acceptance Criteria

Execute sequentially. Do not start the next phase until the current phase compiles cleanly (`tsc -b && vite build`) and meets all acceptance criteria.

---

### PHASE 1 — Core Ballooning, Hybrid Capture & Exports (MVP)

#### Deliverables
1. **Project Scaffolding & GitHub Pages CI:**
   - Vite + React + TypeScript project with `base: './'`.
   - `.github/workflows/deploy.yml` configured for GitHub Pages Actions deployment.
2. **Multi-Page PDF & Image Loader:**
   - Open PDF (multi-page) or PNG/JPG/TIFF-converted raster print (if image, wrap into a 1-page PDF via `pdf-lib` on load so the entire viewer and PDF export pipeline stays unified!).
   - Page navigation (`Prev / Next / Jump to sheet`) and zoom controls.
   - **Swap PDF Revision:** Load a new PDF underneath existing balloons without losing characteristics.
3. **Interactive Drawing Canvas & Balloon Tools:**
   - **Select / Drag tool:** Select balloon, drag balloon freely, highlight corresponding table row (and auto-switch sheet if clicked from table).
   - **Click Balloon tool:** Single click places a numbered balloon and auto-computes drawing zone (`Sht X, Zone Y`).
   - **Box Capture tool:** Click-and-drag box around a callout → extracts PDF vector text or falls back to local `tesseract.js` OCR (with `0° / 90° / 270°` rotation selector), parses dimension/tolerance, places balloon + leader line.
4. **Dimension & Tolerance Parser (`dimensionParser.ts`):**
   - Parse quantity (`2X`, `4 x`), diameter/radius (`Ø`, `R`), symmetric bilateral (`±`, `+/-`), asymmetric bilateral (`+.002/-.001`), limit dimensions (`.248 - .252`), angular (`45° ± 0.5°`), and single nominals with automatic title-block decimal tolerance lookup (`.X`, `.XX`, `.XXX`).
   - Live recalculation of `Min` and `Max` when editing `Nominal`, `+Tol`, or `-Tol`.
5. **Dual-Mode Inspection Table (`AS9102` & `Shop` toggle):**
   - AS9102 Rev C Fields 1–4 header + Fields 5–12 inline-editable table.
   - Shop Sheet view showing `Nominal`, `+Tol`, `-Tol`, `Min`, `Max`, `Units`, `Tooling`.
   - One-click **GD&T symbol insert bar**: `Ø ± ° R ⌖ ⊥ ∥ ⌭ ⏥ ○ ⌓ ⌴ ⌵ ↧ Ⓜ Ⓛ ⌸ ⌹ ↗ ⌰`.
   - Auto-renumber (`1..N`) and delete balloon.
6. **100% Local Exports & Save/Load:**
   - **Vector Ballooned PDF (`pdf-lib`):** Stamps crisp vector circles, centered numbers, leader lines, and optional capture boxes directly onto original PDF pages (rotation-aware).
   - **AS9102 Rev C Form 3 (`.xlsx`):** Formatted landscape worksheet with IAQG Rev C Fields 1–12.
   - **Shop Inspection Sheet (`.xlsx`):** Practical shop-floor inspection sheet with Measured 1/2/3 & Pass/Fail columns.
   - **CSV export** and **Save/Load `.balloon.json`**.

#### Phase 1 Acceptance Criteria
- [ ] `npm run build` succeeds with zero TypeScript or Vite errors.
- [ ] Opening a CAD-exported PDF and dragging a box extracts exact text without triggering Tesseract.
- [ ] Opening a scanned PDF and dragging a box automatically triggers Tesseract WASM and populates the row.
- [ ] Exported PDF retains original vector sharpness and balloons align accurately on both `0°` and `90°/270°` rotated PDF pages.
- [ ] Exported AS9102 Form 3 `.xlsx` opens cleanly in Excel / LibreOffice with all Fields 1–12 intact.

---

### PHASE 2 — Power Drafting UX, Grouping, ISO 2768 & Resilience

#### Deliverables
1. **CAD-Grade Viewport Navigation:**
   - Smooth **Ctrl/Cmd + Wheel zoom centered on cursor**.
   - **Middle-click drag** and **Spacebar + Left-drag** panning.
   - Fit-to-Width, Fit-to-Page, and 100% zoom buttons.
2. **Multi-Select, Alignment & Editing Ergonomics:**
   - Shift+Click or marquee drag (in Select mode) to select multiple balloons.
   - Drag multiple selected balloons together; **Align Left / Right / Top / Bottom** and **Distribute Horizontally / Vertically** toolbar actions.
   - Drag-handle on capture box corners to resize capture box + **Re-read OCR/Text** button on any selected balloon.
   - **Undo / Redo stack** (`Ctrl+Z` / `Ctrl+Y`, at least 50 steps).
   - Full keyboard shortcuts: `V` (Select), `B` (Click Balloon), `C` (Box Capture), `Delete/Backspace` (Delete selected), `Arrow keys` (nudge balloon), `Escape` (deselect/cancel).
3. **Sub-Balloon Grouping & Numbering Controls:**
   - Support grouped balloons for multi-part callouts or GD&T frames: decimal (`5.1`, `5.2`) or alpha (`5A`, `5B`) numbering styles.
   - **Insert Between / Freeze Numbering** toggle so deleting balloon #4 does not scramble downstream FAIR numbers unless user explicitly clicks Renumber.
   - Reorder rows via drag-and-drop in the inspection table.
4. **Smart OCR Auto-Orientation & Parser Upgrades:**
   - Add `"Auto"` OCR orientation mode: for tall narrow capture boxes (`h > w * 1.4`), automatically run `270°` (standard ASME upward-reading vertical text) and `90°`, keeping the higher-confidence result.
   - **ISO 2768-1 (f/m/c/v) & ISO 2768-2 (H/K/L)** tolerance lookup tables selectable in Settings alongside ASME decimal defaults.
   - One-click **Inch ↔ Millimeter conversion** (per row or whole drawing, scaling nominal/tolerances/min/max accurately by `25.4`).
   - Support **Note / GD&T Feature Control Frame builder** (quick-assemble `[Symbol | Tol | Datum A | Datum B | Datum C]` into clean requirement text).
5. **IndexedDB Auto-Save & Crash Recovery:**
   - Automatically persist current project state + PDF binary in `IndexedDB` (debounced ~1s).
   - Prompt `"Resume previous session?"` on page reload; support a local "Recent Drawings" list with one-click clear.
6. **Configurable Zone Grid & Balloon Styling:**
   - Settings modal to customize zone grid (`rows`, `cols`, direction, border margins), balloon shape (`circle`, `hexagon`, `square`, `flag`), fill opacity, font size, leader style (`none`, `line`, `arrow`), and hide/show capture boxes on export.

#### Phase 2 Acceptance Criteria
- [ ] Refreshing the browser restores the exact PDF and all balloons from IndexedDB without re-uploading.
- [ ] Multi-selecting 5 balloons and clicking "Align Left" + "Distribute Vertically" produces clean vertical alignment on both canvas and exported PDF.
- [ ] Tall vertical scanned dimensions are read accurately in Auto OCR mode without manual rotation switching.
- [ ] ISO 2768-m tolerance lookup correctly assigns tolerances across standard nominal size brackets (e.g., `0.5–3`, `3–6`, `6–30`, `30–120`, `120–400`, `400–1000`, `1000–2000`).
- [ ] Unit tests cover `dimensionParser.ts`, `iso2768.ts`, and `coordinateMath.ts` (all 4 PDF rotations).

---

### PHASE 3 — Full AS9102 Rev C FAIR Package, Templates & Local Automation

#### Deliverables
1. **Complete 3-Form AS9102 Rev C FAIR Workbook:**
   - Add tabbed modal/drawer editors for **Form 1 (Part Number Accountability)** and **Form 2 (Product Accountability — Materials, Special Processes, Functional Tests)**.
   - Export a single formatted **3-tab `.xlsx` workbook** (`Form 1`, `Form 2`, `Form 3`) with cross-linked header fields (Part Number, Part Name, Serial Number, FAIR Identifier auto-synced across all 3 sheets).
2. **Custom Inspection Sheet Templates:**
   - Allow users to configure column visibility, custom column headers, and sample-size columns (e.g., `N=1, 3, 5, 10` measured columns with Excel conditional formatting highlighting out-of-tolerance values against `Min`/`Max` formulas!).
   - Export/import template presets as JSON.
3. **Revision Swap Assist (Visual Diff Overlay):**
   - When using **Swap PDF Revision**, optionally render the previous PDF revision in translucent red and the new revision in translucent cyan/blue (`mix-blend-mode: multiply`) so engineers can immediately spot moved/changed dimensions and drag affected balloons to new positions.
   - Allow marking characteristics as `Added`, `Modified`, or `Deleted` (highlighted in balloon color & comments for Delta FAIRs).
4. **Local Auto-Ballooning (Area & Whole-Page):**
   - **Tier A — Vector PDF Auto-Detect (Zero extra model weight):** Analyze PDF.js `getTextContent()` items on the current page (or user-drawn region), filter out title block & border zone margins, cluster adjacent dimension tokens (e.g., stacked tolerances `+0.002 / -0.001` next to `.500`, prefixes like `2X Ø`), and propose candidate balloons for one-click review/accept/reject.
   - **Tier B — Optional Scan Assist (Modular Hook):** Provide a clean pluggable interface (`AutoDetectProvider`) supporting optional lazy-loaded `onnxruntime-web` (WebGPU/WASM) or a Rust/WASM (`wasm-pack`) image pre-processor (Sauvola adaptive binarization + connected-component text clustering) for scanned drawings, keeping initial app load lightweight.
5. **Offline PWA Support:**
   - Add `vite-plugin-pwa` (or clean Service Worker + manifest) caching app shell and Tesseract WASM/eng traineddata locally so engineers on air-gapped shop-floor laptops or tablets can launch the app completely offline after first load.

#### Phase 3 Acceptance Criteria
- [ ] One-click AS9102 export generates a compliant 3-tab `.xlsx` (`Form 1`, `Form 2`, `Form 3`) with live Excel `IF` / conditional-formatting pass-fail checks on numeric shop sheets.
- [ ] Revision diff overlay clearly highlights geometry/text deltas between Rev A and Rev B PDFs while keeping balloon dragging responsive.
- [ ] Area Auto-Ballooning on a CAD-exported PDF clusters stacked tolerances into single callouts rather than creating duplicate balloons per line, and ignores border zone labels/title block.
- [ ] App works with network disabled (Offline mode in DevTools) after initial visit.

---

## 5. Verification & Quality Bar

Before considering any phase complete, the agent must run and pass:
1. **Static Checks:** `npx tsc --noEmit` and `npm run build` (must emit relative `./assets/...` paths in `dist/index.html`).
2. **Automated Unit Tests (`vitest`):**
   - `dimensionParser.test.ts`: symmetric, asymmetric, limit dims, `4X Ø.500 +.002/-.001`, angles, decimal defaults, inch↔mm conversion.
   - `iso2768.test.ts`: boundary conditions for classes `f`, `m`, `c`, `v` and `H`, `K`, `L`.
   - `coordinateMath.test.ts`: round-trip accuracy for `0°`, `90°`, `180°`, `270°` PDF page rotations and leader-line box-perimeter intersection.
3. **Zero External Network Calls Check:** Verify via browser Network tab that opening a PDF, capturing text, running OCR (after WASM asset load from local/bundled origin), and exporting PDF/XLSX sends **zero** drawing data to any external server.
4. **GitHub Pages Smoke Test:** Serve `dist/` under a nested subpath (e.g., `/print-ballooner/`) via `vite preview` to confirm PDF.js worker, CSS, and WASM assets resolve with zero 404s.