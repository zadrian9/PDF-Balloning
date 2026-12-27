import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  ClipboardCheck,
  FileSpreadsheet,
  FileText,
  FolderArchive,
  X,
} from 'lucide-react';
import type {
  BalloonItem,
  FairForm1Data,
  FairForm2Data,
  FairHeader,
  NumberingConfig,
} from '../types';
import { evaluateFairReadiness, type FairReadinessIssue } from '../utils/fairReadiness';
import { useRestoreFocus } from '../hooks/useRestoreFocus';

interface FairReadinessModalProps {
  isOpen: boolean;
  onClose: () => void;
  fairHeader: FairHeader;
  fairForm1: FairForm1Data;
  fairForm2: FairForm2Data;
  balloons: BalloonItem[];
  shopSampleCount: number;
  numbering: NumberingConfig;
  onJumpToBalloon: (id: string) => void;
  onOpenFairForms: (tab: 'form1' | 'form2') => void;
  onExportAs9102: () => void;
  onExportPdfReport: () => void;
  onExportFullPackageZip: () => void;
}

export const FairReadinessModal: React.FC<FairReadinessModalProps> = ({
  isOpen,
  onClose,
  fairHeader,
  fairForm1,
  fairForm2,
  balloons,
  shopSampleCount,
  numbering,
  onJumpToBalloon,
  onOpenFairForms,
  onExportAs9102,
  onExportPdfReport,
  onExportFullPackageZip,
}) => {
  useRestoreFocus(isOpen);
  const [filter, setFilter] = useState<'all' | 'error' | 'warning'>('all');

  const report = useMemo(
    () =>
      evaluateFairReadiness({
        fairHeader,
        fairForm1,
        fairForm2,
        balloons,
        shopSampleCount,
        numbering,
      }),
    [fairHeader, fairForm1, fairForm2, balloons, shopSampleCount, numbering]
  );

  if (!isOpen) return null;

  const visibleIssues = report.issues.filter((issue) =>
    filter === 'all' ? true : issue.severity === filter
  );

  const handleAction = (issue: FairReadinessIssue) => {
    if (issue.actionTarget === 'form1' || issue.actionTarget === 'form2') {
      onClose();
      onOpenFairForms(issue.actionTarget);
    } else if (issue.balloonId) {
      onClose();
      onJumpToBalloon(issue.balloonId);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Pre-Export AS9102 FAIR Readiness Check"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-2xl max-h-[88vh] flex flex-col rounded-lg bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-700 shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <ClipboardCheck
              className={`w-4.5 h-4.5 ${
                report.readyForCustomer
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-amber-600 dark:text-amber-400'
              }`}
            />
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Pre-Export FAIR Readiness Audit
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                AS9102 Rev C completeness, numbering sequence, NCR compliance &amp; measurement check.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-7 h-7 inline-flex items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            aria-label="Close readiness checker"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Metrics Strip */}
        <div className="grid grid-cols-4 gap-2.5 px-5 py-3 bg-slate-50 dark:bg-slate-900/70 border-b border-slate-200 dark:border-slate-800 text-xs">
          <div className="p-2.5 rounded-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
            <div className="text-[11px] text-slate-500 dark:text-slate-400">Readiness</div>
            <div
              className={`mt-0.5 text-base font-mono font-bold tabular-nums ${
                report.scorePct >= 90
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : report.scorePct >= 65
                    ? 'text-amber-600 dark:text-amber-400'
                    : 'text-red-600 dark:text-red-400'
              }`}
            >
              {report.scorePct}%
            </div>
          </div>

          <div className="p-2.5 rounded-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
            <div className="text-[11px] text-slate-500 dark:text-slate-400">Blockers</div>
            <div
              className={`mt-0.5 text-base font-mono font-bold tabular-nums ${
                report.errorCount > 0
                  ? 'text-red-600 dark:text-red-400'
                  : 'text-emerald-600 dark:text-emerald-400'
              }`}
            >
              {report.errorCount}
            </div>
          </div>

          <div className="p-2.5 rounded-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
            <div className="text-[11px] text-slate-500 dark:text-slate-400">Warnings</div>
            <div
              className={`mt-0.5 text-base font-mono font-bold tabular-nums ${
                report.warningCount > 0
                  ? 'text-amber-600 dark:text-amber-400'
                  : 'text-slate-700 dark:text-slate-200'
              }`}
            >
              {report.warningCount}
            </div>
          </div>

          <div className="p-2.5 rounded-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
            <div className="text-[11px] text-slate-500 dark:text-slate-400">Measured</div>
            <div className="mt-0.5 text-base font-mono font-bold tabular-nums text-slate-800 dark:text-slate-100">
              {report.measuredCount}/{report.totalBalloons}
            </div>
          </div>
        </div>

        {/* Filter Bar */}
        <div className="flex items-center justify-between px-5 py-2 border-b border-slate-200 dark:border-slate-800 text-xs">
          <div className="inline-flex items-center gap-1">
            {(
              [
                ['all', `All (${report.issues.length})`],
                ['error', `Blockers (${report.errorCount})`],
                ['warning', `Warnings (${report.warningCount})`],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setFilter(k)}
                className={`h-6 px-2.5 rounded text-[11px] font-medium border cursor-pointer transition-colors ${
                  filter === k
                    ? 'bg-slate-900 dark:bg-blue-600 text-white border-slate-900 dark:border-blue-600'
                    : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-slate-400'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          <span className="text-[11px] text-slate-500 dark:text-slate-400">
            Pass: <strong className="font-mono text-emerald-600 dark:text-emerald-400">{report.passCount}</strong> ·
            Fail: <strong className="font-mono text-red-600 dark:text-red-400">{report.failCount}</strong>
          </span>
        </div>

        {/* Issue List */}
        <div className="flex-1 overflow-y-auto px-5 py-3 space-y-2">
          {visibleIssues.length === 0 ? (
            <div className="py-10 text-center space-y-2">
              <CheckCircle2 className="w-8 h-8 mx-auto text-emerald-600 dark:text-emerald-400" />
              <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                {report.issues.length === 0
                  ? 'All FAIR Readiness Checks Passed'
                  : 'No items in this filter'}
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {report.issues.length === 0
                  ? 'Headers, characteristic numbering, tolerances, and NCR traceability look clean for export.'
                  : 'Switch to All to review remaining warnings.'}
              </p>
            </div>
          ) : (
            visibleIssues.map((issue) => {
              const clickable = Boolean(issue.actionTarget);
              return (
                <div
                  key={issue.id}
                  className={`flex items-start justify-between gap-3 p-3 rounded-md border ${
                    issue.severity === 'error'
                      ? 'bg-red-50/70 dark:bg-red-950/25 border-red-200 dark:border-red-900/60'
                      : 'bg-amber-50/60 dark:bg-amber-950/20 border-amber-200 dark:border-amber-900/50'
                  }`}
                >
                  <div className="flex items-start gap-2.5 min-w-0">
                    {issue.severity === 'error' ? (
                      <AlertCircle className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
                    ) : (
                      <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                    )}
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                          {issue.title}
                        </span>
                        <span className="px-1.5 py-0.5 text-[10px] font-mono uppercase rounded bg-white/80 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
                          {issue.category}
                        </span>
                      </div>
                      <p className="mt-0.5 text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
                        {issue.detail}
                      </p>
                    </div>
                  </div>

                  {clickable && (
                    <button
                      type="button"
                      onClick={() => handleAction(issue)}
                      className="shrink-0 h-7 px-2.5 rounded text-[11px] font-medium bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 hover:border-blue-500 hover:text-blue-600 dark:hover:text-blue-400 cursor-pointer transition-colors"
                    >
                      {issue.actionTarget === 'form1'
                        ? 'Open Form 1'
                        : issue.actionTarget === 'form2'
                          ? 'Open Form 2'
                          : 'Inspect'}
                    </button>
                  )}
                </div>
              );
            })
          )}
        </div>

        {/* Footer Quick-Export Actions */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 bg-slate-50 dark:bg-[#0B0F17] border-t border-slate-200 dark:border-slate-800">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                onClose();
                onExportPdfReport();
              }}
              className="inline-flex items-center gap-1.5 h-8 px-2.5 text-xs font-medium rounded-md text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 cursor-pointer"
            >
              <FileText className="w-3.5 h-3.5 text-red-600" />
              PDF Report
            </button>
            <button
              type="button"
              onClick={() => {
                onClose();
                onExportAs9102();
              }}
              className="inline-flex items-center gap-1.5 h-8 px-2.5 text-xs font-medium rounded-md text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 cursor-pointer"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600" />
              AS9102 Excel
            </button>
            <button
              type="button"
              onClick={() => {
                onClose();
                onExportFullPackageZip();
              }}
              className="inline-flex items-center gap-1.5 h-8 px-2.5 text-xs font-medium rounded-md text-white bg-slate-900 hover:bg-slate-800 dark:bg-blue-600 dark:hover:bg-blue-500 cursor-pointer"
            >
              <FolderArchive className="w-3.5 h-3.5" />
              Full Package (.zip)
            </button>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="h-8 px-3 text-xs font-medium rounded-md text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
