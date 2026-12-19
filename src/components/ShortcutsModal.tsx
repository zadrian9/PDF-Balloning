import React, { useEffect, useRef, useState } from 'react';
import {
  BookOpen,
  Bot,
  Check,
  Copy,
  HelpCircle,
  Keyboard,
  ShieldCheck,
  Terminal,
  X,
} from 'lucide-react';
import { WEBMCP_TOOL_NAMES } from '../utils/agentBridge';

interface ShortcutsModalProps {
  isOpen: boolean;
  onClose: () => void;
}

type HelpTab = 'general' | 'shortcuts' | 'agents';

interface ShortcutRow {
  keys: string[];
  description: string;
}

const TOOL_SHORTCUTS: ShortcutRow[] = [
  { keys: ['V'], description: 'Select / Multi-select marquee / Drag balloons & leaders' },
  { keys: ['B'], description: 'Manual Balloon placement (click anywhere on print)' },
  { keys: ['C'], description: 'Box Capture (extract PDF vector text or local OCR)' },
  { keys: ['A'], description: 'Auto Area (detect dimensional callouts inside region)' },
  { keys: ['R'], description: 'Revision Cloud markup (drag scalloped cloud around changes)' },
];

const EDITING_SHORTCUTS: ShortcutRow[] = [
  { keys: ['Ctrl', 'Z'], description: 'Undo last edit (80-step history)' },
  { keys: ['Ctrl', 'Y'], description: 'Redo (or Ctrl + Shift + Z)' },
  { keys: ['Delete'], description: 'Delete selected balloon(s) or selected revision cloud' },
  { keys: ['Arrows'], description: 'Fine nudge selected balloon(s)' },
  { keys: ['Shift', 'Arrows'], description: 'Coarse nudge selected balloon(s) (5× step)' },
  { keys: ['Shift', 'Click'], description: 'Multi-select balloons or table rows (opens Bulk Edit Bar)' },
  { keys: ['Enter'], description: 'Next measurement cell (USB Gage Mode auto-centers balloon)' },
  { keys: ['Shift', 'Enter'], description: 'Previous measurement cell (USB Gage Mode)' },
];

const NAVIGATION_SHORTCUTS: ShortcutRow[] = [
  { keys: ['Ctrl', 'Wheel'], description: 'Smooth cursor-centered zoom in / out' },
  { keys: ['Space', 'Drag'], description: 'Pan drawing viewport (or Middle-click drag)' },
  { keys: ['Esc'], description: 'Cancel active drag, dismiss candidates, or close modal' },
  { keys: ['?'], description: 'Toggle this Help & Reference window' },
];

const WORKFLOW_STEPS = [
  {
    step: '1',
    title: 'Open Drawing or Project',
    detail:
      'Drop any CAD vector PDF, scanned PNG/JPG/WebP, or saved .balloon.json onto the canvas (or click Open / Load Sample). Print units (Inch vs. mm) and title-block metadata auto-detect locally.',
  },
  {
    step: '2',
    title: 'Balloon & Capture Callouts',
    detail:
      'Use Box Capture (C) to drag around dimensions—vector PDF text extracts immediately, while scans use bundled offline OCR (switch OCR to Auto / 0° / 90° / 270° for vertical text). Use Auto Area (A) or Auto Page for local batch detection, or Balloon (B) for manual notes.',
  },
  {
    step: '3',
    title: 'Inspect, Bulk Edit & Record Measurements',
    detail:
      'Switch between AS9102 Form 3 and Shop Sheet (1–10 sample columns) in the inspection table. Shift+Click rows (or click Select N in the filter bar) to bulk-update Designator, Tooling, or Delta Status in one undoable step. Enable Gage Mode for USB calipers/micrometers, or click Import CMM CSV to merge CMM/Keyence/Mitutoyo exports.',
  },
  {
    step: '4',
    title: 'Revisions, Clouds & Sheet Rotation',
    detail:
      'Use Swap Rev to load a new PDF revision under existing balloons with a Red/Cyan Visual Diff overlay, tag Delta FAIR statuses (Added / Modified / Deleted), draw Revision Clouds (R), or rotate sideways sheets 90° CW/CCW in sync with annotations.',
  },
  {
    step: '5',
    title: 'Brand, Watermark, Audit & Export FAIR Package',
    detail:
      'Add a local company logo, custom header stamp, or diagonal watermark (e.g. CONTROLLED COPY, ITAR / PROPRIETARY) in Settings. Click QA Check to verify Forms 1–3 before release, then export Full Inspection Package (.zip), Vector Ballooned PDF, 3-Tab AS9102 FAIR (.xlsx), Shop Sheet (.xlsx), or Printable PDF Report.',
  },
];

const PARSER_EXAMPLES = [
  { category: 'Bilateral & Limits', sample: '4X Ø.250 +.002/-.001   |   4.500 ±.005   |   1.250 / 1.245' },
  { category: 'ISO 286 Hole & Shaft Fits', sample: 'Ø25 H7   |   12 g6   |   20 JS7   |   Ø50 H7/g6' },
  { category: 'Chamfers, Basic & Unilateral', sample: '.030 X 45°   |   C0.5   |   [25.00]   |   R.030 MAX   |   Ra 32' },
  { category: 'European Comma Decimals', sample: '12,5 ±0,1  (supported in both callouts and manual measurements)' },
];

const HELP_TABS: readonly HelpTab[] = ['general', 'shortcuts', 'agents'];

const BROWSER_API_SNIPPET = `// Available in DevTools or browser AI agents:
window.printBalloon.getState();
window.printBalloon.parseCallout('Ø25 H7');
window.printBalloon.addBalloon({ x: 0.35, y: 0.42, requirement: '4X Ø.250 +.002/-.001' });
window.printBalloon.bulkUpdateBalloons(['1', '2'], { designator: 'Critical', tooling: 'CMM' });
window.printBalloon.setExportBranding({ watermarkText: 'CONTROLLED COPY', watermarkApplyToBalloonedPdf: true });
window.printBalloon.recordMeasurement('1', '0.2512');
window.printBalloon.runReadinessAudit();`;

const CLI_SNIPPET = `# Parse any engineering callout / ISO 286 fit
npm run cli -- parse "Ø25 H7"

# Run AS9102 Rev C readiness audit on a project file
npm run cli -- audit ./part.balloon.json

# Merge CMM/gage CSV readings and export 3-tab FAIR Excel or PDF report
npm run cli -- import-cmm ./part.balloon.json ./cmm.csv --out ./measured.balloon.json
npm run cli -- export ./measured.balloon.json --format as9102 --out ./part_FAIR.xlsx
npm run cli -- export ./measured.balloon.json --format pdf-report --out ./part_report.pdf`;

const MCP_CONFIG_SNIPPET = `{
  "mcpServers": {
    "printballoon": {
      "command": "npm",
      "args": ["run", "--silent", "mcp"],
      "cwd": "/path/to/PrintBalloon"
    }
  }
}`;

const KeyCap: React.FC<{ label: string }> = ({ label }) => (
  <kbd className="inline-flex items-center justify-center min-w-[24px] h-5 px-1.5 text-[11px] font-mono font-semibold rounded bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-100 border border-slate-300 dark:border-slate-600 shadow-[0_1px_0_rgba(0,0,0,0.08)]">
    {label}
  </kbd>
);

const ShortcutSection: React.FC<{ title: string; rows: ShortcutRow[] }> = ({ title, rows }) => (
  <div className="space-y-1.5">
    <h3 className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
      {title}
    </h3>
    <div className="divide-y divide-slate-200/80 dark:divide-slate-800 rounded-md border border-slate-200 dark:border-slate-800 overflow-hidden">
      {rows.map((row) => (
        <div
          key={row.description}
          className="flex items-center justify-between gap-4 px-3 py-2 bg-white dark:bg-slate-900/40 text-xs"
        >
          <span className="text-slate-700 dark:text-slate-200">{row.description}</span>
          <div className="flex items-center gap-1 shrink-0">
            {row.keys.map((k, idx) => (
              <React.Fragment key={`${k}-${idx}`}>
                {idx > 0 && <span className="text-slate-400 text-[10px]">+</span>}
                <KeyCap label={k} />
              </React.Fragment>
            ))}
          </div>
        </div>
      ))}
    </div>
  </div>
);

const CopyableCodeBlock: React.FC<{
  id: string;
  label: string;
  code: string;
  copiedId: string | null;
  onCopy: (id: string, text: string) => void;
}> = ({ id, label, code, copiedId, onCopy }) => {
  const isCopied = copiedId === id;
  return (
    <div className="rounded-md border border-slate-200 dark:border-slate-700/90 overflow-hidden bg-slate-50 dark:bg-slate-950/70">
      <div className="flex items-center justify-between px-3 py-1.5 border-b border-slate-200 dark:border-slate-800 bg-slate-100/80 dark:bg-slate-900/90">
        <span className="text-[11px] font-medium text-slate-600 dark:text-slate-300">{label}</span>
        <button
          type="button"
          onClick={() => onCopy(id, code)}
          className="inline-flex items-center gap-1 h-6 px-2 text-[11px] font-medium rounded text-slate-600 dark:text-slate-300 hover:bg-slate-200/80 dark:hover:bg-slate-800 transition-colors cursor-pointer"
        >
          {isCopied ? (
            <>
              <Check className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
              <span className="text-emerald-700 dark:text-emerald-300">Copied</span>
            </>
          ) : (
            <>
              <Copy className="w-3 h-3" />
              <span>Copy</span>
            </>
          )}
        </button>
      </div>
      <pre className="p-3 text-[11px] leading-relaxed font-mono text-slate-800 dark:text-slate-200 overflow-x-auto select-text">
        <code>{code}</code>
      </pre>
    </div>
  );
};

export const ShortcutsModal: React.FC<ShortcutsModalProps> = ({ isOpen, onClose }) => {
  const [activeTab, setActiveTab] = useState<HelpTab>('general');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const wasOpenRef = useRef(false);
  const tabRefs = useRef<Record<HelpTab, HTMLButtonElement | null>>({
    general: null,
    shortcuts: null,
    agents: null,
  });

  useEffect(() => {
    if (isOpen && !wasOpenRef.current) {
      previousFocusRef.current =
        document.activeElement instanceof HTMLElement ? document.activeElement : null;
    } else if (!isOpen && wasOpenRef.current) {
      setCopiedId(null);
      previousFocusRef.current?.focus();
      previousFocusRef.current = null;
    }
    wasOpenRef.current = isOpen;
  }, [isOpen]);

  if (!isOpen) return null;

  const isWebMcpActive =
    typeof navigator !== 'undefined' &&
    typeof (navigator as Navigator & { modelContext?: { registerTool?: unknown } }).modelContext
      ?.registerTool === 'function';

  const markCopied = (id: string) => {
    setCopiedId(id);
    window.setTimeout(() => {
      setCopiedId((curr) => (curr === id ? null : curr));
    }, 1800);
  };

  const fallbackCopyText = (text: string): boolean => {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      ta.style.pointerEvents = 'none';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(ta);
      return ok;
    } catch {
      return false;
    }
  };

  const handleCopy = (id: string, text: string) => {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      void navigator.clipboard
        .writeText(text)
        .then(() => markCopied(id))
        .catch(() => {
          if (fallbackCopyText(text)) markCopied(id);
        });
    } else if (fallbackCopyText(text)) {
      markCopied(id);
    }
  };

  const handleTabKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, current: HelpTab) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    const idx = HELP_TABS.indexOf(current);
    const nextIdx =
      e.key === 'ArrowRight'
        ? (idx + 1) % HELP_TABS.length
        : (idx - 1 + HELP_TABS.length) % HELP_TABS.length;
    const nextTab = HELP_TABS[nextIdx];
    setActiveTab(nextTab);
    tabRefs.current[nextTab]?.focus();
  };

  const tabClass = (tab: HelpTab) =>
    `inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border-b-2 transition-colors cursor-pointer ${
      activeTab === tab
        ? 'border-blue-600 text-blue-700 dark:text-blue-400'
        : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
    }`;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="help-modal-title"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-2xl max-h-[88vh] flex flex-col rounded-lg bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-700 shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <HelpCircle className="w-4 h-4 text-blue-600 dark:text-blue-400" />
            <div>
              <h2
                id="help-modal-title"
                className="text-sm font-semibold text-slate-900 dark:text-slate-100"
              >
                Help &amp; Reference
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Workflow guide, keyboard shortcuts, and local AI agent automation
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-7 h-7 inline-flex items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            aria-label="Close help window"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Navigation Tabs */}
        <div
          className="flex items-center gap-1 px-5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50"
          role="tablist"
          aria-label="Help sections"
        >
          <button
            ref={(el) => {
              tabRefs.current.general = el;
            }}
            id="help-tab-general"
            type="button"
            role="tab"
            aria-selected={activeTab === 'general'}
            aria-controls="help-panel-general"
            tabIndex={activeTab === 'general' ? 0 : -1}
            onClick={() => setActiveTab('general')}
            onKeyDown={(e) => handleTabKeyDown(e, 'general')}
            className={tabClass('general')}
          >
            <BookOpen className="w-3.5 h-3.5" />
            <span>General Use</span>
          </button>
          <button
            ref={(el) => {
              tabRefs.current.shortcuts = el;
            }}
            id="help-tab-shortcuts"
            type="button"
            role="tab"
            aria-selected={activeTab === 'shortcuts'}
            aria-controls="help-panel-shortcuts"
            tabIndex={activeTab === 'shortcuts' ? 0 : -1}
            onClick={() => setActiveTab('shortcuts')}
            onKeyDown={(e) => handleTabKeyDown(e, 'shortcuts')}
            className={tabClass('shortcuts')}
          >
            <Keyboard className="w-3.5 h-3.5" />
            <span>Keyboard Shortcuts</span>
          </button>
          <button
            ref={(el) => {
              tabRefs.current.agents = el;
            }}
            id="help-tab-agents"
            type="button"
            role="tab"
            aria-selected={activeTab === 'agents'}
            aria-controls="help-panel-agents"
            tabIndex={activeTab === 'agents' ? 0 : -1}
            onClick={() => setActiveTab('agents')}
            onKeyDown={(e) => handleTabKeyDown(e, 'agents')}
            className={tabClass('agents')}
          >
            <Bot className="w-3.5 h-3.5" />
            <span>AI Agents</span>
          </button>
        </div>

        {/* Body */}
        <div
          id={`help-panel-${activeTab}`}
          role="tabpanel"
          aria-labelledby={`help-tab-${activeTab}`}
          className="flex-1 overflow-y-auto px-5 py-4 space-y-4"
        >
          {activeTab === 'general' && (
            <>
              <div className="flex items-start gap-2.5 p-3 rounded-md bg-emerald-50/80 dark:bg-emerald-950/35 border border-emerald-200/80 dark:border-emerald-800/70 text-xs">
                <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                <div className="text-emerald-900 dark:text-emerald-200 leading-relaxed">
                  <span className="font-semibold">100% Local &amp; Air-Gapped:</span> Your prints,
                  OCR crops, and AS9102 inspection data stay on your device—nothing is uploaded to
                  external servers. Active work auto-saves locally to IndexedDB Browser Cache or an
                  optional Direct Local Folder for instant crash recovery.
                </div>
              </div>

              <div className="space-y-2">
                <h3 className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                  Quick-Start Workflow
                </h3>
                <div className="divide-y divide-slate-200/80 dark:divide-slate-800 rounded-md border border-slate-200 dark:border-slate-800 overflow-hidden">
                  {WORKFLOW_STEPS.map((item) => (
                    <div
                      key={item.step}
                      className="flex items-start gap-3 px-3.5 py-2.5 bg-white dark:bg-slate-900/40 text-xs"
                    >
                      <span className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-blue-50 dark:bg-blue-950/70 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800 font-mono text-[11px] font-semibold shrink-0 mt-0.5">
                        {item.step}
                      </span>
                      <div className="space-y-0.5">
                        <div className="font-semibold text-slate-800 dark:text-slate-100">
                          {item.title}
                        </div>
                        <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
                          {item.detail}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <h3 className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                  Supported Callout &amp; Tolerance Syntax
                </h3>
                <div className="divide-y divide-slate-200/80 dark:divide-slate-800 rounded-md border border-slate-200 dark:border-slate-800 overflow-hidden">
                  {PARSER_EXAMPLES.map((row) => (
                    <div
                      key={row.category}
                      className="px-3.5 py-2 bg-white dark:bg-slate-900/40 text-xs space-y-0.5"
                    >
                      <div className="font-medium text-slate-800 dark:text-slate-100">
                        {row.category}
                      </div>
                      <div className="font-mono text-[11px] text-slate-600 dark:text-slate-300">
                        {row.sample}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </>
          )}

          {activeTab === 'shortcuts' && (
            <>
              <ShortcutSection title="Drawing & Markup Tools" rows={TOOL_SHORTCUTS} />
              <ShortcutSection title="Editing & Selection" rows={EDITING_SHORTCUTS} />
              <ShortcutSection title="Viewport Navigation" rows={NAVIGATION_SHORTCUTS} />
            </>
          )}

          {activeTab === 'agents' && (
            <>
              <div className="flex items-start gap-2.5 p-3 rounded-md bg-blue-50/80 dark:bg-blue-950/35 border border-blue-200/80 dark:border-blue-800/70 text-xs">
                <Terminal className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0 mt-0.5" />
                <div className="text-blue-900 dark:text-blue-200 leading-relaxed">
                  PrintBalloon exposes <span className="font-semibold">local-only</span> agent
                  interfaces—browser agents via <code className="font-mono">window.printBalloon</code>{' '}
                  &amp; W3C WebMCP, plus a headless CLI and stdio MCP server for desktop coding
                  agents. Zero cloud APIs required.
                </div>
              </div>

              {/* 1. Machine-Readable Docs */}
              <div className="space-y-1.5">
                <h3 className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                  1. Machine-Readable Docs &amp; Project Schema
                </h3>
                <div className="rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/40 p-3 text-xs space-y-2">
                  <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
                    Point any AI agent at the hosted agent guide or JSON Schema to read or generate
                    valid <code className="font-mono">.balloon.json</code> files (all coordinates
                    use normalized <code className="font-mono">0.0..1.0</code> visual top-left
                    units):
                  </p>
                  <div className="flex flex-wrap items-center gap-2">
                    <a
                      href="./llms.txt"
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-mono font-medium bg-slate-100 dark:bg-slate-800 text-blue-700 dark:text-blue-300 hover:bg-slate-200/80 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700"
                    >
                      ./llms.txt
                    </a>
                    <a
                      href="./balloon-project.schema.json"
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-mono font-medium bg-slate-100 dark:bg-slate-800 text-blue-700 dark:text-blue-300 hover:bg-slate-200/80 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700"
                    >
                      ./balloon-project.schema.json
                    </a>
                  </div>
                </div>
              </div>

              {/* 2. In-Browser Automation & WebMCP */}
              <div className="space-y-2">
                <h3 className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                  2. In-Browser Automation (window.printBalloon &amp; W3C WebMCP)
                </h3>
                <CopyableCodeBlock
                  id="browser-api"
                  label="Browser Console / Agent Script"
                  code={BROWSER_API_SNIPPET}
                  copiedId={copiedId}
                  onCopy={handleCopy}
                />
                <div className="rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/40 p-3 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-[11px] font-medium text-slate-700 dark:text-slate-200">
                      Registered WebMCP Tools (<code className="font-mono">navigator.modelContext</code>):
                    </div>
                    <span
                      className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] font-medium border ${
                        isWebMcpActive
                          ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      <span
                        className={`w-1.5 h-1.5 rounded-full ${
                          isWebMcpActive ? 'bg-emerald-500' : 'bg-slate-400'
                        }`}
                      />
                      {isWebMcpActive
                        ? 'WebMCP Active (navigator.modelContext)'
                        : 'window.printBalloon Fallback'}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {WEBMCP_TOOL_NAMES.map((toolName) => (
                      <code
                        key={toolName}
                        className="px-1.5 py-0.5 text-[10px] font-mono rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200/80 dark:border-slate-700"
                      >
                        {toolName}
                      </code>
                    ))}
                  </div>
                </div>
              </div>

              {/* 3. Local CLI & MCP Server */}
              <div className="space-y-2">
                <h3 className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                  3. Desktop Agents — Local CLI &amp; Stdio MCP Server
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  Clone the repository locally to run PrintBalloon headlessly from a terminal or
                  connect it to Claude Code, Cursor, Gemini CLI, or Codex over stdio JSON-RPC 2.0
                  (optionally set <code className="font-mono">PRINTBALLOON_MCP_ROOT</code> to
                  confine file access to a workspace directory):
                </p>
                <CopyableCodeBlock
                  id="cli-commands"
                  label="Headless CLI Commands"
                  code={CLI_SNIPPET}
                  copiedId={copiedId}
                  onCopy={handleCopy}
                />
                <CopyableCodeBlock
                  id="mcp-config"
                  label="MCP Client Config (Claude Code / Cursor / Gemini CLI / Codex)"
                  code={MCP_CONFIG_SNIPPET}
                  copiedId={copiedId}
                  onCopy={handleCopy}
                />
              </div>
            </>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between px-5 py-2.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/70 text-[11px] text-slate-500 dark:text-slate-400">
          <span>
            {activeTab === 'shortcuts'
              ? 'Mac users can substitute ⌘ Cmd for Ctrl.'
              : 'Press ? anytime to open Help & Reference.'}
          </span>
          <button
            type="button"
            onClick={onClose}
            className="h-7 px-3 text-xs font-medium rounded-md text-white bg-slate-900 dark:bg-blue-600 hover:bg-slate-800 dark:hover:bg-blue-500 cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
