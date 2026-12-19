export interface NormalizedPoint {
  x: number;
  y: number;
}

export interface NormalizedRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export type BalloonSource = 'manual' | 'pdf-text' | 'ocr' | 'auto';

export type BalloonDeltaStatus = '' | 'Added' | 'Modified' | 'Deleted';

export type CharDesignator = '' | 'Critical' | 'Major' | 'Key' | 'Safety' | 'Minor';

export type FeatureType =
  | 'Linear'
  | 'Diameter'
  | 'Radius'
  | 'Chamfer'
  | 'Angle'
  | 'Thread'
  | 'GD&T'
  | 'Surface'
  | 'Note';

export type DrawingUnit = 'in' | 'mm' | 'deg' | '';

export type PrintUnitMode = 'auto' | 'in' | 'mm';

export type ToolMode = 'select' | 'balloon' | 'box' | 'auto-area' | 'cloud';

export type OcrRotation = 'auto' | 0 | 90 | 270;

export type TableMode = 'as9102' | 'shop';

export type SplitOrientation = 'horizontal' | 'vertical';

export type ThemeMode = 'light' | 'dark';

export type SubNumberStyle = 'decimal' | 'alpha';

export type AlignmentKind = 'left' | 'right' | 'top' | 'bottom';

export type DistributionKind = 'horizontal' | 'vertical';

export interface BalloonItem {
  id: string;
  charNo: string;
  groupId?: string;
  page: number; // 1-indexed
  x: number; // 0..1 visual top-left
  y: number; // 0..1 visual top-left
  box?: NormalizedRect;
  leaderTarget?: NormalizedPoint; // Optional manual leader arrowhead anchor (0..1 visual space)
  source: BalloonSource;
  deltaStatus?: BalloonDeltaStatus;

  // AS9102 Rev C Form 3 Fields (Field 5 is charNo)
  refLocation: string; // Field 6
  designator: CharDesignator; // Field 7
  requirement: string; // Field 8
  results: string; // Field 9
  tooling: string; // Field 10
  ncrNumber: string; // Field 11
  comments: string; // Field 12

  // Structured Dimensional Fields (Shop Sheet & Tolerance Math)
  qty: string;
  featureType: FeatureType;
  nominal: string;
  tolPlus: string;
  tolMinus: string;
  min: string;
  max: string;
  units: DrawingUnit;
  inspectionMethod: string;
  measuredValues: string[];
}

export interface FairHeader {
  partNumber: string; // Field 1
  partName: string; // Field 2
  serialNumber: string; // Field 3
  fairIdentifier: string; // Field 4
}

// ---------------------------------------------------------------------------
// Phase 3: AS9102 Rev C Form 1 (Part Number Accountability) & Form 2
// ---------------------------------------------------------------------------

export interface FairSubAssemblyItem {
  id: string;
  partNumber: string; // Field 15
  partName: string; // Field 16
  partType: string; // Field 17 (Detail / Sub-Assembly / COTS / Standard)
  supplier: string; // Supplier / Organization
  fairIdentifier: string; // Field 18
}

export interface FairForm1Data {
  partRevisionLevel: string; // Field 5
  drawingNumber: string; // Field 6
  drawingRevisionLevel: string; // Field 7
  additionalChanges: string; // Field 8
  mfgProcessRef: string; // Field 9
  organizationName: string; // Field 10
  supplierCode: string; // Field 11
  poNumber: string; // Field 12
  detailOrAssembly: 'Detail' | 'Assembly'; // Field 13
  faiType: 'Full' | 'Partial'; // Field 14
  baselinePartNumber: string; // Field 14b (Partial FAI baseline)
  partialFaiReason: string; // Field 14c (Reason for Partial / Delta FAI)
  subAssemblies: FairSubAssemblyItem[]; // Fields 15-18
  faiComplete: boolean; // Field 19
  comments: string; // Field 20
  preparedBy: string; // Field 21
  preparedDate: string; // Field 22
  reviewedBy: string; // Field 23
  reviewedDate: string; // Field 24
  customerApprovedBy: string; // Field 25
  customerApprovedDate: string; // Field 26
}

export type Form2Category = 'Material' | 'Special Process' | 'Functional Test';

export interface FairForm2Item {
  id: string;
  category: Form2Category;
  name: string; // Field 5: Material or Process Name
  specification: string; // Field 6: Specification Number
  code: string; // Field 7: Code
  supplier: string; // Field 8: Supplier
  customerApproval: 'Yes' | 'No' | 'N/A'; // Field 9: Customer Approval Verification
  certNumber: string; // Field 10: Certificate of Conformance Number
  functionalTestNo: string; // Field 11: Functional Test Procedure Number
  acceptanceReportNo: string; // Field 12: Acceptance Report Number
  comments: string; // Field 13: Comments
}

export interface FairForm2Data {
  items: FairForm2Item[];
  preparedBy: string;
  preparedDate: string;
}

// ---------------------------------------------------------------------------
// Phase 3: Customizable Shop Inspection Sheet Templates
// ---------------------------------------------------------------------------

export type ShopSampleCount = 1 | 3 | 5 | 10;

export type ShopColumnKey =
  | 'charNo'
  | 'refLocation'
  | 'qty'
  | 'featureType'
  | 'requirement'
  | 'nominal'
  | 'tolPlus'
  | 'tolMinus'
  | 'min'
  | 'max'
  | 'units'
  | 'tooling'
  | 'deltaStatus'
  | 'comments';

export interface ShopTemplateColumn {
  key: ShopColumnKey;
  label: string;
  visible: boolean;
}

export interface ShopTemplateConfig {
  name: string;
  sampleCount: ShopSampleCount;
  includePassFailFormula: boolean;
  highlightOutOfTolerance: boolean;
  columns: ShopTemplateColumn[];
}

// ---------------------------------------------------------------------------
// Phase 3: Local Auto-Ballooning Candidate
// ---------------------------------------------------------------------------

export interface AutoDetectCandidate {
  id: string;
  page: number;
  rawText: string;
  box: NormalizedRect;
  suggestedPoint: NormalizedPoint;
  featureType: FeatureType;
  nominal: string;
  min: string;
  max: string;
  units: DrawingUnit;
  providerId: string;
  confidence: number;
  selected: boolean;
}

export interface DecimalToleranceTable {
  x1: number; // .X
  x2: number; // .XX
  x3: number; // .XXX
  x4: number; // .XXXX
}

export type Iso2768LinearClass = 'f' | 'm' | 'c' | 'v';
export type Iso2768GeoClass = 'H' | 'K' | 'L';

export interface ToleranceDefaults {
  mode: 'asme-decimal' | 'iso-2768';
  unitPreference: PrintUnitMode; // 'auto' follows print units
  units: 'in' | 'mm';
  detectedUnits: 'in' | 'mm' | null;
  detectionNote: string;
  decimal: DecimalToleranceTable;
  angleDeg: number;
  isoLinearClass: Iso2768LinearClass;
  isoGeoClass: Iso2768GeoClass;
}

export interface ZoneGridConfig {
  cols: string[];
  rows: string[];
  margins: {
    top: number;
    right: number;
    bottom: number;
    left: number;
  };
}

export type AutoDetectMode = 'auto' | 'vector-only' | 'scan-enhanced';

export interface BalloonStyle {
  shape: 'circle' | 'hexagon' | 'square' | 'flag';
  radiusPx: number; // Base display radius at zoom 1.0 (maps 1:1 to PDF pts)
  fontScale: number; // 0.7..1.3 relative numeral size
  strokeColor: string;
  fillColor: string;
  textColor: string;
  fillOpacity: number;
  showCaptureBoxes: boolean;
  leaderStyle: 'line' | 'arrow' | 'none';
}

export interface BalloonStylePreset {
  id: string;
  name: string;
  builtIn?: boolean;
  style: BalloonStyle;
}

export interface NumberingConfig {
  subNumberStyle: SubNumberStyle;
  freezeNumbering: boolean;
}

export interface RevisionCloud {
  id: string;
  page: number; // 1-indexed
  rect: NormalizedRect; // 0..1 visual top-left bounding box
  label: string; // Optional rev tag (e.g. "REV C")
  color: string; // Hex stroke color (default amber/red)
}

export interface ExportBrandingConfig {
  companyLogoDataUrl: string; // Optional local PNG/JPEG base64 data URL (never leaves browser)
  headerNote: string; // Optional company header/stamp text on PDF FAIR report
  watermarkEnabled: boolean;
  watermarkText: string; // Diagonal watermark text (e.g. "CONTROLLED COPY", "PRELIMINARY")
  watermarkOpacity: number; // 0.04..0.35
  watermarkColor: string; // Hex color (default '#DC2626')
  watermarkApplyToBalloonedPdf: boolean;
  watermarkApplyToFairReport: boolean;
}

export interface BulkBalloonPatch {
  designator?: CharDesignator;
  tooling?: string;
  deltaStatus?: BalloonDeltaStatus;
  comments?: string;
}

export interface ProjectFileV1 {
  version: 1;
  savedAt: string;
  fileName: string;
  fairHeader: FairHeader;
  fairForm1?: FairForm1Data;
  fairForm2?: FairForm2Data;
  shopTemplate?: ShopTemplateConfig;
  tolerances: ToleranceDefaults;
  zoneGrid: ZoneGridConfig;
  balloonStyle: BalloonStyle;
  exportBranding?: ExportBrandingConfig;
  numbering?: NumberingConfig;
  balloons: BalloonItem[];
  revisionClouds?: RevisionCloud[];
}

export interface StoredSessionRecord {
  id: string;
  fileName: string;
  savedAt: string;
  currentPage: number;
  pageCount: number;
  balloonCount: number;
  partNumber: string;
  pdfBytes: Uint8Array;
  project: ProjectFileV1;
}

export interface RecentSessionSummary {
  id: string;
  fileName: string;
  savedAt: string;
  pageCount: number;
  balloonCount: number;
  partNumber: string;
}

export const INCH_DECIMAL_DEFAULTS: DecimalToleranceTable = {
  x1: 0.03,
  x2: 0.01,
  x3: 0.005,
  x4: 0.0005,
};

export const MM_DECIMAL_DEFAULTS: DecimalToleranceTable = {
  x1: 0.2,
  x2: 0.1,
  x3: 0.05,
  x4: 0.01,
};

export const DEFAULT_TOLERANCES: ToleranceDefaults = {
  mode: 'asme-decimal',
  unitPreference: 'auto',
  units: 'in',
  detectedUnits: null,
  detectionNote: 'Auto-detects from loaded print',
  decimal: { ...INCH_DECIMAL_DEFAULTS },
  angleDeg: 0.5,
  isoLinearClass: 'm',
  isoGeoClass: 'K',
};

export const DEFAULT_ZONE_GRID: ZoneGridConfig = {
  cols: ['8', '7', '6', '5', '4', '3', '2', '1'],
  rows: ['D', 'C', 'B', 'A'],
  margins: { top: 0.025, right: 0.025, bottom: 0.025, left: 0.025 },
};

export const DEFAULT_BALLOON_STYLE: BalloonStyle = {
  shape: 'circle',
  radiusPx: 13,
  fontScale: 1,
  strokeColor: '#DC2626',
  fillColor: '#FFFFFF',
  textColor: '#DC2626',
  fillOpacity: 1,
  showCaptureBoxes: true,
  leaderStyle: 'line',
};

export const DEFAULT_NUMBERING_CONFIG: NumberingConfig = {
  subNumberStyle: 'decimal',
  freezeNumbering: true,
};

export const DEFAULT_EXPORT_BRANDING: ExportBrandingConfig = {
  companyLogoDataUrl: '',
  headerNote: '',
  watermarkEnabled: false,
  watermarkText: 'CONTROLLED COPY',
  watermarkOpacity: 0.12,
  watermarkColor: '#DC2626',
  watermarkApplyToBalloonedPdf: true,
  watermarkApplyToFairReport: true,
};

export const DEFAULT_FAIR_HEADER: FairHeader = {
  partNumber: '',
  partName: '',
  serialNumber: '',
  fairIdentifier: '',
};

export const DEFAULT_FAIR_FORM_1: FairForm1Data = {
  partRevisionLevel: '',
  drawingNumber: '',
  drawingRevisionLevel: '',
  additionalChanges: '',
  mfgProcessRef: '',
  organizationName: '',
  supplierCode: '',
  poNumber: '',
  detailOrAssembly: 'Detail',
  faiType: 'Full',
  baselinePartNumber: '',
  partialFaiReason: '',
  subAssemblies: [],
  faiComplete: true,
  comments: '',
  preparedBy: '',
  preparedDate: '',
  reviewedBy: '',
  reviewedDate: '',
  customerApprovedBy: '',
  customerApprovedDate: '',
};

export const DEFAULT_FAIR_FORM_2: FairForm2Data = {
  items: [],
  preparedBy: '',
  preparedDate: '',
};

export const DEFAULT_SHOP_TEMPLATE: ShopTemplateConfig = {
  name: 'Standard Shop Inspection (N=3)',
  sampleCount: 3,
  includePassFailFormula: true,
  highlightOutOfTolerance: true,
  columns: [
    { key: 'charNo', label: 'Balloon', visible: true },
    { key: 'refLocation', label: 'Location', visible: true },
    { key: 'qty', label: 'Qty', visible: true },
    { key: 'featureType', label: 'Type', visible: true },
    { key: 'requirement', label: 'Requirement', visible: true },
    { key: 'nominal', label: 'Nominal', visible: true },
    { key: 'tolPlus', label: '+Tol', visible: true },
    { key: 'tolMinus', label: '-Tol', visible: true },
    { key: 'min', label: 'Min', visible: true },
    { key: 'max', label: 'Max', visible: true },
    { key: 'units', label: 'Units', visible: true },
    { key: 'tooling', label: 'Tooling / Gauge', visible: true },
    { key: 'deltaStatus', label: 'Delta', visible: false },
    { key: 'comments', label: 'Notes', visible: false },
  ],
};

export const GDT_SYMBOLS: ReadonlyArray<{ symbol: string; label: string }> = [
  { symbol: 'Ø', label: 'Diameter' },
  { symbol: '±', label: 'Plus/Minus' },
  { symbol: '°', label: 'Degree' },
  { symbol: 'R', label: 'Radius' },
  { symbol: '⌖', label: 'Position' },
  { symbol: '⊥', label: 'Perpendicularity' },
  { symbol: '∥', label: 'Parallelism' },
  { symbol: '⌭', label: 'Cylindricity' },
  { symbol: '⏥', label: 'Flatness' },
  { symbol: '○', label: 'Circularity' },
  { symbol: '⌓', label: 'Profile of Surface' },
  { symbol: '⌴', label: 'Counterbore' },
  { symbol: '⌵', label: 'Countersink' },
  { symbol: '↧', label: 'Depth' },
  { symbol: 'Ⓜ', label: 'MMC' },
  { symbol: 'Ⓛ', label: 'LMC' },
  { symbol: '⌸', label: 'Concentricity' },
  { symbol: '⌹', label: 'Symmetry' },
  { symbol: '↗', label: 'Circular Runout' },
  { symbol: '⌰', label: 'Total Runout' },
];
