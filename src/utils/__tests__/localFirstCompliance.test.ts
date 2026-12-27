import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  deleteSessionFromFolder,
  formatBytes,
  mergeImportedProject,
  parseProjectJson,
  readSessionsFromFolder,
  reconcileSessionsByTimestamp,
  sanitizeFolderFileId,
  writeSessionToFolder,
  type FileSystemDirectoryHandleLike,
} from '../../state/persistence';
import { resolveSafeMcpPath } from '../../cli/printballoon-mcp';
import {
  generateAs9102FullFairWorkbook,
  generateShopSheetWorkbook,
} from '../exportExcel';
import { generatePrintableFairPdfReport } from '../exportPdfReport';
import {
  DEFAULT_BALLOON_STYLE,
  DEFAULT_FAIR_HEADER,
  DEFAULT_TOLERANCES,
  DEFAULT_ZONE_GRID,
  type BalloonItem,
  type ProjectFileV1,
  type RevisionCloud,
  type StoredSessionRecord,
} from '../../types';

function createMockDirectoryHandle(name = 'MockDrawings'): FileSystemDirectoryHandleLike & {
  files: Map<string, Uint8Array | string>;
  subdirs: Map<string, ReturnType<typeof createMockDirectoryHandle>>;
} {
  const files = new Map<string, Uint8Array | string>();
  const subdirs = new Map<string, ReturnType<typeof createMockDirectoryHandle>>();

  const makeFileHandle = (fileName: string) => ({
    getFile: async () => {
      const content = files.get(fileName);
      if (content === undefined) {
        throw new DOMException(`File not found: ${fileName}`, 'NotFoundError');
      }
      const bytes =
        typeof content === 'string' ? new TextEncoder().encode(content) : content;
      return {
        name: fileName,
        text: async () =>
          typeof content === 'string' ? content : new TextDecoder().decode(content),
        arrayBuffer: async () => bytes.slice().buffer,
      } as unknown as File;
    },
    createWritable: async () => {
      const chunks: Uint8Array[] = [];
      let closed = false;
      return {
        write: async (data: string | Uint8Array | Blob) => {
          if (typeof data === 'string') {
            chunks.push(new TextEncoder().encode(data));
          } else if (data instanceof Uint8Array) {
            chunks.push(data.slice());
          } else {
            chunks.push(new Uint8Array(await data.arrayBuffer()));
          }
        },
        close: async () => {
          if (closed) return;
          closed = true;
          const total = chunks.reduce((sum, c) => sum + c.byteLength, 0);
          const merged = new Uint8Array(total);
          let offset = 0;
          for (const c of chunks) {
            merged.set(c, offset);
            offset += c.byteLength;
          }
          files.set(fileName, merged);
        },
        abort: async () => {
          closed = true;
        },
      };
    },
  });

  const handle: FileSystemDirectoryHandleLike & {
    files: Map<string, Uint8Array | string>;
    subdirs: Map<string, ReturnType<typeof createMockDirectoryHandle>>;
  } = {
    name,
    files,
    subdirs,
    getDirectoryHandle: async (subName, opts) => {
      let sub = subdirs.get(subName);
      if (!sub) {
        if (!opts?.create) {
          throw new DOMException(`Dir not found: ${subName}`, 'NotFoundError');
        }
        sub = createMockDirectoryHandle(subName);
        subdirs.set(subName, sub);
      }
      return sub;
    },
    getFileHandle: async (fileName, opts) => {
      if (!files.has(fileName) && !opts?.create) {
        throw new DOMException(`File not found: ${fileName}`, 'NotFoundError');
      }
      return makeFileHandle(fileName);
    },
    removeEntry: async (entryName) => {
      if (files.has(entryName)) {
        files.delete(entryName);
        return;
      }
      if (subdirs.has(entryName)) {
        subdirs.delete(entryName);
        return;
      }
      throw new DOMException(`Entry not found: ${entryName}`, 'NotFoundError');
    },
    values: async function* () {
      for (const fileName of files.keys()) {
        const fh = makeFileHandle(fileName);
        yield {
          kind: 'file' as const,
          name: fileName,
          getFile: fh.getFile,
        };
      }
      for (const dirName of subdirs.keys()) {
        yield {
          kind: 'directory' as const,
          name: dirName,
        };
      }
    },
  };

  return handle;
}

function makeSampleRecord(id: string, savedAt: string, partNumber = 'PB-100'): StoredSessionRecord {
  return {
    id,
    fileName: `${partNumber}.pdf`,
    savedAt,
    currentPage: 1,
    pageCount: 1,
    balloonCount: 0,
    partNumber,
    pdfBytes: new Uint8Array([37, 80, 68, 70, 45, 49, 46, 55]),
    project: {
      version: 1,
      savedAt,
      fileName: `${partNumber}.pdf`,
      fairHeader: { ...DEFAULT_FAIR_HEADER, partNumber },
      tolerances: DEFAULT_TOLERANCES,
      zoneGrid: DEFAULT_ZONE_GRID,
      balloonStyle: DEFAULT_BALLOON_STYLE,
      balloons: [],
    },
  };
}

describe('Local-First Dual Storage & Folder Sync', () => {
  it('sanitizes OS-reserved characters in folder session IDs', () => {
    expect(sanitizeFolderFileId('part:A/B\\C*?"<>|1')).toBe('part_A_B_C______1');
    expect(sanitizeFolderFileId('   ')).toBe('session');
  });

  it('writes, reads, and deletes sessions in Direct Local Folder while ignoring malformed/unrelated entries', async () => {
    const dir = createMockDirectoryHandle();
    const rec = makeSampleRecord('sess/01', '2026-12-19T12:00:00.000Z', 'PN-42');

    await writeSessionToFolder(dir, rec);
    expect(dir.files.has('sess_01.printballoon.json')).toBe(true);
    expect(dir.subdirs.get('assets')?.files.has('sess_01.pdf')).toBe(true);

    // Inject malformed JSON, unrelated system files, and a subdirectory
    dir.files.set('corrupt.printballoon.json', '{not valid json');
    dir.files.set('.DS_Store', 'junk');
    await dir.getDirectoryHandle('random_subfolder', { create: true });

    const readBack = await readSessionsFromFolder(dir);
    expect(readBack).toHaveLength(1);
    expect(readBack[0].id).toBe('sess/01');
    expect(readBack[0].partNumber).toBe('PN-42');
    expect(readBack[0].pdfBytes.byteLength).toBe(8);

    await deleteSessionFromFolder(dir, 'sess/01');
    expect(dir.files.has('sess_01.printballoon.json')).toBe(false);
    expect(dir.subdirs.get('assets')?.files.has('sess_01.pdf')).toBe(false);
    expect(await readSessionsFromFolder(dir)).toHaveLength(0);
  });

  it('reconciles local and folder records by newest updatedAt/savedAt timestamp', () => {
    const localOlder = makeSampleRecord('a', '2026-12-19T10:00:00.000Z', 'LOCAL-OLD');
    const folderNewer = makeSampleRecord('a', '2026-12-19T11:00:00.000Z', 'FOLDER-NEW');
    const localOnly = makeSampleRecord('b', '2026-12-19T09:00:00.000Z', 'LOCAL-ONLY');
    const folderOnly = makeSampleRecord('c', '2026-12-19T08:00:00.000Z', 'FOLDER-ONLY');

    const res = reconcileSessionsByTimestamp([localOlder, localOnly], [folderNewer, folderOnly]);
    expect(res.toWriteToLocal.map((r) => r.id)).toEqual(['a', 'c']);
    expect(res.toWriteToFolder.map((r) => r.id)).toEqual(['b']);
    expect(res.merged.find((r) => r.id === 'a')?.partNumber).toBe('FOLDER-NEW');
  });

  it('formats storage byte sizes cleanly', () => {
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(1536)).toBe('1.5 KB');
    expect(formatBytes(15 * 1024 * 1024)).toBe('15 MB');
  });
});

describe('github-localfirst-workflow Static Compliance Checks', () => {
  it('ships GNU AGPLv3 LICENSE and @zadrian9 Commercial License notice in README.md', () => {
    const licensePath = resolve(process.cwd(), 'LICENSE');
    expect(existsSync(licensePath)).toBe(true);
    const license = readFileSync(licensePath, 'utf8');
    expect(license).toContain('GNU AFFERO GENERAL PUBLIC LICENSE');

    const readme = readFileSync(resolve(process.cwd(), 'README.md'), 'utf8');
    expect(readme).toContain('AGPL-3.0');
    expect(readme).toContain('@zadrian9');
  });

  it('namespaces Workbox caches with cacheId and enables smooth autoUpdate', () => {
    const viteCfg = readFileSync(resolve(process.cwd(), 'vite.config.ts'), 'utf8');
    expect(viteCfg).toContain("cacheId: 'printballoon'");
    expect(viteCfg).toContain('skipWaiting: true');
    expect(viteCfg).toContain('clientsClaim: true');
    expect(viteCfg).toContain('cleanupOutdatedCaches: true');

    const mainTsx = readFileSync(resolve(process.cwd(), 'src/main.tsx'), 'utf8');
    expect(mainTsx).toContain("registerSW");
    expect(mainTsx).toContain("immediate: true");
  });

  it('enforces [hidden] CSS guardrail and single-source-of-truth WebMCP tool list in Help modal', () => {
    const css = readFileSync(resolve(process.cwd(), 'src/index.css'), 'utf8');
    expect(css).toMatch(/\[hidden\]\s*\{[^}]*display:\s*none\s*!important/s);

    const modal = readFileSync(resolve(process.cwd(), 'src/components/ShortcutsModal.tsx'), 'utf8');
    expect(modal).toContain("from '../utils/agentBridge'");
    expect(modal).toContain('WEBMCP_TOOL_NAMES');
    expect(modal).toContain('watermarkApplyToBalloonedPdf');
    expect(modal).toContain('aria-controls=');
  });

  it('merges imported projects without ID collisions and keeps package/metadata free of cloud leftovers', () => {
    const existingBalloon: BalloonItem = {
      id: 'b-1',
      charNo: '1',
      page: 1,
      x: 0.2,
      y: 0.2,
      source: 'manual',
      refLocation: 'A1',
      designator: '',
      requirement: '1.000 ±.005',
      results: '',
      tooling: '',
      ncrNumber: '',
      comments: '',
      qty: '1',
      featureType: 'Linear',
      nominal: '1.000',
      tolPlus: '+.005',
      tolMinus: '-.005',
      min: '0.995',
      max: '1.005',
      units: 'in',
      inspectionMethod: '',
      measuredValues: [],
    };
    const existingCloud: RevisionCloud = {
      id: 'c-1',
      page: 1,
      rect: { x: 0.1, y: 0.1, w: 0.2, h: 0.2 },
      label: 'REV B',
      color: '#DC2626',
    };
    const imported: ProjectFileV1 = {
      version: 1,
      savedAt: '2026-12-27T12:00:00.000Z',
      fileName: 'other.pdf',
      fairHeader: DEFAULT_FAIR_HEADER,
      tolerances: DEFAULT_TOLERANCES,
      zoneGrid: DEFAULT_ZONE_GRID,
      balloonStyle: DEFAULT_BALLOON_STYLE,
      balloons: [{ ...existingBalloon, charNo: '2' }],
      revisionClouds: [{ ...existingCloud, label: 'REV C' }],
    };

    const merged = mergeImportedProject([existingBalloon], [existingCloud], imported);
    expect(merged.balloons).toHaveLength(2);
    expect(merged.balloons[0].id).toBe('b-1');
    expect(merged.balloons[1].id).toBe('b-1-imp-1');
    expect(merged.revisionClouds).toHaveLength(2);
    expect(merged.revisionClouds[1].id).toBe('c-1-imp-1');

    const pkg = JSON.parse(readFileSync(resolve(process.cwd(), 'package.json'), 'utf8')) as {
      dependencies: Record<string, string>;
      devDependencies: Record<string, string>;
    };
    expect(pkg.dependencies).not.toHaveProperty('@google/genai');
    expect(pkg.dependencies).not.toHaveProperty('express');
    expect(pkg.dependencies).not.toHaveProperty('dotenv');
    expect(pkg.devDependencies).not.toHaveProperty('@types/express');

    const metadata = JSON.parse(readFileSync(resolve(process.cwd(), 'metadata.json'), 'utf8')) as {
      majorCapabilities: string[];
    };
    expect(metadata.majorCapabilities).toEqual([]);
  });

  it('sanitizes hostile .balloon.json payloads so downstream Excel and PDF exports never crash', async () => {
    const hostile = JSON.stringify({
      balloons: [
        {
          id: '1',
          charNo: '1',
          page: -5,
          x: 'bad',
          y: null,
          measuredValues: [null, undefined, '1.002'],
        },
      ],
      fairForm1: { subAssemblies: [null, 123, { partNumber: 'SUB-1' }] },
      fairForm2: { items: [null, 'bad', { category: 'Process', name: 'Anodize' }] },
      zoneGrid: { cols: 'not-an-array', rows: [], margins: { top: -5, left: 99 } },
      shopTemplate: { sampleCount: 99, columns: [null, 'bad'] },
      tolerances: { decimal: null },
      balloonStyle: { radiusPx: -999, fontScale: 9999, fillOpacity: 5, shape: 'invalid' },
    });

    const parsed = parseProjectJson(hostile);
    expect(parsed.balloons[0].measuredValues).toEqual(['', '', '1.002']);
    expect(parsed.balloonStyle.radiusPx).toBe(8);
    expect(parsed.balloonStyle.fontScale).toBe(1.5);
    expect(parsed.balloonStyle.fillOpacity).toBe(1);
    expect(parsed.balloonStyle.shape).toBe('circle');
    expect(parsed.zoneGrid.cols.length).toBeGreaterThan(0);
    expect(parsed.shopTemplate?.columns.length).toBeGreaterThan(0);

    const as9102Bytes = await generateAs9102FullFairWorkbook(
      parsed.fairHeader,
      parsed.fairForm1!,
      parsed.fairForm2!,
      parsed.balloons
    );
    expect(as9102Bytes.byteLength).toBeGreaterThan(0);

    const shopBytes = await generateShopSheetWorkbook(
      parsed.fairHeader,
      parsed.balloons,
      parsed.tolerances,
      'hostile.pdf',
      parsed.shopTemplate
    );
    expect(shopBytes.byteLength).toBeGreaterThan(0);

    const pdfBytes = await generatePrintableFairPdfReport({
      fairHeader: parsed.fairHeader,
      fairForm1: parsed.fairForm1!,
      fairForm2: parsed.fairForm2!,
      balloons: parsed.balloons,
      tolerances: parsed.tolerances,
      shopTemplate: parsed.shopTemplate!,
      fileName: 'hostile.pdf',
    });
    expect(pdfBytes.byteLength).toBeGreaterThan(0);
  });

  it('enforces PRINTBALLOON_MCP_ROOT confinement including case differences and traversal', () => {
    const prevRoot = process.env.PRINTBALLOON_MCP_ROOT;
    const root = resolve(process.cwd(), 'src');
    process.env.PRINTBALLOON_MCP_ROOT =
      process.platform === 'win32' ? root.toLowerCase() : root;
    try {
      expect(() => resolveSafeMcpPath('types.ts')).not.toThrow();
      expect(() => resolveSafeMcpPath('../package.json')).toThrow(/outside configured/i);
    } finally {
      if (prevRoot === undefined) delete process.env.PRINTBALLOON_MCP_ROOT;
      else process.env.PRINTBALLOON_MCP_ROOT = prevRoot;
    }
  });
});
