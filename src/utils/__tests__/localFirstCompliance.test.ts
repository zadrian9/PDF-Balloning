import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  deleteSessionFromFolder,
  formatBytes,
  readSessionsFromFolder,
  reconcileSessionsByTimestamp,
  sanitizeFolderFileId,
  writeSessionToFolder,
  type FileSystemDirectoryHandleLike,
} from '../../state/persistence';
import {
  DEFAULT_BALLOON_STYLE,
  DEFAULT_FAIR_HEADER,
  DEFAULT_TOLERANCES,
  DEFAULT_ZONE_GRID,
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
});
