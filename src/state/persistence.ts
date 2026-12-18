import {
  DEFAULT_BALLOON_STYLE,
  DEFAULT_FAIR_HEADER,
  DEFAULT_TOLERANCES,
  DEFAULT_ZONE_GRID,
  type BalloonItem,
  type BalloonStyle,
  type FairHeader,
  type ProjectFileV1,
  type ToleranceDefaults,
  type ZoneGridConfig,
} from '../types';
import { triggerFileDownload } from '../utils/exportExcel';

export function serializeProjectJson(params: {
  fileName: string;
  fairHeader: FairHeader;
  tolerances: ToleranceDefaults;
  zoneGrid: ZoneGridConfig;
  balloonStyle: BalloonStyle;
  balloons: BalloonItem[];
}): string {
  const payload: ProjectFileV1 = {
    version: 1,
    savedAt: new Date().toISOString(),
    fileName: params.fileName,
    fairHeader: params.fairHeader,
    tolerances: params.tolerances,
    zoneGrid: params.zoneGrid,
    balloonStyle: params.balloonStyle,
    balloons: params.balloons,
  };
  return JSON.stringify(payload, null, 2);
}

export function parseProjectJson(rawText: string): ProjectFileV1 {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new Error('Invalid project file: could not parse JSON.');
  }

  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Invalid project file format.');
  }

  const obj = parsed as Partial<ProjectFileV1>;
  if (!Array.isArray(obj.balloons)) {
    throw new Error('Invalid project file: missing balloons array.');
  }

  const normalizedBalloons: BalloonItem[] = obj.balloons.map((item, idx) => ({
    id: typeof item.id === 'string' && item.id ? item.id : `b-${Date.now()}-${idx}`,
    charNo: typeof item.charNo === 'string' ? item.charNo : String(idx + 1),
    groupId: typeof item.groupId === 'string' ? item.groupId : undefined,
    page: typeof item.page === 'number' && item.page >= 1 ? Math.floor(item.page) : 1,
    x: typeof item.x === 'number' ? item.x : 0.5,
    y: typeof item.y === 'number' ? item.y : 0.5,
    box:
      item.box &&
      typeof item.box.x === 'number' &&
      typeof item.box.y === 'number' &&
      typeof item.box.w === 'number' &&
      typeof item.box.h === 'number'
        ? item.box
        : undefined,
    source: item.source ?? 'manual',
    refLocation: typeof item.refLocation === 'string' ? item.refLocation : '',
    designator: item.designator ?? '',
    requirement: typeof item.requirement === 'string' ? item.requirement : '',
    results: typeof item.results === 'string' ? item.results : '',
    tooling: typeof item.tooling === 'string' ? item.tooling : '',
    ncrNumber: typeof item.ncrNumber === 'string' ? item.ncrNumber : '',
    comments: typeof item.comments === 'string' ? item.comments : '',
    qty: typeof item.qty === 'string' ? item.qty : '1',
    featureType: item.featureType ?? 'Note',
    nominal: typeof item.nominal === 'string' ? item.nominal : '',
    tolPlus: typeof item.tolPlus === 'string' ? item.tolPlus : '',
    tolMinus: typeof item.tolMinus === 'string' ? item.tolMinus : '',
    min: typeof item.min === 'string' ? item.min : '',
    max: typeof item.max === 'string' ? item.max : '',
    units: item.units ?? '',
    inspectionMethod: typeof item.inspectionMethod === 'string' ? item.inspectionMethod : '',
    measuredValues: Array.isArray(item.measuredValues) ? item.measuredValues.map(String) : [],
  }));

  return {
    version: 1,
    savedAt: typeof obj.savedAt === 'string' ? obj.savedAt : new Date().toISOString(),
    fileName: typeof obj.fileName === 'string' ? obj.fileName : '',
    fairHeader: { ...DEFAULT_FAIR_HEADER, ...(obj.fairHeader ?? {}) },
    tolerances: {
      ...DEFAULT_TOLERANCES,
      ...(obj.tolerances ?? {}),
      decimal: {
        ...DEFAULT_TOLERANCES.decimal,
        ...(obj.tolerances?.decimal ?? {}),
      },
    },
    zoneGrid: {
      ...DEFAULT_ZONE_GRID,
      ...(obj.zoneGrid ?? {}),
      margins: {
        ...DEFAULT_ZONE_GRID.margins,
        ...(obj.zoneGrid?.margins ?? {}),
      },
    },
    balloonStyle: { ...DEFAULT_BALLOON_STYLE, ...(obj.balloonStyle ?? {}) },
    balloons: normalizedBalloons,
  };
}

export function downloadProjectJson(params: {
  fileName: string;
  fairHeader: FairHeader;
  tolerances: ToleranceDefaults;
  zoneGrid: ZoneGridConfig;
  balloonStyle: BalloonStyle;
  balloons: BalloonItem[];
}): void {
  const json = serializeProjectJson(params);
  const baseName = (params.fairHeader.partNumber || params.fileName || 'inspection')
    .replace(/\.[^.]+$/, '')
    .replace(/[^a-zA-Z0-9._-]+/g, '_');
  const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
  triggerFileDownload(blob, `${baseName}.balloon.json`);
}
