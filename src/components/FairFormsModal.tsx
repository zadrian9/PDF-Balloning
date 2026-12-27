import React, { useEffect, useRef, useState } from 'react';
import { Download, FileSearch, Plus, Trash2, Upload, X } from 'lucide-react';
import {
  DEFAULT_SHOP_TEMPLATE,
  type FairForm1Data,
  type FairForm2Data,
  type FairHeader,
  type Form2Category,
  type ShopSampleCount,
  type ShopTemplateConfig,
} from '../types';
import {
  parseShopTemplateJson,
  serializeShopTemplateJson,
  triggerFileDownload,
} from '../utils/exportExcel';
import { useRestoreFocus } from '../hooks/useRestoreFocus';

interface FairFormsModalProps {
  isOpen: boolean;
  initialTab?: 'form1' | 'form2' | 'template';
  onClose: () => void;
  fairHeader: FairHeader;
  onChangeFairHeader: (patch: Partial<FairHeader>) => void;
  fairForm1: FairForm1Data;
  onChangeFairForm1: (next: FairForm1Data) => void;
  fairForm2: FairForm2Data;
  onChangeFairForm2: (next: FairForm2Data) => void;
  shopTemplate: ShopTemplateConfig;
  onChangeShopTemplate: (next: ShopTemplateConfig) => void;
  canExtractTitleBlock?: boolean;
  onExtractTitleBlock?: () => void;
  onExportFullFair: () => void;
  onExportShopSheet: () => void;
  onNotify: (message: string, tone?: 'info' | 'success' | 'warning' | 'error') => void;
}

function makeRowId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
}

export const FairFormsModal: React.FC<FairFormsModalProps> = ({
  isOpen,
  initialTab = 'form1',
  onClose,
  fairHeader,
  onChangeFairHeader,
  fairForm1,
  onChangeFairForm1,
  fairForm2,
  onChangeFairForm2,
  shopTemplate,
  onChangeShopTemplate,
  canExtractTitleBlock = false,
  onExtractTitleBlock,
  onExportFullFair,
  onExportShopSheet,
  onNotify,
}) => {
  useRestoreFocus(isOpen);
  const [activeTab, setActiveTab] = useState<'form1' | 'form2' | 'template'>(initialTab);
  const templateFileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isOpen) {
      setActiveTab(initialTab);
    }
  }, [isOpen, initialTab]);

  if (!isOpen) return null;

  const inputClass =
    'w-full h-8 px-2.5 text-xs rounded-md bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-1 focus:ring-blue-600';
  const labelClass = 'block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1';

  const handleAddSubAssembly = () => {
    onChangeFairForm1({
      ...fairForm1,
      subAssemblies: [
        ...fairForm1.subAssemblies,
        {
          id: makeRowId('sub'),
          partNumber: '',
          partName: '',
          partType: 'Detail',
          supplier: '',
          fairIdentifier: '',
        },
      ],
    });
  };

  const handleAddForm2Row = (category: Form2Category) => {
    onChangeFairForm2({
      ...fairForm2,
      items: [
        ...fairForm2.items,
        {
          id: makeRowId('f2'),
          category,
          name: '',
          specification: '',
          code: '',
          supplier: '',
          customerApproval: 'N/A',
          certNumber: '',
          functionalTestNo: '',
          acceptanceReportNo: '',
          comments: '',
        },
      ],
    });
  };

  const handleExportTemplateJson = () => {
    const json = serializeShopTemplateJson(shopTemplate);
    const stem = (shopTemplate.name || 'shop_template').replace(/[^a-zA-Z0-9._-]+/g, '_');
    triggerFileDownload(
      new Blob([json], { type: 'application/json;charset=utf-8' }),
      `${stem}.template.json`
    );
    onNotify('Exported shop inspection template JSON.', 'success');
  };

  const handleImportTemplateJson = async (file: File) => {
    try {
      const text = await file.text();
      const imported = parseShopTemplateJson(text);
      onChangeShopTemplate(imported);
      onNotify(`Loaded shop template "${imported.name}".`, 'success');
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Could not import template JSON.',
        'error'
      );
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="AS9102 FAIR Package and Shop Templates"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <input
        ref={templateFileRef}
        type="file"
        accept=".json,application/json"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void handleImportTemplateJson(f);
          e.target.value = '';
        }}
      />

      <div className="w-full max-w-4xl max-h-[90vh] flex flex-col rounded-lg bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-700 shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3 border-b border-slate-200 dark:border-slate-800">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              AS9102 Rev C FAIR Package &amp; Shop Templates
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Fields 1–4 stay cross-linked across Form 1, Form 2, and Form 3 on Excel export.
            </p>
          </div>
          <div className="flex items-center gap-2">
            {canExtractTitleBlock && onExtractTitleBlock && (
              <button
                type="button"
                onClick={onExtractTitleBlock}
                title="Scan Sheet 1 vector text for Part No., Rev, Drawing No., Material, and Finish"
                className="inline-flex items-center gap-1.5 h-7 px-2.5 text-xs font-medium rounded-md text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-blue-950/50 border border-blue-200 dark:border-blue-800 hover:bg-blue-100 dark:hover:bg-blue-900/50 transition-colors cursor-pointer"
              >
                <FileSearch className="w-3.5 h-3.5" />
                Auto-Fill from Title Block
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="w-7 h-7 inline-flex items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              aria-label="Close FAIR package editor"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Synced Header Fields 1-4 Bar */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5 px-5 py-2.5 bg-slate-50 dark:bg-slate-900/70 border-b border-slate-200 dark:border-slate-800">
          <div>
            <label className="block text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400 mb-0.5">
              1. Part Number
            </label>
            <input
              type="text"
              value={fairHeader.partNumber}
              onChange={(e) => onChangeFairHeader({ partNumber: e.target.value })}
              placeholder="e.g. PB-4420-C"
              className={inputClass}
            />
          </div>
          <div>
            <label className="block text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400 mb-0.5">
              2. Part Name
            </label>
            <input
              type="text"
              value={fairHeader.partName}
              onChange={(e) => onChangeFairHeader({ partName: e.target.value })}
              placeholder="Actuator Bracket"
              className={inputClass}
            />
          </div>
          <div>
            <label className="block text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400 mb-0.5">
              3. Serial Number
            </label>
            <input
              type="text"
              value={fairHeader.serialNumber}
              onChange={(e) => onChangeFairHeader({ serialNumber: e.target.value })}
              placeholder="SN-001"
              className={inputClass}
            />
          </div>
          <div>
            <label className="block text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400 mb-0.5">
              4. FAIR Identifier
            </label>
            <input
              type="text"
              value={fairHeader.fairIdentifier}
              onChange={(e) => onChangeFairHeader({ fairIdentifier: e.target.value })}
              placeholder="FAIR-2026-001"
              className={inputClass}
            />
          </div>
        </div>

        {/* Tabs */}
        <div className="flex items-center gap-1 px-5 pt-2.5 border-b border-slate-200 dark:border-slate-800">
          {(
            [
              ['form1', 'Form 1 — Part Accountability'],
              ['form2', `Form 2 — Materials & Processes (${fairForm2.items.length})`],
              ['template', `Shop Template (N=${shopTemplate.sampleCount})`],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setActiveTab(id)}
              className={`px-3 py-2 text-xs font-medium border-b-2 -mb-px transition-colors cursor-pointer ${
                activeTab === id
                  ? 'border-blue-600 text-blue-600 dark:text-blue-400'
                  : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {/* Tab Body */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          {activeTab === 'form1' && (
            <>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                <div>
                  <label className={labelClass}>5. Part Revision Level</label>
                  <input
                    type="text"
                    value={fairForm1.partRevisionLevel}
                    onChange={(e) =>
                      onChangeFairForm1({ ...fairForm1, partRevisionLevel: e.target.value })
                    }
                    placeholder="Rev C"
                    className={inputClass}
                  />
                </div>
                <div>
                  <label className={labelClass}>6. Drawing Number</label>
                  <input
                    type="text"
                    value={fairForm1.drawingNumber}
                    onChange={(e) =>
                      onChangeFairForm1({ ...fairForm1, drawingNumber: e.target.value })
                    }
                    placeholder="DWG-4420"
                    className={inputClass}
                  />
                </div>
                <div>
                  <label className={labelClass}>7. Drawing Rev Level</label>
                  <input
                    type="text"
                    value={fairForm1.drawingRevisionLevel}
                    onChange={(e) =>
                      onChangeFairForm1({ ...fairForm1, drawingRevisionLevel: e.target.value })
                    }
                    placeholder="C"
                    className={inputClass}
                  />
                </div>
                <div>
                  <label className={labelClass}>8. Additional Changes</label>
                  <input
                    type="text"
                    value={fairForm1.additionalChanges}
                    onChange={(e) =>
                      onChangeFairForm1({ ...fairForm1, additionalChanges: e.target.value })
                    }
                    placeholder="ECN / EO #"
                    className={inputClass}
                  />
                </div>
                <div>
                  <label className={labelClass}>9. Mfg Process Reference</label>
                  <input
                    type="text"
                    value={fairForm1.mfgProcessRef}
                    onChange={(e) =>
                      onChangeFairForm1({ ...fairForm1, mfgProcessRef: e.target.value })
                    }
                    placeholder="WO-10420"
                    className={inputClass}
                  />
                </div>
                <div>
                  <label className={labelClass}>10. Organization Name</label>
                  <input
                    type="text"
                    value={fairForm1.organizationName}
                    onChange={(e) =>
                      onChangeFairForm1({ ...fairForm1, organizationName: e.target.value })
                    }
                    placeholder="Precision Machining Co."
                    className={inputClass}
                  />
                </div>
                <div>
                  <label className={labelClass}>11. Supplier Code</label>
                  <input
                    type="text"
                    value={fairForm1.supplierCode}
                    onChange={(e) =>
                      onChangeFairForm1({ ...fairForm1, supplierCode: e.target.value })
                    }
                    placeholder="CAGE / Vendor ID"
                    className={inputClass}
                  />
                </div>
                <div>
                  <label className={labelClass}>12. P.O. Number</label>
                  <input
                    type="text"
                    value={fairForm1.poNumber}
                    onChange={(e) =>
                      onChangeFairForm1({ ...fairForm1, poNumber: e.target.value })
                    }
                    placeholder="PO-88341"
                    className={inputClass}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-4 gap-3 p-3 rounded-md bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800">
                <div>
                  <label className={labelClass}>13. Part Category</label>
                  <select
                    value={fairForm1.detailOrAssembly}
                    onChange={(e) =>
                      onChangeFairForm1({
                        ...fairForm1,
                        detailOrAssembly: e.target.value as 'Detail' | 'Assembly',
                      })
                    }
                    className={inputClass}
                  >
                    <option value="Detail">Detail Part</option>
                    <option value="Assembly">Assembly</option>
                  </select>
                </div>
                <div>
                  <label className={labelClass}>14. FAI Type</label>
                  <select
                    value={fairForm1.faiType}
                    onChange={(e) =>
                      onChangeFairForm1({
                        ...fairForm1,
                        faiType: e.target.value as 'Full' | 'Partial',
                      })
                    }
                    className={inputClass}
                  >
                    <option value="Full">Full FAI</option>
                    <option value="Partial">Partial / Delta FAI</option>
                  </select>
                </div>
                <div>
                  <label className={labelClass}>14b. Baseline Part / Rev</label>
                  <input
                    type="text"
                    value={fairForm1.baselinePartNumber}
                    disabled={fairForm1.faiType === 'Full'}
                    onChange={(e) =>
                      onChangeFairForm1({ ...fairForm1, baselinePartNumber: e.target.value })
                    }
                    placeholder="Rev B baseline"
                    className={`${inputClass} disabled:opacity-45`}
                  />
                </div>
                <div>
                  <label className={labelClass}>14c. Reason for Partial FAI</label>
                  <input
                    type="text"
                    value={fairForm1.partialFaiReason}
                    disabled={fairForm1.faiType === 'Full'}
                    onChange={(e) =>
                      onChangeFairForm1({ ...fairForm1, partialFaiReason: e.target.value })
                    }
                    placeholder="Drawing rev change / tooling"
                    className={`${inputClass} disabled:opacity-45`}
                  />
                </div>
              </div>

              {/* Sub-assembly index (Fields 15-18) */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                    Fields 15–18: Sub-Assembly / Detail Part Index
                  </h3>
                  <button
                    type="button"
                    onClick={handleAddSubAssembly}
                    className="inline-flex items-center gap-1 h-7 px-2.5 text-xs font-medium rounded-md text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-blue-950/50 border border-blue-200 dark:border-blue-800 hover:bg-blue-100 dark:hover:bg-blue-900/50 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Add Sub-Part
                  </button>
                </div>
                {fairForm1.subAssemblies.length === 0 ? (
                  <p className="text-xs text-slate-500 dark:text-slate-400 px-3 py-2 rounded-md border border-dashed border-slate-200 dark:border-slate-700">
                    No sub-assemblies listed (exports as N/A for standalone detail parts).
                  </p>
                ) : (
                  <div className="border border-slate-200 dark:border-slate-800 rounded-md overflow-hidden">
                    <table className="w-full text-xs">
                      <thead className="bg-slate-50 dark:bg-slate-900 text-slate-600 dark:text-slate-400">
                        <tr>
                          <th className="px-2 py-1.5 text-left font-medium">15. Part No.</th>
                          <th className="px-2 py-1.5 text-left font-medium">16. Part Name</th>
                          <th className="px-2 py-1.5 text-left font-medium">17. Type</th>
                          <th className="px-2 py-1.5 text-left font-medium">Supplier</th>
                          <th className="px-2 py-1.5 text-left font-medium">18. FAIR ID</th>
                          <th className="w-8" />
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                        {fairForm1.subAssemblies.map((sub, i) => (
                          <tr key={sub.id}>
                            <td className="p-1">
                              <input
                                type="text"
                                value={sub.partNumber}
                                onChange={(e) => {
                                  const next = [...fairForm1.subAssemblies];
                                  next[i] = { ...sub, partNumber: e.target.value };
                                  onChangeFairForm1({ ...fairForm1, subAssemblies: next });
                                }}
                                className={inputClass}
                              />
                            </td>
                            <td className="p-1">
                              <input
                                type="text"
                                value={sub.partName}
                                onChange={(e) => {
                                  const next = [...fairForm1.subAssemblies];
                                  next[i] = { ...sub, partName: e.target.value };
                                  onChangeFairForm1({ ...fairForm1, subAssemblies: next });
                                }}
                                className={inputClass}
                              />
                            </td>
                            <td className="p-1">
                              <input
                                type="text"
                                value={sub.partType}
                                onChange={(e) => {
                                  const next = [...fairForm1.subAssemblies];
                                  next[i] = { ...sub, partType: e.target.value };
                                  onChangeFairForm1({ ...fairForm1, subAssemblies: next });
                                }}
                                className={inputClass}
                              />
                            </td>
                            <td className="p-1">
                              <input
                                type="text"
                                value={sub.supplier}
                                onChange={(e) => {
                                  const next = [...fairForm1.subAssemblies];
                                  next[i] = { ...sub, supplier: e.target.value };
                                  onChangeFairForm1({ ...fairForm1, subAssemblies: next });
                                }}
                                className={inputClass}
                              />
                            </td>
                            <td className="p-1">
                              <input
                                type="text"
                                value={sub.fairIdentifier}
                                onChange={(e) => {
                                  const next = [...fairForm1.subAssemblies];
                                  next[i] = { ...sub, fairIdentifier: e.target.value };
                                  onChangeFairForm1({ ...fairForm1, subAssemblies: next });
                                }}
                                className={inputClass}
                              />
                            </td>
                            <td className="p-1 text-center">
                              <button
                                type="button"
                                onClick={() =>
                                  onChangeFairForm1({
                                    ...fairForm1,
                                    subAssemblies: fairForm1.subAssemblies.filter(
                                      (s) => s.id !== sub.id
                                    ),
                                  })
                                }
                                className="p-1 text-slate-400 hover:text-red-600 cursor-pointer"
                                aria-label="Remove sub-assembly"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* Sign-off & Completion (Fields 19-26) */}
              <div className="grid grid-cols-2 md:grid-cols-3 gap-3 pt-2 border-t border-slate-200 dark:border-slate-800">
                <div>
                  <label className={labelClass}>21. Verified / Prepared By</label>
                  <input
                    type="text"
                    value={fairForm1.preparedBy}
                    onChange={(e) =>
                      onChangeFairForm1({ ...fairForm1, preparedBy: e.target.value })
                    }
                    className={inputClass}
                  />
                </div>
                <div>
                  <label className={labelClass}>22. Date</label>
                  <input
                    type="date"
                    value={fairForm1.preparedDate}
                    onChange={(e) =>
                      onChangeFairForm1({ ...fairForm1, preparedDate: e.target.value })
                    }
                    className={inputClass}
                  />
                </div>
                <div className="flex items-end pb-1">
                  <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={fairForm1.faiComplete}
                      onChange={(e) =>
                        onChangeFairForm1({ ...fairForm1, faiComplete: e.target.checked })
                      }
                      className="rounded border-slate-300 dark:border-slate-600 accent-blue-600"
                    />
                    <span>19. FAI Complete (No open NCRs)</span>
                  </label>
                </div>
                <div>
                  <label className={labelClass}>23. Reviewed / Approved By</label>
                  <input
                    type="text"
                    value={fairForm1.reviewedBy}
                    onChange={(e) =>
                      onChangeFairForm1({ ...fairForm1, reviewedBy: e.target.value })
                    }
                    className={inputClass}
                  />
                </div>
                <div>
                  <label className={labelClass}>24. Review Date</label>
                  <input
                    type="date"
                    value={fairForm1.reviewedDate}
                    onChange={(e) =>
                      onChangeFairForm1({ ...fairForm1, reviewedDate: e.target.value })
                    }
                    className={inputClass}
                  />
                </div>
                <div>
                  <label className={labelClass}>25. Customer Approval</label>
                  <input
                    type="text"
                    value={fairForm1.customerApprovedBy}
                    onChange={(e) =>
                      onChangeFairForm1({ ...fairForm1, customerApprovedBy: e.target.value })
                    }
                    className={inputClass}
                  />
                </div>
                <div>
                  <label className={labelClass}>26. Customer Approval Date</label>
                  <input
                    type="date"
                    value={fairForm1.customerApprovedDate}
                    onChange={(e) =>
                      onChangeFairForm1({ ...fairForm1, customerApprovedDate: e.target.value })
                    }
                    className={inputClass}
                  />
                </div>
              </div>
              <div>
                <label className={labelClass}>20. Form 1 Comments</label>
                <input
                  type="text"
                  value={fairForm1.comments}
                  onChange={(e) =>
                    onChangeFairForm1({ ...fairForm1, comments: e.target.value })
                  }
                  placeholder="Optional FAIR package notes or deviations"
                  className={inputClass}
                />
              </div>
            </>
          )}

          {activeTab === 'form2' && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs text-slate-600 dark:text-slate-300">
                  Record raw materials, heat treat / anodize / NDT special processes, and functional tests.
                </p>
                <div className="flex items-center gap-1.5">
                  {(['Material', 'Special Process', 'Functional Test'] as const).map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => handleAddForm2Row(cat)}
                      className="inline-flex items-center gap-1 h-7 px-2.5 text-xs font-medium rounded-md text-slate-700 dark:text-slate-200 bg-slate-100 hover:bg-slate-200/80 dark:bg-slate-800 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 cursor-pointer"
                    >
                      <Plus className="w-3 h-3" />
                      {cat}
                    </button>
                  ))}
                </div>
              </div>

              {fairForm2.items.length === 0 ? (
                <div className="px-4 py-8 text-center rounded-md border border-dashed border-slate-300 dark:border-slate-700 text-xs text-slate-500 dark:text-slate-400">
                  No Form 2 entries yet. Click <strong>+ Material</strong>,{' '}
                  <strong>+ Special Process</strong>, or <strong>+ Functional Test</strong> above.
                </div>
              ) : (
                <div className="border border-slate-200 dark:border-slate-800 rounded-md overflow-x-auto">
                  <table className="w-full min-w-[980px] text-xs">
                    <thead className="bg-slate-50 dark:bg-slate-900 text-slate-600 dark:text-slate-400">
                      <tr>
                        <th className="px-2 py-1.5 text-left font-medium w-28">Category</th>
                        <th className="px-2 py-1.5 text-left font-medium">5. Name</th>
                        <th className="px-2 py-1.5 text-left font-medium">6. Spec No.</th>
                        <th className="px-2 py-1.5 text-left font-medium w-20">7. Code</th>
                        <th className="px-2 py-1.5 text-left font-medium">8. Supplier</th>
                        <th className="px-2 py-1.5 text-left font-medium w-20">9. Appr.</th>
                        <th className="px-2 py-1.5 text-left font-medium">10. Cert / CoC #</th>
                        <th className="px-2 py-1.5 text-left font-medium">11. Func. Test #</th>
                        <th className="px-2 py-1.5 text-left font-medium">12. Accept. Rpt #</th>
                        <th className="px-2 py-1.5 text-left font-medium">13. Comments</th>
                        <th className="w-8" />
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                      {fairForm2.items.map((item, i) => (
                        <tr key={item.id}>
                          <td className="p-1">
                            <select
                              value={item.category}
                              onChange={(e) => {
                                const next = [...fairForm2.items];
                                next[i] = { ...item, category: e.target.value as Form2Category };
                                onChangeFairForm2({ ...fairForm2, items: next });
                              }}
                              className={inputClass}
                            >
                              <option value="Material">Material</option>
                              <option value="Special Process">Special Process</option>
                              <option value="Functional Test">Functional Test</option>
                            </select>
                          </td>
                          <td className="p-1">
                            <input
                              type="text"
                              value={item.name}
                              placeholder="7075-T651 / Type III Anodize"
                              onChange={(e) => {
                                const next = [...fairForm2.items];
                                next[i] = { ...item, name: e.target.value };
                                onChangeFairForm2({ ...fairForm2, items: next });
                              }}
                              className={inputClass}
                            />
                          </td>
                          <td className="p-1">
                            <input
                              type="text"
                              value={item.specification}
                              placeholder="AMS-QQ-A-250/12"
                              onChange={(e) => {
                                const next = [...fairForm2.items];
                                next[i] = { ...item, specification: e.target.value };
                                onChangeFairForm2({ ...fairForm2, items: next });
                              }}
                              className={`${inputClass} font-mono`}
                            />
                          </td>
                          <td className="p-1">
                            <input
                              type="text"
                              value={item.code}
                              placeholder="Code"
                              onChange={(e) => {
                                const next = [...fairForm2.items];
                                next[i] = { ...item, code: e.target.value };
                                onChangeFairForm2({ ...fairForm2, items: next });
                              }}
                              className={`${inputClass} font-mono`}
                            />
                          </td>
                          <td className="p-1">
                            <input
                              type="text"
                              value={item.supplier}
                              placeholder="Supplier / NADCAP"
                              onChange={(e) => {
                                const next = [...fairForm2.items];
                                next[i] = { ...item, supplier: e.target.value };
                                onChangeFairForm2({ ...fairForm2, items: next });
                              }}
                              className={inputClass}
                            />
                          </td>
                          <td className="p-1">
                            <select
                              value={item.customerApproval}
                              onChange={(e) => {
                                const next = [...fairForm2.items];
                                next[i] = {
                                  ...item,
                                  customerApproval: e.target.value as 'Yes' | 'No' | 'N/A',
                                };
                                onChangeFairForm2({ ...fairForm2, items: next });
                              }}
                              className={inputClass}
                            >
                              <option value="Yes">Yes</option>
                              <option value="No">No</option>
                              <option value="N/A">N/A</option>
                            </select>
                          </td>
                          <td className="p-1">
                            <input
                              type="text"
                              value={item.certNumber}
                              placeholder="Cert / Lot #"
                              onChange={(e) => {
                                const next = [...fairForm2.items];
                                next[i] = { ...item, certNumber: e.target.value };
                                onChangeFairForm2({ ...fairForm2, items: next });
                              }}
                              className={`${inputClass} font-mono`}
                            />
                          </td>
                          <td className="p-1">
                            <input
                              type="text"
                              value={item.functionalTestNo}
                              placeholder="ATP-100"
                              onChange={(e) => {
                                const next = [...fairForm2.items];
                                next[i] = { ...item, functionalTestNo: e.target.value };
                                onChangeFairForm2({ ...fairForm2, items: next });
                              }}
                              className={`${inputClass} font-mono`}
                            />
                          </td>
                          <td className="p-1">
                            <input
                              type="text"
                              value={item.acceptanceReportNo}
                              placeholder="Report #"
                              onChange={(e) => {
                                const next = [...fairForm2.items];
                                next[i] = { ...item, acceptanceReportNo: e.target.value };
                                onChangeFairForm2({ ...fairForm2, items: next });
                              }}
                              className={`${inputClass} font-mono`}
                            />
                          </td>
                          <td className="p-1">
                            <input
                              type="text"
                              value={item.comments}
                              placeholder="Notes"
                              onChange={(e) => {
                                const next = [...fairForm2.items];
                                next[i] = { ...item, comments: e.target.value };
                                onChangeFairForm2({ ...fairForm2, items: next });
                              }}
                              className={inputClass}
                            />
                          </td>
                          <td className="p-1 text-center">
                            <button
                              type="button"
                              onClick={() =>
                                onChangeFairForm2({
                                  ...fairForm2,
                                  items: fairForm2.items.filter((x) => x.id !== item.id),
                                })
                              }
                              className="p-1 text-slate-400 hover:text-red-600 cursor-pointer"
                              aria-label="Remove Form 2 item"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              <div className="grid grid-cols-2 gap-3 pt-2 border-t border-slate-200 dark:border-slate-800 max-w-md">
                <div>
                  <label className={labelClass}>Form 2 Prepared By</label>
                  <input
                    type="text"
                    value={fairForm2.preparedBy}
                    onChange={(e) =>
                      onChangeFairForm2({ ...fairForm2, preparedBy: e.target.value })
                    }
                    placeholder="Quality Engineer"
                    className={inputClass}
                  />
                </div>
                <div>
                  <label className={labelClass}>Date</label>
                  <input
                    type="date"
                    value={fairForm2.preparedDate}
                    onChange={(e) =>
                      onChangeFairForm2({ ...fairForm2, preparedDate: e.target.value })
                    }
                    className={inputClass}
                  />
                </div>
              </div>
            </div>
          )}

          {activeTab === 'template' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div className="flex-1 min-w-[200px]">
                  <label className={labelClass}>Template Name</label>
                  <input
                    type="text"
                    value={shopTemplate.name}
                    onChange={(e) =>
                      onChangeShopTemplate({ ...shopTemplate, name: e.target.value })
                    }
                    className={inputClass}
                  />
                </div>
                <div>
                  <label className={labelClass}>Sample Columns (N)</label>
                  <div className="inline-flex rounded-md border border-slate-200 dark:border-slate-700 overflow-hidden">
                    {([1, 3, 5, 10] as ShopSampleCount[]).map((n) => (
                      <button
                        key={n}
                        type="button"
                        onClick={() =>
                          onChangeShopTemplate({ ...shopTemplate, sampleCount: n })
                        }
                        className={`h-8 px-3 text-xs font-mono font-medium cursor-pointer transition-colors ${
                          shopTemplate.sampleCount === n
                            ? 'bg-blue-600 text-white'
                            : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700'
                        }`}
                      >
                        N={n}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => templateFileRef.current?.click()}
                    className="inline-flex items-center gap-1.5 h-8 px-2.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    Import JSON
                  </button>
                  <button
                    type="button"
                    onClick={handleExportTemplateJson}
                    className="inline-flex items-center gap-1.5 h-8 px-2.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Export JSON
                  </button>
                  <button
                    type="button"
                    onClick={() => onChangeShopTemplate(DEFAULT_SHOP_TEMPLATE)}
                    className="h-8 px-2.5 text-xs text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
                  >
                    Reset
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-6 p-3 rounded-md bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800">
                <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={shopTemplate.includePassFailFormula}
                    onChange={(e) =>
                      onChangeShopTemplate({
                        ...shopTemplate,
                        includePassFailFormula: e.target.checked,
                      })
                    }
                    className="rounded accent-blue-600"
                  />
                  <span>Include live Excel IF Pass/Fail column</span>
                </label>
                <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={shopTemplate.highlightOutOfTolerance}
                    onChange={(e) =>
                      onChangeShopTemplate({
                        ...shopTemplate,
                        highlightOutOfTolerance: e.target.checked,
                      })
                    }
                    className="rounded accent-blue-600"
                  />
                  <span>Conditional formatting (highlight out-of-tolerance values in red)</span>
                </label>
              </div>

              <div>
                <h3 className="text-xs font-semibold text-slate-800 dark:text-slate-200 mb-2">
                  Column Visibility &amp; Custom Headers
                </h3>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {shopTemplate.columns.map((col, idx) => (
                    <div
                      key={col.key}
                      className="flex items-center gap-2 p-2 rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/40"
                    >
                      <input
                        type="checkbox"
                        checked={col.visible}
                        onChange={(e) => {
                          const next = [...shopTemplate.columns];
                          next[idx] = { ...col, visible: e.target.checked };
                          onChangeShopTemplate({ ...shopTemplate, columns: next });
                        }}
                        className="rounded accent-blue-600 shrink-0"
                        aria-label={`Toggle ${col.label} column`}
                      />
                      <input
                        type="text"
                        value={col.label}
                        onChange={(e) => {
                          const next = [...shopTemplate.columns];
                          next[idx] = { ...col, label: e.target.value };
                          onChangeShopTemplate({ ...shopTemplate, columns: next });
                        }}
                        className="w-full h-6 px-1.5 text-xs bg-transparent border-b border-transparent focus:border-blue-500 text-slate-800 dark:text-slate-200 focus:outline-none"
                      />
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/70">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onExportFullFair}
              className="inline-flex items-center gap-1.5 h-8 px-3 text-xs font-medium rounded-md text-white bg-emerald-600 hover:bg-emerald-700 transition-colors cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Export 3-Tab AS9102 FAIR (.xlsx)
            </button>
            <button
              type="button"
              onClick={onExportShopSheet}
              className="inline-flex items-center gap-1.5 h-8 px-3 text-xs font-medium rounded-md text-slate-800 dark:text-slate-100 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Export Shop Sheet (N={shopTemplate.sampleCount})
            </button>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="h-8 px-4 text-xs font-medium rounded-md text-white bg-slate-900 dark:bg-blue-600 hover:bg-slate-800 dark:hover:bg-blue-500 transition-colors cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
