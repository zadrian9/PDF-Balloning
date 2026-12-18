import ExcelJS from 'exceljs';
import type { BalloonItem, FairHeader, ToleranceDefaults } from '../types';

const THIN_BORDER: Partial<ExcelJS.Borders> = {
  top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
  left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
  bottom: { style: 'thin', color: { argb: 'FFCBD5E1' } },
  right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
};

const HEADER_FILL: ExcelJS.Fill = {
  type: 'pattern',
  pattern: 'solid',
  fgColor: { argb: 'FF0F172A' },
};

const SUBHEADER_FILL: ExcelJS.Fill = {
  type: 'pattern',
  pattern: 'solid',
  fgColor: { argb: 'FFF1F5F9' },
};

const ALT_ROW_FILL: ExcelJS.Fill = {
  type: 'pattern',
  pattern: 'solid',
  fgColor: { argb: 'FFF8FAFC' },
};

/**
 * Generates an IAQG AS9102 Rev C Form 3 formatted landscape .xlsx workbook
 * containing Header Fields 1-4 and Table Fields 5-12.
 */
export async function generateAs9102Form3Workbook(
  header: FairHeader,
  balloons: BalloonItem[]
): Promise<Uint8Array> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'PrintBalloon';
  wb.created = new Date();

  const ws = wb.addWorksheet('Form 3 - Characteristics', {
    pageSetup: {
      orientation: 'landscape',
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      margins: { left: 0.35, right: 0.35, top: 0.45, bottom: 0.45, header: 0.2, footer: 0.2 },
    },
    views: [{ state: 'frozen', ySplit: 5 }],
  });

  ws.columns = [
    { key: 'charNo', width: 10 },
    { key: 'refLocation', width: 18 },
    { key: 'designator', width: 15 },
    { key: 'requirement', width: 36 },
    { key: 'results', width: 18 },
    { key: 'tooling', width: 22 },
    { key: 'ncrNumber', width: 15 },
    { key: 'comments', width: 28 },
  ];

  // Row 1: Title banner
  ws.mergeCells('A1:H1');
  const titleCell = ws.getCell('A1');
  titleCell.value =
    'AS9102 REV C — FORM 3: CHARACTERISTIC ACCOUNTABILITY, VERIFICATION AND COMPATIBILITY EVALUATION';
  titleCell.font = { name: 'Calibri', size: 12, bold: true, color: { argb: 'FFFFFFFF' } };
  titleCell.fill = HEADER_FILL;
  titleCell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  ws.getRow(1).height = 26;

  // Rows 2-3: Fields 1-4 Header Block
  ws.mergeCells('A2:B2');
  ws.mergeCells('C2:D2');
  ws.mergeCells('E2:F2');
  ws.mergeCells('G2:H2');
  ws.mergeCells('A3:B3');
  ws.mergeCells('C3:D3');
  ws.mergeCells('E3:F3');
  ws.mergeCells('G3:H3');

  const fieldLabels: Array<[string, string]> = [
    ['A2', '1. Part Number'],
    ['C2', '2. Part Name'],
    ['E2', '3. Serial Number'],
    ['G2', '4. FAIR Identifier'],
  ];
  for (const [ref, label] of fieldLabels) {
    const c = ws.getCell(ref);
    c.value = label;
    c.font = { name: 'Calibri', size: 9, bold: true, color: { argb: 'FF334155' } };
    c.fill = SUBHEADER_FILL;
    c.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  }
  ws.getRow(2).height = 18;

  const fieldValues: Array<[string, string]> = [
    ['A3', header.partNumber || ''],
    ['C3', header.partName || ''],
    ['E3', header.serialNumber || ''],
    ['G3', header.fairIdentifier || ''],
  ];
  for (const [ref, val] of fieldValues) {
    const c = ws.getCell(ref);
    c.value = val;
    c.font = { name: 'Calibri', size: 10.5, bold: true, color: { argb: 'FF0F172A' } };
    c.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  }
  ws.getRow(3).height = 22;

  for (let r = 2; r <= 3; r++) {
    for (let col = 1; col <= 8; col++) {
      ws.getRow(r).getCell(col).border = THIN_BORDER;
    }
  }

  // Row 4: Spacer
  ws.getRow(4).height = 8;

  // Row 5: Table Headers (Fields 5-12)
  const headers = [
    '5. Char. No.',
    '6. Reference Location',
    '7. Characteristic Designator',
    '8. Requirement',
    '9. Results',
    '10. Designed / Qualified Tooling',
    '11. Nonconformance Number',
    '12. Additional Data / Comments',
  ];
  const headerRow = ws.getRow(5);
  headerRow.height = 28;
  headers.forEach((text, i) => {
    const cell = headerRow.getCell(i + 1);
    cell.value = text;
    cell.font = { name: 'Calibri', size: 9.5, bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = HEADER_FILL;
    cell.border = THIN_BORDER;
    cell.alignment = {
      vertical: 'middle',
      horizontal: i === 0 ? 'center' : 'left',
      wrapText: true,
    };
  });

  // Data rows
  balloons.forEach((b, idx) => {
    const row = ws.addRow([
      b.charNo,
      b.refLocation,
      b.designator,
      b.requirement,
      b.results,
      b.tooling,
      b.ncrNumber,
      b.comments,
    ]);
    row.height = 22;
    row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
      cell.font = {
        name: colNumber === 1 || colNumber === 4 ? 'Consolas' : 'Calibri',
        size: 10,
        bold: colNumber === 1,
        color: { argb: 'FF0F172A' },
      };
      cell.border = THIN_BORDER;
      if (idx % 2 === 1) {
        cell.fill = ALT_ROW_FILL;
      }
      cell.alignment = {
        vertical: 'middle',
        horizontal: colNumber === 1 ? 'center' : 'left',
        wrapText: true,
      };
    });
  });

  const buffer = await wb.xlsx.writeBuffer();
  return new Uint8Array(buffer);
}

/**
 * Generates a practical Shop Floor Inspection Sheet (.xlsx) with parsed
 * Nominal / +Tol / -Tol / Min / Max, Units, Tooling, Measured 1/2/3, and Pass/Fail.
 */
export async function generateShopSheetWorkbook(
  header: FairHeader,
  balloons: BalloonItem[],
  tolerances: ToleranceDefaults,
  drawingFileName: string
): Promise<Uint8Array> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'PrintBalloon';
  wb.created = new Date();

  const ws = wb.addWorksheet('Shop Inspection Sheet', {
    pageSetup: {
      orientation: 'landscape',
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      margins: { left: 0.3, right: 0.3, top: 0.4, bottom: 0.4, header: 0.2, footer: 0.2 },
    },
    views: [{ state: 'frozen', ySplit: 4 }],
  });

  ws.columns = [
    { width: 9 }, // Balloon #
    { width: 15 }, // Zone
    { width: 6 }, // Qty
    { width: 11 }, // Type
    { width: 28 }, // Requirement
    { width: 11 }, // Nominal
    { width: 9 }, // +Tol
    { width: 9 }, // -Tol
    { width: 11 }, // Min
    { width: 11 }, // Max
    { width: 7 }, // Units
    { width: 18 }, // Tooling
    { width: 12 }, // Measured 1
    { width: 12 }, // Measured 2
    { width: 12 }, // Measured 3
    { width: 11 }, // Pass / Fail
  ];

  // Title
  ws.mergeCells('A1:P1');
  const title = ws.getCell('A1');
  title.value = `SHOP FLOOR INSPECTION SHEET — ${header.partNumber || drawingFileName || 'UNTITLED PRINT'}`;
  title.font = { name: 'Calibri', size: 12, bold: true, color: { argb: 'FFFFFFFF' } };
  title.fill = HEADER_FILL;
  title.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  ws.getRow(1).height = 25;

  // Sub-header metadata row
  ws.mergeCells('A2:D2');
  ws.mergeCells('E2:H2');
  ws.mergeCells('I2:L2');
  ws.mergeCells('M2:P2');
  ws.getCell('A2').value = `Part No: ${header.partNumber || '—'}`;
  ws.getCell('E2').value = `Part Name: ${header.partName || '—'}`;
  ws.getCell('I2').value = `Serial / Lot: ${header.serialNumber || '—'}`;
  ws.getCell('M2').value = `Drawing Units: ${tolerances.units.toUpperCase()}`;
  ws.getRow(2).height = 20;
  for (let col = 1; col <= 16; col++) {
    const cell = ws.getRow(2).getCell(col);
    cell.font = { name: 'Calibri', size: 9.5, bold: true, color: { argb: 'FF1E293B' } };
    cell.fill = SUBHEADER_FILL;
    cell.border = THIN_BORDER;
    cell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  }

  ws.getRow(3).height = 6;

  const colHeaders = [
    'Balloon',
    'Location',
    'Qty',
    'Type',
    'Requirement',
    'Nominal',
    '+Tol',
    '-Tol',
    'Min',
    'Max',
    'Units',
    'Tooling / Gauge',
    'Measured 1',
    'Measured 2',
    'Measured 3',
    'Pass / Fail',
  ];
  const hRow = ws.getRow(4);
  hRow.height = 26;
  colHeaders.forEach((h, i) => {
    const c = hRow.getCell(i + 1);
    c.value = h;
    c.font = { name: 'Calibri', size: 9.5, bold: true, color: { argb: 'FFFFFFFF' } };
    c.fill = HEADER_FILL;
    c.border = THIN_BORDER;
    c.alignment = {
      vertical: 'middle',
      horizontal: i >= 5 && i <= 10 ? 'right' : i === 0 || i === 2 || i === 15 ? 'center' : 'left',
      wrapText: true,
    };
  });

  balloons.forEach((b, idx) => {
    const m1 = b.measuredValues[0] ?? b.results ?? '';
    const m2 = b.measuredValues[1] ?? '';
    const m3 = b.measuredValues[2] ?? '';
    const row = ws.addRow([
      b.charNo,
      b.refLocation,
      b.qty || '1',
      b.featureType,
      b.requirement,
      b.nominal,
      b.tolPlus,
      b.tolMinus,
      b.min,
      b.max,
      b.units,
      b.tooling || b.inspectionMethod,
      m1,
      m2,
      m3,
      '',
    ]);
    row.height = 22;
    row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
      const isNumericCol = colNumber >= 6 && colNumber <= 10;
      cell.font = {
        name: colNumber === 1 || isNumericCol || colNumber === 5 ? 'Consolas' : 'Calibri',
        size: 9.5,
        bold: colNumber === 1,
        color: { argb: 'FF0F172A' },
      };
      cell.border = THIN_BORDER;
      if (idx % 2 === 1) {
        cell.fill = ALT_ROW_FILL;
      }
      cell.alignment = {
        vertical: 'middle',
        horizontal: isNumericCol
          ? 'right'
          : colNumber === 1 || colNumber === 3 || colNumber === 11 || colNumber === 16
            ? 'center'
            : 'left',
        wrapText: true,
      };
    });
  });

  const buffer = await wb.xlsx.writeBuffer();
  return new Uint8Array(buffer);
}

function escapeCsvCell(value: string): string {
  const s = value ?? '';
  if (/[",\r\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

/**
 * Generates an RFC-4180 CSV containing both AS9102 Form 3 fields and parsed
 * Shop Sheet dimensional columns.
 */
export function generateInspectionCsv(
  header: FairHeader,
  balloons: BalloonItem[]
): string {
  const headers = [
    'Part Number',
    'Part Name',
    'Serial Number',
    'FAIR Identifier',
    'Char. No.',
    'Reference Location',
    'Designator',
    'Qty',
    'Feature Type',
    'Requirement',
    'Nominal',
    '+Tol',
    '-Tol',
    'Min',
    'Max',
    'Units',
    'Results',
    'Tooling',
    'NCR Number',
    'Comments',
  ];

  const lines = [headers.map(escapeCsvCell).join(',')];

  for (const b of balloons) {
    const row = [
      header.partNumber,
      header.partName,
      header.serialNumber,
      header.fairIdentifier,
      b.charNo,
      b.refLocation,
      b.designator,
      b.qty,
      b.featureType,
      b.requirement,
      b.nominal,
      b.tolPlus,
      b.tolMinus,
      b.min,
      b.max,
      b.units,
      b.results,
      b.tooling,
      b.ncrNumber,
      b.comments,
    ];
    lines.push(row.map(escapeCsvCell).join(','));
  }

  return lines.join('\r\n');
}

export function triggerFileDownload(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
