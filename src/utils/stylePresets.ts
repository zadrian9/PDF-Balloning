import { DEFAULT_BALLOON_STYLE, type BalloonStyle, type BalloonStylePreset } from '../types';

const STORAGE_KEY = 'printballoon.customStylePresets.v1';

export const BUILT_IN_BALLOON_PRESETS: BalloonStylePreset[] = [
  {
    id: 'preset-asme-red-ring',
    name: 'ASME Red Ring',
    builtIn: true,
    style: {
      ...DEFAULT_BALLOON_STYLE,
      shape: 'circle',
      strokeColor: '#DC2626',
      fillColor: '#FFFFFF',
      textColor: '#DC2626',
      fillOpacity: 0.96,
      leaderStyle: 'line',
      radiusPx: 13,
      fontScale: 1.0,
    },
  },
  {
    id: 'preset-aero-solid-red',
    name: 'Aerospace Solid Red',
    builtIn: true,
    style: {
      ...DEFAULT_BALLOON_STYLE,
      shape: 'circle',
      strokeColor: '#DC2626',
      fillColor: '#DC2626',
      textColor: '#FFFFFF',
      fillOpacity: 1.0,
      leaderStyle: 'arrow',
      radiusPx: 13,
      fontScale: 1.0,
    },
  },
  {
    id: 'preset-qa-cobalt-hex',
    name: 'QA Blueprint Hex',
    builtIn: true,
    style: {
      ...DEFAULT_BALLOON_STYLE,
      shape: 'hexagon',
      strokeColor: '#1D4ED8',
      fillColor: '#FFFFFF',
      textColor: '#1D4ED8',
      fillOpacity: 0.96,
      leaderStyle: 'arrow',
      radiusPx: 14,
      fontScale: 0.95,
    },
  },
  {
    id: 'preset-critical-amber-flag',
    name: 'Critical Inspection Flag',
    builtIn: true,
    style: {
      ...DEFAULT_BALLOON_STYLE,
      shape: 'flag',
      strokeColor: '#B45309',
      fillColor: '#FFFBEB',
      textColor: '#92400E',
      fillOpacity: 0.98,
      leaderStyle: 'arrow',
      radiusPx: 15,
      fontScale: 0.9,
    },
  },
  {
    id: 'preset-contrast-ink-square',
    name: 'High-Contrast Ink Square',
    builtIn: true,
    style: {
      ...DEFAULT_BALLOON_STYLE,
      shape: 'square',
      strokeColor: '#0F172A',
      fillColor: '#FFFFFF',
      textColor: '#0F172A',
      fillOpacity: 0.98,
      leaderStyle: 'line',
      radiusPx: 13,
      fontScale: 0.95,
    },
  },
];

const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

function sanitizeHexColor(value: unknown, fallback: string): string {
  return typeof value === 'string' && HEX_COLOR_RE.test(value.trim()) ? value.trim() : fallback;
}

function sanitizeStyle(raw: unknown): BalloonStyle {
  const s = (raw && typeof raw === 'object' ? raw : {}) as Partial<BalloonStyle>;
  return {
    shape:
      s.shape === 'circle' || s.shape === 'hexagon' || s.shape === 'square' || s.shape === 'flag'
        ? s.shape
        : DEFAULT_BALLOON_STYLE.shape,
    strokeColor: sanitizeHexColor(s.strokeColor, DEFAULT_BALLOON_STYLE.strokeColor),
    fillColor: sanitizeHexColor(s.fillColor, DEFAULT_BALLOON_STYLE.fillColor),
    textColor: sanitizeHexColor(s.textColor, DEFAULT_BALLOON_STYLE.textColor),
    fillOpacity:
      typeof s.fillOpacity === 'number' && s.fillOpacity >= 0.1 && s.fillOpacity <= 1
        ? s.fillOpacity
        : DEFAULT_BALLOON_STYLE.fillOpacity,
    radiusPx:
      typeof s.radiusPx === 'number' && s.radiusPx >= 8 && s.radiusPx <= 24
        ? s.radiusPx
        : DEFAULT_BALLOON_STYLE.radiusPx,
    fontScale:
      typeof s.fontScale === 'number' && s.fontScale >= 0.6 && s.fontScale <= 1.5
        ? s.fontScale
        : DEFAULT_BALLOON_STYLE.fontScale,
    leaderStyle:
      s.leaderStyle === 'none' || s.leaderStyle === 'line' || s.leaderStyle === 'arrow'
        ? s.leaderStyle
        : DEFAULT_BALLOON_STYLE.leaderStyle,
    showCaptureBoxes:
      typeof s.showCaptureBoxes === 'boolean'
        ? s.showCaptureBoxes
        : DEFAULT_BALLOON_STYLE.showCaptureBoxes,
  };
}

export function loadCustomStylePresets(): BalloonStylePreset[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item) => item && typeof item === 'object' && typeof item.name === 'string')
      .map((item, idx) => ({
        id: typeof item.id === 'string' ? item.id : `custom-${idx}`,
        name: String(item.name).trim() || `Custom Preset ${idx + 1}`,
        builtIn: false,
        style: sanitizeStyle(item.style),
      }));
  } catch {
    return [];
  }
}

export function saveCustomStylePresets(presets: BalloonStylePreset[]): void {
  if (typeof window === 'undefined') return;
  try {
    const customOnly = presets.filter((p) => !p.builtIn);
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(customOnly));
  } catch {
    // Ignore storage quota errors
  }
}

export function serializeStylePresetsJson(presets: BalloonStylePreset[]): string {
  const customOnly = presets.filter((p) => !p.builtIn);
  return JSON.stringify(
    {
      format: 'printballoon-style-presets',
      version: 1,
      presets: customOnly,
    },
    null,
    2
  );
}

export function parseStylePresetsJson(text: string): BalloonStylePreset[] {
  const parsed = JSON.parse(text);
  const list = Array.isArray(parsed)
    ? parsed
    : Array.isArray(parsed?.presets)
      ? parsed.presets
      : null;
  if (!list) {
    throw new Error('Invalid style presets JSON file.');
  }
  return list
    .filter((item: unknown) => item && typeof item === 'object')
    .map((item: Record<string, unknown>, idx: number) => ({
      id:
        typeof item.id === 'string' && item.id.trim()
          ? item.id
          : `imported-${Date.now()}-${idx}`,
      name: typeof item.name === 'string' && item.name.trim() ? item.name.trim() : `Preset ${idx + 1}`,
      builtIn: false,
      style: sanitizeStyle(item.style),
    }));
}
