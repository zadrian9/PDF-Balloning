import JSZip from 'jszip';
import { serializeProjectJson } from '../state/persistence';
import type {
  BalloonItem,
  BalloonStyle,
  ExportBrandingConfig,
  FairForm1Data,
  FairForm2Data,
  FairHeader,
  NumberingConfig,
  RevisionCloud,
  ShopTemplateConfig,
  ToleranceDefaults,
  ZoneGridConfig,
} from '../types';
import {
  generateAs9102FullFairWorkbook,
  generateInspectionCsv,
  generateShopSheetWorkbook,
} from './exportExcel';
import { exportBalloonedPdfBytes, exportPerSheetPdfFiles } from './exportPdf';
import { generatePrintableFairPdfReport } from './exportPdfReport';

export interface FullPackageExportInput {
  originalPdfBytes: Uint8Array | null;
  fileName: string;
  stem: string;
  fairHeader: FairHeader;
  fairForm1: FairForm1Data;
  fairForm2: FairForm2Data;
  shopTemplate: ShopTemplateConfig;
  tolerances: ToleranceDefaults;
  zoneGrid: ZoneGridConfig;
  balloonStyle: BalloonStyle;
  numbering: NumberingConfig;
  balloons: BalloonItem[];
  revisionClouds?: RevisionCloud[];
  exportBranding?: ExportBrandingConfig;
}

/**
 * Generates a ZIP archive containing one individually stamped vector PDF per sheet
 * (e.g., PB-4420_sheet_01.pdf, PB-4420_sheet_02.pdf).
 */
export async function generatePerSheetPdfZip(
  originalPdfBytes: Uint8Array,
  balloons: BalloonItem[],
  style: BalloonStyle,
  stem: string,
  revisionClouds: RevisionCloud[] = [],
  exportBranding?: ExportBrandingConfig
): Promise<Uint8Array> {
  const sheets = await exportPerSheetPdfFiles(
    originalPdfBytes,
    balloons,
    style,
    stem,
    revisionClouds,
    exportBranding
  );
  const zip = new JSZip();
  for (const sheet of sheets) {
    zip.file(sheet.fileName, sheet.bytes);
  }
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}

/**
 * Generates a complete, customer-ready AS9102 FAIR & Shop Inspection Package (.zip)
 * 100% locally in the browser:
 *  - Full multi-sheet vector ballooned PDF
 *  - Individual per-sheet vector ballooned PDFs inside sheets/
 *  - 3-tab AS9102 Rev C FAIR Excel workbook (Forms 1, 2, 3)
 *  - Customizable Shop Floor Inspection Excel sheet (with live Pass/Fail)
 *  - Inspection CSV
 *  - Editable .balloon.json project archive
 */
export async function generateFullInspectionPackageZip(
  input: FullPackageExportInput
): Promise<Uint8Array> {
  const {
    originalPdfBytes,
    fileName,
    stem,
    fairHeader,
    fairForm1,
    fairForm2,
    shopTemplate,
    tolerances,
    zoneGrid,
    balloonStyle,
    numbering,
    balloons,
    revisionClouds = [],
    exportBranding,
  } = input;

  const zip = new JSZip();

  if (originalPdfBytes) {
    const fullPdf = await exportBalloonedPdfBytes(
      originalPdfBytes,
      balloons,
      balloonStyle,
      revisionClouds,
      exportBranding
    );
    zip.file(`${stem}_ballooned_all_sheets.pdf`, fullPdf);

    const perSheet = await exportPerSheetPdfFiles(
      originalPdfBytes,
      balloons,
      balloonStyle,
      stem,
      revisionClouds,
      exportBranding
    );
    const sheetsFolder = zip.folder('sheets');
    if (sheetsFolder) {
      for (const s of perSheet) {
        sheetsFolder.file(s.fileName, s.bytes);
      }
    }
  }

  const fairXlsx = await generateAs9102FullFairWorkbook(fairHeader, fairForm1, fairForm2, balloons);
  zip.file(`${stem}_AS9102_FAIR_Package.xlsx`, fairXlsx);

  const shopXlsx = await generateShopSheetWorkbook(
    fairHeader,
    balloons,
    tolerances,
    fileName,
    shopTemplate
  );
  zip.file(`${stem}_Shop_Inspection.xlsx`, shopXlsx);

  const reportPdf = await generatePrintableFairPdfReport({
    fairHeader,
    fairForm1,
    fairForm2,
    balloons,
    tolerances,
    shopTemplate,
    fileName,
    exportBranding,
  });
  zip.file(`${stem}_Inspection_Report.pdf`, reportPdf);

  const csv = generateInspectionCsv(fairHeader, balloons);
  zip.file(`${stem}_inspection.csv`, csv);

  const projectJson = serializeProjectJson({
    fileName,
    fairHeader,
    fairForm1,
    fairForm2,
    shopTemplate,
    tolerances,
    zoneGrid,
    balloonStyle,
    numbering,
    exportBranding,
    balloons,
    revisionClouds,
  });
  zip.file(`${stem}.balloon.json`, projectJson);

  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}
