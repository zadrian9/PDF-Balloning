import ExcelJS from 'exceljs';
import {
  DEFAULT_FAIR_FORM_1,
  DEFAULT_FAIR_FORM_2,
  DEFAULT_SHOP_TEMPLATE,
  type BalloonItem,
  type FairForm1Data,
  type FairForm2Data,
  type FairHeader,
  type ShopColumnKey,
  type ShopTemplateConfig,
  type ToleranceDefaults,
} from '../types';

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

const DELTA_FILLS: Record<'Added' | 'Modified' | 'Deleted', ExcelJS.Fill> = {
  Added: { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFECFDF5' } },
  Modified: { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFFBEB' } },
  Deleted: { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } },
};

const FORM1_SHEET = 'Form 1 - Part Accountability';
const FORM2_SHEET = 'Form 2 - Product Accountability';
const FORM3_SHEET = 'Form 3 - Characteristics';

function colIndexToLetter(colIndex1Based: number): string {
  let n = colIndex1Based;
  let s = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    s = String.fromCharCode(65 + rem) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

function parseNumericOrRaw(raw: string): number | string {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return '';
  const normalized = /^[+-]?\d+,\d+$/.test(trimmed) ? trimmed.replace(',', '.') : trimmed;
  const n = Number(normalized);
  return Number.isFinite(n) && /^[+-]?(\d+\.?\d*|\.\d+)$/.test(normalized) ? n : trimmed;
}

function populateForm3Worksheet(
  ws: ExcelJS.Worksheet,
  header: FairHeader,
  balloons: BalloonItem[],
  linkHeaderToForm1: boolean
) {
  ws.columns = [
    { key: 'charNo', width: 10 },
    { key: 'refLocation', width: 18 },
    { key: 'designator', width: 15 },
    { key: 'requirement', width: 36 },
    { key: 'results', width: 18 },
    { key: 'tooling', width: 22 },
    { key: 'ncrNumber', width: 15 },
    { key: 'comments', width: 30 },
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

  const fieldEntries: Array<[string, string, string]> = [
    ['A3', header.partNumber || '', `'${FORM1_SHEET}'!A3`],
    ['C3', header.partName || '', `'${FORM1_SHEET}'!C3`],
    ['E3', header.serialNumber || '', `'${FORM1_SHEET}'!E3`],
    ['G3', header.fairIdentifier || '', `'${FORM1_SHEET}'!G3`],
  ];
  for (const [ref, val, formula] of fieldEntries) {
    const c = ws.getCell(ref);
    c.value = linkHeaderToForm1 ? { formula, result: val } : val;
    c.font = { name: 'Calibri', size: 10.5, bold: true, color: { argb: 'FF0F172A' } };
    c.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  }
  ws.getRow(3).height = 22;

  for (let r = 2; r <= 3; r++) {
    for (let col = 1; col <= 8; col++) {
      ws.getRow(r).getCell(col).border = THIN_BORDER;
    }
  }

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
    const deltaPrefix = b.deltaStatus ? `[${b.deltaStatus.toUpperCase()}] ` : '';
    const commentsWithDelta =
      deltaPrefix && !b.comments.startsWith(deltaPrefix)
        ? `${deltaPrefix}${b.comments}`.trim()
        : b.comments;

    const row = ws.addRow([
      b.charNo,
      b.refLocation,
      b.designator,
      b.requirement,
      b.results || b.measuredValues[0] || '',
      b.tooling,
      b.ncrNumber,
      commentsWithDelta,
    ]);
    row.height = 22;
    row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
      cell.font = {
        name: colNumber === 1 || colNumber === 4 ? 'Consolas' : 'Calibri',
        size: 10,
        bold: colNumber === 1,
        strike: b.deltaStatus === 'Deleted',
        color: { argb: b.deltaStatus === 'Deleted' ? 'FF64748B' : 'FF0F172A' },
      };
      cell.border = THIN_BORDER;
      if (b.deltaStatus && b.deltaStatus in DELTA_FILLS) {
        cell.fill = DELTA_FILLS[b.deltaStatus];
      } else if (idx % 2 === 1) {
        cell.fill = ALT_ROW_FILL;
      }
      cell.alignment = {
        vertical: 'middle',
        horizontal: colNumber === 1 ? 'center' : 'left',
        wrapText: true,
      };
    });
  });
}

function populateForm1Worksheet(
  ws: ExcelJS.Worksheet,
  header: FairHeader,
  form1: FairForm1Data
) {
  ws.columns = [
    { width: 18 },
    { width: 18 },
    { width: 18 },
    { width: 18 },
    { width: 18 },
    { width: 18 },
    { width: 18 },
    { width: 18 },
  ];

  // Title banner
  ws.mergeCells('A1:H1');
  const title = ws.getCell('A1');
  title.value = 'AS9102 REV C — FORM 1: PART NUMBER ACCOUNTABILITY';
  title.font = { name: 'Calibri', size: 12, bold: true, color: { argb: 'FFFFFFFF' } };
  title.fill = HEADER_FILL;
  title.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  ws.getRow(1).height = 26;

  const setFieldBox = (
    labelRange: string,
    valRange: string,
    label: string,
    value: string
  ) => {
    const [lStart] = labelRange.split(':');
    const [vStart] = valRange.split(':');
    if (labelRange.includes(':')) ws.mergeCells(labelRange);
    if (valRange.includes(':')) ws.mergeCells(valRange);

    const lc = ws.getCell(lStart);
    lc.value = label;
    lc.font = { name: 'Calibri', size: 9, bold: true, color: { argb: 'FF334155' } };
    lc.fill = SUBHEADER_FILL;
    lc.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };

    const vc = ws.getCell(vStart);
    vc.value = value;
    vc.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF0F172A' } };
    vc.alignment = { vertical: 'middle', horizontal: 'left', indent: 1, wrapText: true };
  };

  // Fields 1-4 (Canonical source cells: A3, C3, E3, G3 — linked by Form 2 & Form 3!)
  setFieldBox('A2:B2', 'A3:B3', '1. Part Number', header.partNumber || '');
  setFieldBox('C2:D2', 'C3:D3', '2. Part Name', header.partName || '');
  setFieldBox('E2:F2', 'E3:F3', '3. Serial Number', header.serialNumber || '');
  setFieldBox('G2:H2', 'G3:H3', '4. FAIR Identifier', header.fairIdentifier || '');
  ws.getRow(2).height = 18;
  ws.getRow(3).height = 22;

  // Fields 5-8
  setFieldBox('A4:B4', 'A5:B5', '5. Part Revision Level', form1.partRevisionLevel);
  setFieldBox('C4:D4', 'C5:D5', '6. Drawing Number', form1.drawingNumber);
  setFieldBox('E4:F4', 'E5:F5', '7. Drawing Revision Level', form1.drawingRevisionLevel);
  setFieldBox('G4:H4', 'G5:H5', '8. Additional Changes', form1.additionalChanges);
  ws.getRow(4).height = 18;
  ws.getRow(5).height = 22;

  // Fields 9-12
  setFieldBox('A6:B6', 'A7:B7', '9. Manufacturing Process Ref.', form1.mfgProcessRef);
  setFieldBox('C6:D6', 'C7:D7', '10. Organization Name', form1.organizationName);
  setFieldBox('E6:F6', 'E7:F7', '11. Supplier Code', form1.supplierCode);
  setFieldBox('G6:H6', 'G7:H7', '12. P.O. Number', form1.poNumber);
  ws.getRow(6).height = 18;
  ws.getRow(7).height = 22;

  // Fields 13-14
  setFieldBox('A8:B8', 'A9:B9', '13. Detail / Assembly', form1.detailOrAssembly);
  setFieldBox(
    'C8:D8',
    'C9:D9',
    '14. Full / Partial FAI',
    form1.faiType === 'Partial'
      ? `Partial FAI (Baseline: ${form1.baselinePartNumber || '—'})`
      : 'Full FAI'
  );
  setFieldBox(
    'E8:H8',
    'E9:H9',
    '14c. Reason for Partial / Delta FAI',
    form1.partialFaiReason || (form1.faiType === 'Full' ? 'N/A — Full FAI' : '')
  );
  ws.getRow(8).height = 18;
  ws.getRow(9).height = 22;

  for (let r = 2; r <= 9; r++) {
    for (let c = 1; c <= 8; c++) {
      ws.getRow(r).getCell(c).border = THIN_BORDER;
    }
  }

  ws.getRow(10).height = 8;

  // Fields 15-18: Index of Part Numbers / Sub-Assemblies
  ws.mergeCells('A11:H11');
  const subBanner = ws.getCell('A11');
  subBanner.value = 'INDEX OF PART NUMBERS OR SUB-ASSEMBLY NUMBERS REQUIRED TO MAKE THE ASSEMBLY (FIELDS 15–18)';
  subBanner.font = { name: 'Calibri', size: 9.5, bold: true, color: { argb: 'FFFFFFFF' } };
  subBanner.fill = HEADER_FILL;
  subBanner.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  ws.getRow(11).height = 22;

  ws.mergeCells('A12:B12');
  ws.mergeCells('C12:D12');
  ws.mergeCells('G12:H12');
  const subHeaders: Array<[string, string]> = [
    ['A12', '15. Part Number'],
    ['C12', '16. Part Name'],
    ['E12', '17. Part Type'],
    ['F12', 'Supplier'],
    ['G12', '18. FAIR Identifier'],
  ];
  for (const [ref, label] of subHeaders) {
    const c = ws.getCell(ref);
    c.value = label;
    c.font = { name: 'Calibri', size: 9, bold: true, color: { argb: 'FF334155' } };
    c.fill = SUBHEADER_FILL;
    c.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  }
  for (let c = 1; c <= 8; c++) ws.getRow(12).getCell(c).border = THIN_BORDER;
  ws.getRow(12).height = 20;

  let currentRow = 13;
  const subRows =
    form1.subAssemblies.length > 0
      ? form1.subAssemblies
      : [
          {
            id: 'na',
            partNumber: 'N/A',
            partName: 'Detail part — no sub-assemblies',
            partType: 'Detail',
            supplier: '',
            fairIdentifier: '',
          },
        ];

  subRows.forEach((sub, idx) => {
    ws.mergeCells(`A${currentRow}:B${currentRow}`);
    ws.mergeCells(`C${currentRow}:D${currentRow}`);
    ws.mergeCells(`G${currentRow}:H${currentRow}`);
    ws.getCell(`A${currentRow}`).value = sub.partNumber;
    ws.getCell(`C${currentRow}`).value = sub.partName;
    ws.getCell(`E${currentRow}`).value = sub.partType;
    ws.getCell(`F${currentRow}`).value = sub.supplier;
    ws.getCell(`G${currentRow}`).value = sub.fairIdentifier;
    ws.getRow(currentRow).height = 20;
    for (let c = 1; c <= 8; c++) {
      const cell = ws.getRow(currentRow).getCell(c);
      cell.font = { name: 'Calibri', size: 9.5, color: { argb: 'FF0F172A' } };
      cell.border = THIN_BORDER;
      if (idx % 2 === 1) cell.fill = ALT_ROW_FILL;
      cell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
    }
    currentRow += 1;
  });

  currentRow += 1;

  // Fields 19-20: Completion & Comments
  setFieldBox(
    `A${currentRow}:B${currentRow}`,
    `A${currentRow + 1}:B${currentRow + 1}`,
    '19. Does FAIR Contain Documented Nonconformance(s)?',
    form1.faiComplete ? 'No — FAI Complete' : 'Yes — Open Nonconformance'
  );
  setFieldBox(
    `C${currentRow}:H${currentRow}`,
    `C${currentRow + 1}:H${currentRow + 1}`,
    '20. Comments',
    form1.comments || ''
  );
  ws.getRow(currentRow).height = 18;
  ws.getRow(currentRow + 1).height = 26;
  for (let r = currentRow; r <= currentRow + 1; r++) {
    for (let c = 1; c <= 8; c++) ws.getRow(r).getCell(c).border = THIN_BORDER;
  }
  currentRow += 2;

  // Fields 21-26: Sign-off block
  setFieldBox(
    `A${currentRow}:B${currentRow}`,
    `A${currentRow + 1}:B${currentRow + 1}`,
    '21. FAIR Verified By / 22. Date',
    [form1.preparedBy, form1.preparedDate].filter(Boolean).join(' — ')
  );
  setFieldBox(
    `C${currentRow}:E${currentRow}`,
    `C${currentRow + 1}:E${currentRow + 1}`,
    '23. FAIR Reviewed/Approved By / 24. Date',
    [form1.reviewedBy, form1.reviewedDate].filter(Boolean).join(' — ')
  );
  setFieldBox(
    `F${currentRow}:H${currentRow}`,
    `F${currentRow + 1}:H${currentRow + 1}`,
    '25. Customer Approval / 26. Date',
    [form1.customerApprovedBy, form1.customerApprovedDate].filter(Boolean).join(' — ')
  );
  ws.getRow(currentRow).height = 18;
  ws.getRow(currentRow + 1).height = 24;
  for (let r = currentRow; r <= currentRow + 1; r++) {
    for (let c = 1; c <= 8; c++) ws.getRow(r).getCell(c).border = THIN_BORDER;
  }
}

function populateForm2Worksheet(
  ws: ExcelJS.Worksheet,
  header: FairHeader,
  form2: FairForm2Data
) {
  ws.columns = [
    { width: 15 }, // Category
    { width: 22 }, // 5. Material/Process Name
    { width: 20 }, // 6. Specification Number
    { width: 10 }, // 7. Code
    { width: 20 }, // 8. Supplier
    { width: 14 }, // 9. Customer Approval
    { width: 18 }, // 10. Cert of Conformance
    { width: 16 }, // 11. Functional Test No.
    { width: 16 }, // 12. Acceptance Report No.
    { width: 24 }, // 13. Comments
  ];

  // Title banner
  ws.mergeCells('A1:J1');
  const title = ws.getCell('A1');
  title.value =
    'AS9102 REV C — FORM 2: PRODUCT ACCOUNTABILITY — MATERIALS, SPECIAL PROCESSES AND FUNCTIONAL TESTING';
  title.font = { name: 'Calibri', size: 12, bold: true, color: { argb: 'FFFFFFFF' } };
  title.fill = HEADER_FILL;
  title.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  ws.getRow(1).height = 26;

  // Cross-linked Header Fields 1-4 (linked via Excel formulas to Form 1!)
  ws.mergeCells('A2:B2');
  ws.mergeCells('C2:E2');
  ws.mergeCells('F2:G2');
  ws.mergeCells('H2:J2');
  ws.mergeCells('A3:B3');
  ws.mergeCells('C3:E3');
  ws.mergeCells('F3:G3');
  ws.mergeCells('H3:J3');

  const labels: Array<[string, string]> = [
    ['A2', '1. Part Number'],
    ['C2', '2. Part Name'],
    ['F2', '3. Serial Number'],
    ['H2', '4. FAIR Identifier'],
  ];
  for (const [ref, label] of labels) {
    const c = ws.getCell(ref);
    c.value = label;
    c.font = { name: 'Calibri', size: 9, bold: true, color: { argb: 'FF334155' } };
    c.fill = SUBHEADER_FILL;
    c.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  }
  ws.getRow(2).height = 18;

  const syncedHeader: Array<[string, string, string]> = [
    ['A3', header.partNumber || '', `'${FORM1_SHEET}'!A3`],
    ['C3', header.partName || '', `'${FORM1_SHEET}'!C3`],
    ['F3', header.serialNumber || '', `'${FORM1_SHEET}'!E3`],
    ['H3', header.fairIdentifier || '', `'${FORM1_SHEET}'!G3`],
  ];
  for (const [ref, result, formula] of syncedHeader) {
    const c = ws.getCell(ref);
    c.value = { formula, result };
    c.font = { name: 'Calibri', size: 10.5, bold: true, color: { argb: 'FF0F172A' } };
    c.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  }
  ws.getRow(3).height = 22;
  for (let r = 2; r <= 3; r++) {
    for (let col = 1; col <= 10; col++) ws.getRow(r).getCell(col).border = THIN_BORDER;
  }

  ws.getRow(4).height = 8;

  // Table headers
  const colHeaders = [
    'Category',
    '5. Material / Process Name',
    '6. Specification Number',
    '7. Code',
    '8. Supplier',
    '9. Customer Approval',
    '10. Cert. of Conformance No.',
    '11. Functional Test Proc. No.',
    '12. Acceptance Report No.',
    '13. Comments',
  ];
  const hRow = ws.getRow(5);
  hRow.height = 28;
  colHeaders.forEach((text, i) => {
    const c = hRow.getCell(i + 1);
    c.value = text;
    c.font = { name: 'Calibri', size: 9.5, bold: true, color: { argb: 'FFFFFFFF' } };
    c.fill = HEADER_FILL;
    c.border = THIN_BORDER;
    c.alignment = { vertical: 'middle', horizontal: 'left', wrapText: true };
  });

  const rows =
    form2.items.length > 0
      ? form2.items
      : [
          {
            id: 'empty',
            category: 'Material' as const,
            name: '—',
            specification: '',
            code: '',
            supplier: '',
            customerApproval: 'N/A' as const,
            certNumber: '',
            functionalTestNo: '',
            acceptanceReportNo: '',
            comments: 'No materials or special processes recorded',
          },
        ];

  rows.forEach((item, idx) => {
    const row = ws.addRow([
      item.category,
      item.name,
      item.specification,
      item.code,
      item.supplier,
      item.customerApproval,
      item.certNumber,
      item.functionalTestNo,
      item.acceptanceReportNo,
      item.comments,
    ]);
    row.height = 22;
    row.eachCell({ includeEmpty: true }, (cell, colNum) => {
      cell.font = {
        name: colNum === 3 || colNum === 7 ? 'Consolas' : 'Calibri',
        size: 9.5,
        color: { argb: 'FF0F172A' },
      };
      cell.border = THIN_BORDER;
      if (idx % 2 === 1) cell.fill = ALT_ROW_FILL;
      cell.alignment = {
        vertical: 'middle',
        horizontal: colNum === 6 ? 'center' : 'left',
        wrapText: true,
      };
    });
  });

  if (form2.preparedBy || form2.preparedDate) {
    ws.addRow([]);
    const sigRow = ws.addRow([
      'Prepared By:',
      form2.preparedBy,
      'Date:',
      form2.preparedDate,
    ]);
    sigRow.font = { name: 'Calibri', size: 9.5, bold: true, color: { argb: 'FF334155' } };
  }
}

/**
 * Generates the complete 3-tab IAQG AS9102 Rev C FAIR Package (.xlsx):
 * Form 1 (Part Accountability), Form 2 (Product Accountability), and Form 3 (Characteristics),
 * with cross-linked Excel formulas syncing Fields 1-4 across all three sheets.
 */
export async function generateAs9102FullFairWorkbook(
  header: FairHeader,
  form1: FairForm1Data,
  form2: FairForm2Data,
  balloons: BalloonItem[]
): Promise<Uint8Array> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'PrintBalloon';
  wb.created = new Date();

  const pageSetup: Partial<ExcelJS.PageSetup> = {
    orientation: 'landscape',
    fitToPage: true,
    fitToWidth: 1,
    fitToHeight: 0,
    margins: { left: 0.35, right: 0.35, top: 0.45, bottom: 0.45, header: 0.2, footer: 0.2 },
  };

  const ws1 = wb.addWorksheet(FORM1_SHEET, { pageSetup });
  const ws2 = wb.addWorksheet(FORM2_SHEET, {
    pageSetup,
    views: [{ state: 'frozen', ySplit: 5 }],
  });
  const ws3 = wb.addWorksheet(FORM3_SHEET, {
    pageSetup,
    views: [{ state: 'frozen', ySplit: 5 }],
  });

  populateForm1Worksheet(ws1, header, form1 ?? DEFAULT_FAIR_FORM_1);
  populateForm2Worksheet(ws2, header, form2 ?? DEFAULT_FAIR_FORM_2);
  populateForm3Worksheet(ws3, header, balloons, true);

  const buffer = await wb.xlsx.writeBuffer();
  return new Uint8Array(buffer);
}

/**
 * Standalone AS9102 Rev C Form 3 workbook (retained for backward compatibility).
 */
export async function generateAs9102Form3Workbook(
  header: FairHeader,
  balloons: BalloonItem[]
): Promise<Uint8Array> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'PrintBalloon';
  wb.created = new Date();

  const ws = wb.addWorksheet(FORM3_SHEET, {
    pageSetup: {
      orientation: 'landscape',
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      margins: { left: 0.35, right: 0.35, top: 0.45, bottom: 0.45, header: 0.2, footer: 0.2 },
    },
    views: [{ state: 'frozen', ySplit: 5 }],
  });

  populateForm3Worksheet(ws, header, balloons, false);

  const buffer = await wb.xlsx.writeBuffer();
  return new Uint8Array(buffer);
}

const SHOP_COL_WIDTHS: Record<ShopColumnKey, number> = {
  charNo: 9,
  refLocation: 15,
  qty: 6,
  featureType: 11,
  requirement: 28,
  nominal: 11,
  tolPlus: 9,
  tolMinus: 9,
  min: 11,
  max: 11,
  units: 7,
  tooling: 18,
  deltaStatus: 11,
  comments: 22,
};

function getShopCellValue(b: BalloonItem, key: ShopColumnKey): string | number {
  switch (key) {
    case 'charNo':
      return b.charNo;
    case 'refLocation':
      return b.refLocation;
    case 'qty':
      return b.qty || '1';
    case 'featureType':
      return b.featureType;
    case 'requirement':
      return b.requirement;
    case 'nominal':
      return parseNumericOrRaw(b.nominal);
    case 'tolPlus':
      return b.tolPlus;
    case 'tolMinus':
      return b.tolMinus;
    case 'min':
      return parseNumericOrRaw(b.min);
    case 'max':
      return parseNumericOrRaw(b.max);
    case 'units':
      return b.units;
    case 'tooling':
      return b.tooling || b.inspectionMethod;
    case 'deltaStatus':
      return b.deltaStatus ?? '';
    case 'comments':
      return b.comments;
  }
}

/**
 * Generates a customizable Shop Floor Inspection Sheet (.xlsx) supporting:
 * - User-selected columns & custom column headers
 * - Configurable sample sizes (N = 1, 3, 5, 10)
 * - Live Excel IF Pass/Fail formulas checking measured columns against Min/Max
 * - Conditional formatting highlighting out-of-tolerance measurements in red
 */
export async function generateShopSheetWorkbook(
  header: FairHeader,
  balloons: BalloonItem[],
  tolerances: ToleranceDefaults,
  drawingFileName: string,
  template: ShopTemplateConfig = DEFAULT_SHOP_TEMPLATE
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

  const activeCols = template.columns.filter((c) => c.visible);
  const sampleCount = template.sampleCount;
  const includePassFail = template.includePassFailFormula;

  const colDefs: Array<{ header: string; width: number; key?: ShopColumnKey; sampleIdx?: number; isPassFail?: boolean }> =
    activeCols.map((c) => ({
      header: c.label,
      width: SHOP_COL_WIDTHS[c.key] ?? 14,
      key: c.key,
    }));

  for (let s = 0; s < sampleCount; s++) {
    colDefs.push({
      header: `Measured ${s + 1}`,
      width: 12,
      sampleIdx: s,
    });
  }

  if (includePassFail) {
    colDefs.push({
      header: 'Pass / Fail',
      width: 12,
      isPassFail: true,
    });
  }

  ws.columns = colDefs.map((d) => ({ width: d.width }));

  const totalCols = Math.max(4, colDefs.length);
  const lastColLetter = colIndexToLetter(totalCols);

  // Title banner
  ws.mergeCells(`A1:${lastColLetter}1`);
  const title = ws.getCell('A1');
  title.value = `SHOP FLOOR INSPECTION SHEET — ${header.partNumber || drawingFileName || 'UNTITLED PRINT'}`;
  title.font = { name: 'Calibri', size: 12, bold: true, color: { argb: 'FFFFFFFF' } };
  title.fill = HEADER_FILL;
  title.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  ws.getRow(1).height = 25;

  // Sub-header metadata row split cleanly into 4 quarters (guard against single-cell degenerate merges)
  const q1 = Math.max(1, Math.floor(totalCols / 4));
  const q2 = Math.max(q1 + 1, Math.floor((totalCols * 2) / 4));
  const q3 = Math.max(q2 + 1, Math.floor((totalCols * 3) / 4));
  const safeMergeRow2 = (startCol: number, endCol: number) => {
    if (endCol > startCol) {
      ws.mergeCells(`${colIndexToLetter(startCol)}2:${colIndexToLetter(endCol)}2`);
    }
  };

  safeMergeRow2(1, q1);
  safeMergeRow2(q1 + 1, q2);
  safeMergeRow2(q2 + 1, q3);
  safeMergeRow2(q3 + 1, totalCols);

  ws.getCell('A2').value = `Part No: ${header.partNumber || '—'}`;
  ws.getCell(`${colIndexToLetter(q1 + 1)}2`).value = `Part Name: ${header.partName || '—'}`;
  ws.getCell(`${colIndexToLetter(q2 + 1)}2`).value = `Serial / Lot: ${header.serialNumber || '—'}`;
  ws.getCell(`${colIndexToLetter(q3 + 1)}2`).value = `Units: ${tolerances.units.toUpperCase()} | N=${sampleCount}`;
  ws.getRow(2).height = 20;
  for (let col = 1; col <= totalCols; col++) {
    const cell = ws.getRow(2).getCell(col);
    cell.font = { name: 'Calibri', size: 9.5, bold: true, color: { argb: 'FF1E293B' } };
    cell.fill = SUBHEADER_FILL;
    cell.border = THIN_BORDER;
    cell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  }

  ws.getRow(3).height = 6;

  // Column headers (Row 4)
  const hRow = ws.getRow(4);
  hRow.height = 26;
  colDefs.forEach((def, i) => {
    const c = hRow.getCell(i + 1);
    c.value = def.header;
    c.font = { name: 'Calibri', size: 9.5, bold: true, color: { argb: 'FFFFFFFF' } };
    c.fill = HEADER_FILL;
    c.border = THIN_BORDER;
    const isNumericHeader =
      def.key === 'nominal' ||
      def.key === 'tolPlus' ||
      def.key === 'tolMinus' ||
      def.key === 'min' ||
      def.key === 'max' ||
      def.sampleIdx !== undefined;
    c.alignment = {
      vertical: 'middle',
      horizontal: isNumericHeader
        ? 'right'
        : def.key === 'charNo' || def.key === 'qty' || def.key === 'units' || def.isPassFail
          ? 'center'
          : 'left',
      wrapText: true,
    };
  });

  // Find column letters for Min, Max, Measured range, and Pass/Fail
  const minColIdx = colDefs.findIndex((d) => d.key === 'min');
  const maxColIdx = colDefs.findIndex((d) => d.key === 'max');
  const firstSampleIdx = colDefs.findIndex((d) => d.sampleIdx === 0);
  const lastSampleIdx = colDefs.findIndex((d) => d.sampleIdx === sampleCount - 1);
  const passFailIdx = colDefs.findIndex((d) => d.isPassFail);

  const minLetter = minColIdx >= 0 ? colIndexToLetter(minColIdx + 1) : null;
  const maxLetter = maxColIdx >= 0 ? colIndexToLetter(maxColIdx + 1) : null;
  const firstSampleLetter = firstSampleIdx >= 0 ? colIndexToLetter(firstSampleIdx + 1) : null;
  const lastSampleLetter = lastSampleIdx >= 0 ? colIndexToLetter(lastSampleIdx + 1) : null;
  const passFailLetter = passFailIdx >= 0 ? colIndexToLetter(passFailIdx + 1) : null;

  balloons.forEach((b, idx) => {
    const rowNum = 5 + idx;
    const values: Array<string | number | ExcelJS.CellFormulaValue> = colDefs.map((def) => {
      if (def.key) {
        return getShopCellValue(b, def.key);
      }
      if (def.sampleIdx !== undefined) {
        const m0 = b.measuredValues[0];
        const raw =
          def.sampleIdx === 0
            ? m0 !== undefined && m0 !== ''
              ? m0
              : (b.results ?? '')
            : (b.measuredValues[def.sampleIdx] ?? '');
        return parseNumericOrRaw(raw);
      }
      if (def.isPassFail && (minLetter || maxLetter) && firstSampleLetter && lastSampleLetter) {
        const sampleRange = `${firstSampleLetter}${rowNum}:${lastSampleLetter}${rowNum}`;
        const minRef = minLetter ? `${minLetter}${rowNum}` : null;
        const maxRef = maxLetter ? `${maxLetter}${rowNum}` : null;

        // Live Excel Pass/Fail formula supporting both two-sided and one-sided (MIN-only / MAX-only) limits
        let formula: string;
        if (minRef && maxRef) {
          formula = `IF(OR(COUNT(${sampleRange})=0,AND(NOT(ISNUMBER(${minRef})),NOT(ISNUMBER(${maxRef})))),"",IF(AND(IF(ISNUMBER(${minRef}),MIN(${sampleRange})>=${minRef},TRUE),IF(ISNUMBER(${maxRef}),MAX(${sampleRange})<=${maxRef},TRUE)),"PASS","FAIL"))`;
        } else if (minRef) {
          formula = `IF(OR(COUNT(${sampleRange})=0,NOT(ISNUMBER(${minRef}))),"",IF(MIN(${sampleRange})>=${minRef},"PASS","FAIL"))`;
        } else {
          formula = `IF(OR(COUNT(${sampleRange})=0,NOT(ISNUMBER(${maxRef}))),"",IF(MAX(${sampleRange})<=${maxRef},"PASS","FAIL"))`;
        }

        // Precompute cached result matching the visible limit columns in the live formula
        const hasMin = Boolean(minRef) && b.min.trim() !== '' && Number.isFinite(Number(b.min));
        const hasMax = Boolean(maxRef) && b.max.trim() !== '' && Number.isFinite(Number(b.max));
        const minNum = hasMin ? Number(b.min) : -Infinity;
        const maxNum = hasMax ? Number(b.max) : Infinity;
        let result = '';
        if (hasMin || hasMax) {
          const measuredNums: number[] = [];
          for (let s = 0; s < sampleCount; s++) {
            const m0 = b.measuredValues[0];
            const raw =
              s === 0
                ? m0 !== undefined && m0 !== ''
                  ? m0
                  : (b.results ?? '')
                : (b.measuredValues[s] ?? '');
            const trimmed = raw.trim();
            const normalized = /^[+-]?\d+,\d+$/.test(trimmed) ? trimmed.replace(',', '.') : trimmed;
            if (normalized !== '' && Number.isFinite(Number(normalized))) {
              measuredNums.push(Number(normalized));
            }
          }
          if (measuredNums.length > 0) {
            const ok = measuredNums.every((v) => v >= minNum && v <= maxNum);
            result = ok ? 'PASS' : 'FAIL';
          }
        }
        return { formula, result };
      }
      return '';
    });

    const row = ws.addRow(values);
    row.height = 22;
    row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
      const def = colDefs[colNumber - 1];
      const isNumericCol =
        def?.key === 'nominal' ||
        def?.key === 'tolPlus' ||
        def?.key === 'tolMinus' ||
        def?.key === 'min' ||
        def?.key === 'max' ||
        def?.sampleIdx !== undefined;
      cell.font = {
        name:
          def?.key === 'charNo' || isNumericCol || def?.key === 'requirement'
            ? 'Consolas'
            : 'Calibri',
        size: 9.5,
        bold: def?.key === 'charNo' || Boolean(def?.isPassFail),
        strike: b.deltaStatus === 'Deleted',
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
          : def?.key === 'charNo' ||
              def?.key === 'qty' ||
              def?.key === 'units' ||
              def?.isPassFail
            ? 'center'
            : 'left',
        wrapText: true,
      };
    });
  });

  // Add Excel conditional formatting for out-of-tolerance measured values & PASS/FAIL pills
  if (template.highlightOutOfTolerance && balloons.length > 0) {
    const lastDataRow = 4 + balloons.length;

    if (firstSampleLetter && lastSampleLetter && (minLetter || maxLetter)) {
      const sampleBlockRef = `${firstSampleLetter}5:${lastSampleLetter}${lastDataRow}`;
      const condParts: string[] = [];
      if (minLetter) {
        condParts.push(`AND(ISNUMBER($${minLetter}5),${firstSampleLetter}5<$${minLetter}5)`);
      }
      if (maxLetter) {
        condParts.push(`AND(ISNUMBER($${maxLetter}5),${firstSampleLetter}5>$${maxLetter}5)`);
      }
      ws.addConditionalFormatting({
        ref: sampleBlockRef,
        rules: [
          {
            type: 'expression',
            priority: 1,
            formulae: [
              `AND(ISNUMBER(${firstSampleLetter}5),OR(${condParts.join(',')}))`,
            ],
            style: {
              fill: {
                type: 'pattern',
                pattern: 'solid',
                bgColor: { argb: 'FFFEE2E2' },
              },
              font: { bold: true, color: { argb: 'FFB91C1C' } },
            },
          },
        ],
      });
    }

    if (passFailLetter) {
      const pfRef = `${passFailLetter}5:${passFailLetter}${lastDataRow}`;
      ws.addConditionalFormatting({
        ref: pfRef,
        rules: [
          {
            type: 'cellIs',
            operator: 'equal',
            priority: 2,
            formulae: ['"FAIL"'],
            style: {
              fill: {
                type: 'pattern',
                pattern: 'solid',
                bgColor: { argb: 'FFFEE2E2' },
              },
              font: { bold: true, color: { argb: 'FFB91C1C' } },
            },
          },
          {
            type: 'cellIs',
            operator: 'equal',
            priority: 3,
            formulae: ['"PASS"'],
            style: {
              fill: {
                type: 'pattern',
                pattern: 'solid',
                bgColor: { argb: 'FFDCFCE7' },
              },
              font: { bold: true, color: { argb: 'FF15803D' } },
            },
          },
        ],
      });
    }
  }

  const buffer = await wb.xlsx.writeBuffer();
  return new Uint8Array(buffer);
}

export function serializeShopTemplateJson(template: ShopTemplateConfig): string {
  return JSON.stringify({ version: 1, type: 'printballoon-shop-template', template }, null, 2);
}

export function parseShopTemplateJson(rawText: string): ShopTemplateConfig {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new Error('Invalid template JSON file.');
  }
  const obj = parsed as { template?: Partial<ShopTemplateConfig> } & Partial<ShopTemplateConfig>;
  const tpl = obj.template ?? obj;
  if (!tpl || !Array.isArray(tpl.columns)) {
    throw new Error('Invalid Shop Template: missing columns array.');
  }
  const sampleCount =
    tpl.sampleCount === 1 || tpl.sampleCount === 3 || tpl.sampleCount === 5 || tpl.sampleCount === 10
      ? tpl.sampleCount
      : DEFAULT_SHOP_TEMPLATE.sampleCount;

  const validKeys = new Set<ShopColumnKey>(DEFAULT_SHOP_TEMPLATE.columns.map((c) => c.key));
  const incomingMap = new Map(
    tpl.columns
      .filter((c) => c && validKeys.has(c.key))
      .map((c) => [c.key, { key: c.key, label: String(c.label || c.key), visible: Boolean(c.visible) }])
  );

  // Preserve default column order while applying imported visibility and custom labels
  const columns = DEFAULT_SHOP_TEMPLATE.columns.map(
    (def) => incomingMap.get(def.key) ?? { ...def }
  );

  return {
    name: typeof tpl.name === 'string' && tpl.name.trim() ? tpl.name.trim() : 'Imported Shop Template',
    sampleCount,
    includePassFailFormula:
      typeof tpl.includePassFailFormula === 'boolean' ? tpl.includePassFailFormula : true,
    highlightOutOfTolerance:
      typeof tpl.highlightOutOfTolerance === 'boolean' ? tpl.highlightOutOfTolerance : true,
    columns,
  };
}

function escapeCsvCell(value: string): string {
  let s = value ?? '';
  // Guard against spreadsheet formula injection (including leading-space triggers)
  // while preserving signed numeric tolerances (+0.005, -.002)
  const trimmed = s.trim();
  const lead = s.trimStart();
  const isSignedNumber = /^[+-](?:\d+(?:\.\d*)?|\.\d+)$/.test(trimmed);
  if (/^[=@\t\r]/.test(s) || /^[=@]/.test(lead) || (/^[+-]/.test(lead) && !isSignedNumber)) {
    s = `'${s}`;
  }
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
    'Delta Status',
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
      b.deltaStatus ?? '',
      b.qty,
      b.featureType,
      b.requirement,
      b.nominal,
      b.tolPlus,
      b.tolMinus,
      b.min,
      b.max,
      b.units,
      b.results || b.measuredValues[0] || '',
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
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
