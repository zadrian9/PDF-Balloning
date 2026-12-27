import React, { useEffect } from 'react';
import { FolderOpen, HardDrive, ShieldCheck } from 'lucide-react';
import { useRestoreFocus } from '../hooks/useRestoreFocus';

interface StorageSetupModalProps {
  isOpen: boolean;
  directoryPickerSupported: boolean;
  onChooseBrowserCache: () => void;
  onChooseLocalFolder: () => void;
}

export const StorageSetupModal: React.FC<StorageSetupModalProps> = ({
  isOpen,
  directoryPickerSupported,
  onChooseBrowserCache,
  onChooseLocalFolder,
}) => {
  useRestoreFocus(isOpen);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onChooseBrowserCache();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onChooseBrowserCache]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="storage-setup-title"
    >
      <div className="w-full max-w-lg rounded-lg bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-700 shadow-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <div>
              <h2
                id="storage-setup-title"
                className="text-sm font-semibold text-slate-900 dark:text-slate-100"
              >
                Choose Local Storage Mode
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                100% client-side &amp; air-gapped — drawings and inspection data never leave your device.
              </p>
            </div>
          </div>
        </div>

        <div className="p-5 space-y-3">
          <button
            type="button"
            onClick={onChooseBrowserCache}
            className="w-full flex items-start gap-3 p-3.5 rounded-lg border border-blue-500 bg-blue-50/70 dark:bg-blue-950/35 hover:bg-blue-50 dark:hover:bg-blue-950/55 text-left transition-colors cursor-pointer"
          >
            <HardDrive className="w-5 h-5 text-blue-600 dark:text-blue-400 shrink-0 mt-0.5" />
            <div className="space-y-0.5">
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  Browser Cache (IndexedDB)
                </span>
                <span className="px-1.5 py-0.5 text-[10px] font-medium rounded bg-blue-100 dark:bg-blue-900/70 text-blue-700 dark:text-blue-300">
                  Recommended Default
                </span>
              </div>
              <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
                Auto-saves drawings and AS9102 inspection sessions locally inside this browser for
                instant offline crash recovery across all browsers.
              </p>
            </div>
          </button>

          <button
            type="button"
            onClick={onChooseLocalFolder}
            disabled={!directoryPickerSupported}
            className={`w-full flex items-start gap-3 p-3.5 rounded-lg border text-left transition-colors ${
              directoryPickerSupported
                ? 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800/60 cursor-pointer'
                : 'border-slate-200 dark:border-slate-800 opacity-55 cursor-not-allowed'
            }`}
          >
            <FolderOpen className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
            <div className="space-y-0.5">
              <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                Direct Local Folder
              </div>
              <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
                {directoryPickerSupported
                  ? 'Write .printballoon.json and PDF files directly to a chosen folder on disk (with IndexedDB local mirror cache).'
                  : 'Requires Chrome or Edge desktop (File System Access API unavailable in this browser).'}
              </p>
            </div>
          </button>

          <p className="text-[11px] text-slate-500 dark:text-slate-400 pt-1">
            You can switch storage modes, view cache usage, or lock offline storage anytime in{' '}
            <span className="font-medium text-slate-700 dark:text-slate-200">Settings</span>.
          </p>
        </div>
      </div>
    </div>
  );
};
