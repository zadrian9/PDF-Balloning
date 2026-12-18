import type { FairForm1Data, FairForm2Data, FairForm2Item, FairHeader } from '../types';

export interface ExtractedTitleBlock {
  partNumber: string;
  partName: string;
  drawingNumber: string;
  revision: string;
  material: string;
  materialSpec: string;
  finish: string;
  finishSpec: string;
  scale: string;
  standard: string;
}

function cleanField(raw: string): string {
  return raw
    .replace(/\s+/g, ' ')
    .replace(/^[:=\-#\s]+|[\s|,;]+$/g, '')
    .trim();
}

function extractRevisionFromPartNo(partNo: string): string {
  const m = partNo.match(/(?:[-_\s]REV[-_\s]?([A-Z0-9]{1,3}))$/i);
  return m ? m[1].toUpperCase() : '';
}

/**
 * Pure local title-block parser for engineering drawings (ASME / ISO).
 * Extracts Part Number, Part Name, Drawing Number, Revision, Material,
 * Finish/Special Process, Scale, and Drawing Standard from page vector text.
 */
export function extractTitleBlockMetadata(
  fullPageText: string,
  fileName = ''
): ExtractedTitleBlock {
  const text = (fullPageText || '').replace(/\r/g, '\n');

  let partNumber = '';
  let partName = '';
  let drawingNumber = '';
  let revision = '';
  let material = '';
  let materialSpec = '';
  let finish = '';
  let finishSpec = '';
  let scale = '';
  let standard = '';

  // 1. Part Number + inline Part Name (e.g. "PART NO: PB-4420-REV-C   ACTUATOR MOUNTING BRACKET")
  const pnMatch = text.match(
    /(?:PART\s*(?:NO\.?|NUMBER)|P\/N)\s*[:=#]\s*([A-Z0-9][A-Z0-9._/-]{2,32})(?:[ \t]{2,}([A-Z0-9][A-Z0-9 /,&()-]{2,60}?))?(?=\s*(?:\||MATERIAL|MATL|FINISH|SCALE|SHEET|REV(?:ISION)?\s*[:=]|DWG|ASME|ISO|$|\n))/i
  );
  if (pnMatch) {
    partNumber = cleanField(pnMatch[1]);
    if (pnMatch[2]) {
      partName = cleanField(pnMatch[2]);
    }
  }

  // 2. Explicit Part Name / Title / Description if not captured inline
  if (!partName) {
    const titleMatch = text.match(
      /(?:PART\s*NAME|DESCRIPTION|TITLE)\s*[:=]\s*([A-Z0-9][A-Z0-9 /,&()_-]{2,64}?)(?=\s*(?:\||PART\s*NO|DWG|DRAWING|MATERIAL|MATL|FINISH|SCALE|SHEET|REV(?:ISION)?\s*[:=]|$|\n))/i
    );
    if (titleMatch) {
      partName = cleanField(titleMatch[1]);
    }
  }

  // 3. Drawing Number
  const dwgMatch = text.match(
    /(?:DWG\.?\s*(?:NO\.?|NUMBER)|DRAWING\s*(?:NO\.?|NUMBER))\s*[:=#]\s*([A-Z0-9][A-Z0-9._/-]{2,32})/i
  );
  if (dwgMatch) {
    drawingNumber = cleanField(dwgMatch[1]);
  } else if (partNumber) {
    drawingNumber = partNumber.replace(/[-_\s]?REV[-_\s]?[A-Z0-9]{1,3}$/i, '');
  }

  // 4. Revision Level
  const revMatch = text.match(/\bREV(?:ISION)?\s*[:=#]\s*([A-Z0-9]{1,4})\b/i);
  if (revMatch) {
    revision = revMatch[1].toUpperCase();
  } else if (partNumber) {
    revision = extractRevisionFromPartNo(partNumber);
  } else if (fileName) {
    const fnRev = fileName.match(/[-_\s]REV[-_\s]?([A-Z0-9]{1,3})\b/i);
    if (fnRev) revision = fnRev[1].toUpperCase();
  }

  // 5. Material + Spec (e.g. "MATERIAL: 7075-T651 AL" or "MATL: 6061-T6 PER AMS-QQ-A-250/11")
  const matMatch = text.match(
    /\b(?:MATERIAL|MATL\.?)\s*[:=]\s*([^|\n]{2,72}?)(?=\s*(?:\||FINISH|COAT|HEAT|SCALE|ASME|ISO|SHEET|DRAWN|PART|DWG|$|\n))/i
  );
  if (matMatch) {
    const rawMat = cleanField(matMatch[1]);
    const specInMat = rawMat.match(
      /\b((?:AMS|ASTM|MIL|SAE|QQ|NAS|AS|DIN|EN|ISO)[-\sA-Z0-9/.]{3,28})\b/i
    );
    if (specInMat) {
      materialSpec = specInMat[1].trim();
      material = cleanField(rawMat.replace(/\bPER\b/i, '').replace(specInMat[1], ''));
      if (!material) material = rawMat;
    } else {
      material = rawMat;
    }
  }

  // 6. Finish / Special Process (e.g. "FINISH: TYPE III ANODIZE PER MIL-A-8625")
  const finMatch = text.match(
    /\b(?:FINISH|SURFACE\s+TREATMENT|COATING|PROCESS)\s*[:=]\s*([^|\n]{2,80}?)(?=\s*(?:\||MATERIAL|MATL|SCALE|ASME|ISO|SHEET|DRAWN|PART|DWG|$|\n))/i
  );
  if (finMatch) {
    const rawFin = cleanField(finMatch[1]);
    const specInFin = rawFin.match(
      /\b((?:MIL|AMS|ASTM|SAE|NAS|BAC|PS|ISO)[-\sA-Z0-9/.]{3,28})\b/i
    );
    if (specInFin) {
      finishSpec = specInFin[1].trim();
      finish = cleanField(rawFin.replace(/\bPER\b/i, '').replace(specInFin[1], ''));
      if (!finish) finish = rawFin;
    } else {
      finish = rawFin;
    }
  }

  // 7. Scale & Drafting Standard
  const scaleMatch = text.match(/\bSCALE\s*[:=]\s*([0-9.]+\s*:\s*[0-9.]+|NTS|NONE)/i);
  if (scaleMatch) {
    scale = scaleMatch[1].replace(/\s+/g, '');
  }

  const stdMatch = text.match(/\b((?:ASME|ANSI)\s+Y14\.5(?:M?-\d{4})?|ISO\s+2768-[a-zA-Z]{1,2})\b/i);
  if (stdMatch) {
    standard = stdMatch[1].replace(/\s+/g, ' ').trim();
  }

  return {
    partNumber,
    partName,
    drawingNumber,
    revision,
    material,
    materialSpec,
    finish,
    finishSpec,
    scale,
    standard,
  };
}

/**
 * Merges extracted title-block fields into FairHeader, FairForm1Data, and FairForm2Data
 * without overwriting already user-entered values unless overwriteExisting is true.
 */
export function applyTitleBlockToFairData(
  extracted: ExtractedTitleBlock,
  current: {
    fairHeader: FairHeader;
    fairForm1: FairForm1Data;
    fairForm2: FairForm2Data;
  },
  overwriteExisting = false
): {
  fairHeader: FairHeader;
  fairForm1: FairForm1Data;
  fairForm2: FairForm2Data;
  populatedFields: string[];
} {
  const populated: string[] = [];
  const pick = (cur: string, next: string, label: string): string => {
    if (!next) return cur;
    if (overwriteExisting || !cur.trim()) {
      if (next !== cur) populated.push(label);
      return next;
    }
    return cur;
  };

  const fairHeader: FairHeader = {
    ...current.fairHeader,
    partNumber: pick(current.fairHeader.partNumber, extracted.partNumber, 'Part No.'),
    partName: pick(current.fairHeader.partName, extracted.partName, 'Part Name'),
  };

  const fairForm1: FairForm1Data = {
    ...current.fairForm1,
    partRevisionLevel: pick(current.fairForm1.partRevisionLevel, extracted.revision, 'Part Rev'),
    drawingNumber: pick(current.fairForm1.drawingNumber, extracted.drawingNumber, 'Drawing No.'),
    drawingRevisionLevel: pick(
      current.fairForm1.drawingRevisionLevel,
      extracted.revision,
      'Drawing Rev'
    ),
  };

  const nextItems: FairForm2Item[] = [...current.fairForm2.items];
  const hasMaterial = nextItems.some((i) => i.category === 'Material');
  if (extracted.material && (overwriteExisting || !hasMaterial)) {
    const newMat: FairForm2Item = {
      id: `f2-mat-${Date.now()}`,
      category: 'Material',
      name: extracted.material,
      specification: extracted.materialSpec,
      code: '',
      supplier: '',
      customerApproval: 'N/A',
      certNumber: '',
      functionalTestNo: '',
      acceptanceReportNo: '',
      comments: extracted.standard ? `Extracted from title block (${extracted.standard})` : 'Extracted from title block',
    };
    if (hasMaterial && overwriteExisting) {
      const idx = nextItems.findIndex((i) => i.category === 'Material');
      nextItems[idx] = { ...nextItems[idx], name: newMat.name, specification: newMat.specification || nextItems[idx].specification };
    } else if (!hasMaterial) {
      nextItems.push(newMat);
    }
    populated.push('Material');
  }

  const hasFinish = nextItems.some((i) => i.category === 'Special Process');
  if (extracted.finish && (overwriteExisting || !hasFinish)) {
    const newFin: FairForm2Item = {
      id: `f2-proc-${Date.now() + 1}`,
      category: 'Special Process',
      name: extracted.finish,
      specification: extracted.finishSpec,
      code: '',
      supplier: '',
      customerApproval: 'N/A',
      certNumber: '',
      functionalTestNo: '',
      acceptanceReportNo: '',
      comments: 'Extracted from title block',
    };
    if (hasFinish && overwriteExisting) {
      const idx = nextItems.findIndex((i) => i.category === 'Special Process');
      nextItems[idx] = { ...nextItems[idx], name: newFin.name, specification: newFin.specification || nextItems[idx].specification };
    } else if (!hasFinish) {
      nextItems.push(newFin);
    }
    populated.push('Finish');
  }

  const fairForm2: FairForm2Data = {
    ...current.fairForm2,
    items: nextItems,
  };

  return {
    fairHeader,
    fairForm1,
    fairForm2,
    populatedFields: populated,
  };
}
