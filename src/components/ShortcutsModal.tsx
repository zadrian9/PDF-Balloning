import React from 'react';
import { Keyboard, X } from 'lucide-react';

interface ShortcutsModalProps {
  isOpen: boolean;
  onClose: () => void;
}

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
  { keys: ['Shift', 'Click'], description: 'Add or remove balloons from multi-selection' },
  { keys: ['Enter'], description: 'Next measurement cell (USB Gage Mode auto-centers balloon)' },
  { keys: ['Shift', 'Enter'], description: 'Previous measurement cell (USB Gage Mode)' },
];

const NAVIGATION_SHORTCUTS: ShortcutRow[] = [
  { keys: ['Ctrl', 'Wheel'], description: 'Smooth cursor-centered zoom in / out' },
  { keys: ['Space', 'Drag'], description: 'Pan drawing viewport (or Middle-click drag)' },
  { keys: ['Esc'], description: 'Cancel active drag, dismiss candidates, or close modal' },
  { keys: ['?'], description: 'Toggle this keyboard shortcuts reference' },
];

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

export const ShortcutsModal: React.FC<ShortcutsModalProps> = ({ isOpen, onClose }) => {
  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Keyboard Shortcuts"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-xl max-h-[85vh] flex flex-col rounded-lg bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-700 shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-3 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <Keyboard className="w-4 h-4 text-blue-600 dark:text-blue-400" />
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Keyboard Shortcuts
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-7 h-7 inline-flex items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            aria-label="Close keyboard shortcuts"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          <ShortcutSection title="Drawing & Markup Tools" rows={TOOL_SHORTCUTS} />
          <ShortcutSection title="Editing & Selection" rows={EDITING_SHORTCUTS} />
          <ShortcutSection title="Viewport Navigation" rows={NAVIGATION_SHORTCUTS} />
        </div>

        <div className="flex items-center justify-between px-5 py-2.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/70 text-[11px] text-slate-500 dark:text-slate-400">
          <span>Mac users can substitute ⌘ Cmd for Ctrl.</span>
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
