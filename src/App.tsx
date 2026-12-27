import React, { useCallback, useEffect, useRef, useState } from 'react';
import { DrawingCanvas, type DrawingCanvasHandle } from './components/DrawingCanvas';
import { FairFormsModal } from './components/FairFormsModal';
import { FairReadinessModal } from './components/FairReadinessModal';
import { InspectionTable } from './components/InspectionTable';
import { OfflineIndicator } from './components/PWAInstallButton';
import { SettingsModal } from './components/SettingsModal';
import { SheetThumbnailDrawer } from './components/SheetThumbnailDrawer';
import { ShortcutsModal } from './components/ShortcutsModal';
import { StorageSetupModal } from './components/StorageSetupModal';
import { Toolbar } from './components/Toolbar';
import { downloadProjectJson } from './state/persistence';
import { useProjectStore } from './state/useProjectStore';
import {
  generateAs9102FullFairWorkbook,
  generateInspectionCsv,
  generateShopSheetWorkbook,
  triggerFileDownload,
} from './utils/exportExcel';
import {
  generateFullInspectionPackageZip,
  generatePerSheetPdfZip,
} from './utils/exportBatch';
import { exportBalloonedPdfBytes, exportSingleSheetPdfBytes } from './utils/exportPdf';
import { generatePrintableFairPdfReport } from './utils/exportPdfReport';
import { registerAgentBridge, type AgentBridgeController } from './utils/agentBridge';

function safeExportStem(partNumber: string, fileName: string): string {
  const raw = (partNumber || fileName || 'print_inspection').replace(/\.[^.]+$/, '');
  return raw.replace(/[^a-zA-Z0-9._-]+/g, '_') || 'print_inspection';
}

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}

export default function App() {
  const store = useProjectStore();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [fairModalOpen, setFairModalOpen] = useState(false);
  const [fairModalTab, setFairModalTab] = useState<'form1' | 'form2' | 'template'>('form1');
  const [readinessOpen, setReadinessOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [showThumbnails, setShowThumbnails] = useState(false);
  const workspaceRef = useRef<HTMLDivElement>(null);
  const canvasHandleRef = useRef<DrawingCanvasHandle>(null);

  const openFairForms = useCallback((tab: 'form1' | 'form2' | 'template') => {
    setFairModalTab(tab);
    setFairModalOpen(true);
  }, []);

  // Full CAD keyboard shortcuts (V/B/C/A/R/?, Ctrl+Z/Y, Delete/Backspace, Arrow nudge, Escape)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;

      // Undo / Redo works when not typing inside a text field and not blocked by modals
      if (mod && !isEditableElement(e.target) && !settingsOpen && !shortcutsOpen && !readinessOpen) {
        const key = e.key.toLowerCase();
        if (key === 'z' && !e.shiftKey) {
          e.preventDefault();
          store.undo();
          return;
        }
        if (key === 'y' || (key === 'z' && e.shiftKey)) {
          e.preventDefault();
          store.redo();
          return;
        }
      }

      if (e.key === 'Escape') {
        if (store.pendingProjectImport) {
          store.cancelProjectImport();
        } else if (shortcutsOpen) {
          setShortcutsOpen(false);
        } else if (readinessOpen) {
          setReadinessOpen(false);
        } else if (settingsOpen) {
          setSettingsOpen(false);
        } else if (fairModalOpen) {
          setFairModalOpen(false);
        } else if (store.autoCandidates.length > 0) {
          store.dismissAutoCandidates();
        } else if (store.selectedCloudId) {
          store.setSelectedCloudId(null);
        } else if (store.selectedIds.length > 0) {
          store.setSelectedIds([]);
        }
        return;
      }

      if (isEditableElement(e.target)) return;

      if (!mod && !e.altKey && e.key === '?') {
        e.preventDefault();
        setShortcutsOpen((v) => !v);
        return;
      }

      if (settingsOpen || fairModalOpen || shortcutsOpen || readinessOpen) return;

      const lower = e.key.toLowerCase();
      if (!mod && !e.altKey && lower === 'v') {
        store.setTool('select');
        return;
      }
      if (!mod && !e.altKey && lower === 'b') {
        store.setTool('balloon');
        return;
      }
      if (!mod && !e.altKey && lower === 'c') {
        store.setTool('box');
        return;
      }
      if (!mod && !e.altKey && lower === 'a') {
        store.setTool('auto-area');
        return;
      }
      if (!mod && !e.altKey && lower === 'r') {
        store.setTool('cloud');
        return;
      }

      if (e.key === 'Delete' || e.key === 'Backspace') {
        if (store.selectedCloudId) {
          e.preventDefault();
          store.deleteRevisionCloud(store.selectedCloudId);
          return;
        }
        if (store.selectedIds.length > 0) {
          e.preventDefault();
          store.deleteBalloons(store.selectedIds);
          return;
        }
      }

      if (
        store.selectedIds.length > 0 &&
        (e.key === 'ArrowUp' ||
          e.key === 'ArrowDown' ||
          e.key === 'ArrowLeft' ||
          e.key === 'ArrowRight')
      ) {
        e.preventDefault();
        const step = e.shiftKey ? 0.01 : 0.002;
        const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
        const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
        store.moveBalloonsByDelta(store.selectedIds, dx, dy);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [fairModalOpen, readinessOpen, settingsOpen, shortcutsOpen, store]);

  const handleSplitterPointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      e.preventDefault();
      const container = workspaceRef.current;
      if (!container) return;

      const onMove = (ev: PointerEvent) => {
        const rect = container.getBoundingClientRect();
        if (store.splitOrientation === 'horizontal') {
          const ratio = (ev.clientY - rect.top) / Math.max(1, rect.height);
          store.setSplitRatio(Math.max(0.25, Math.min(0.8, ratio)));
        } else {
          const ratio = (ev.clientX - rect.left) / Math.max(1, rect.width);
          store.setSplitRatio(Math.max(0.25, Math.min(0.8, ratio)));
        }
      };

      const onUp = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onUp);
        window.removeEventListener('blur', onUp);
      };

      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onUp);
      window.addEventListener('blur', onUp);
    },
    [store]
  );

  const handleExportPdf = async () => {
    if (!store.originalPdfBytes) return;
    store.setIsExporting(true);
    try {
      const stamped = await exportBalloonedPdfBytes(
        store.originalPdfBytes,
        store.balloons,
        store.balloonStyle,
        store.revisionClouds,
        store.exportBranding
      );
      const stem = safeExportStem(store.fairHeader.partNumber, store.fileName);
      const blob = new Blob([new Uint8Array(stamped)], { type: 'application/pdf' });
      triggerFileDownload(blob, `${stem}_ballooned.pdf`);
      store.notify('Exported vector ballooned PDF.', 'success');
    } catch (err) {
      store.notify(
        err instanceof Error ? err.message : 'Failed to export ballooned PDF.',
        'error'
      );
    } finally {
      store.setIsExporting(false);
    }
  };

  const handleExportCurrentSheetPdf = async () => {
    if (!store.originalPdfBytes) return;
    store.setIsExporting(true);
    try {
      const stamped = await exportSingleSheetPdfBytes(
        store.originalPdfBytes,
        store.currentPage,
        store.balloons,
        store.balloonStyle,
        store.revisionClouds,
        store.exportBranding
      );
      const stem = safeExportStem(store.fairHeader.partNumber, store.fileName);
      const sheetTag = String(store.currentPage).padStart(2, '0');
      const blob = new Blob([new Uint8Array(stamped)], { type: 'application/pdf' });
      triggerFileDownload(blob, `${stem}_sheet_${sheetTag}.pdf`);
      store.notify(`Exported Sheet ${store.currentPage} vector PDF.`, 'success');
    } catch (err) {
      store.notify(
        err instanceof Error ? err.message : 'Failed to export current sheet PDF.',
        'error'
      );
    } finally {
      store.setIsExporting(false);
    }
  };

  const handleExportBatchSheetZip = async () => {
    if (!store.originalPdfBytes) return;
    store.setIsExporting(true);
    try {
      const stem = safeExportStem(store.fairHeader.partNumber, store.fileName);
      const zipBytes = await generatePerSheetPdfZip(
        store.originalPdfBytes,
        store.balloons,
        store.balloonStyle,
        stem,
        store.revisionClouds,
        store.exportBranding
      );
      const blob = new Blob([new Uint8Array(zipBytes)], { type: 'application/zip' });
      triggerFileDownload(blob, `${stem}_per_sheet_PDFs.zip`);
      store.notify(`Exported ${store.pageCount} per-sheet vector PDFs as ZIP.`, 'success');
    } catch (err) {
      store.notify(
        err instanceof Error ? err.message : 'Failed to create batch per-sheet ZIP.',
        'error'
      );
    } finally {
      store.setIsExporting(false);
    }
  };

  const handleExportFullPackageZip = async () => {
    store.setIsExporting(true);
    try {
      const stem = safeExportStem(store.fairHeader.partNumber, store.fileName);
      const zipBytes = await generateFullInspectionPackageZip({
        originalPdfBytes: store.originalPdfBytes,
        fileName: store.fileName,
        stem,
        fairHeader: store.fairHeader,
        fairForm1: store.fairForm1,
        fairForm2: store.fairForm2,
        shopTemplate: store.shopTemplate,
        tolerances: store.tolerances,
        zoneGrid: store.zoneGrid,
        balloonStyle: store.balloonStyle,
        numbering: store.numbering,
        exportBranding: store.exportBranding,
        balloons: store.balloons,
        revisionClouds: store.revisionClouds,
      });
      const blob = new Blob([new Uint8Array(zipBytes)], { type: 'application/zip' });
      triggerFileDownload(blob, `${stem}_FAIR_Inspection_Package.zip`);
      store.notify('Exported complete FAIR & Shop Inspection Package (.zip).', 'success');
    } catch (err) {
      store.notify(
        err instanceof Error ? err.message : 'Failed to create inspection package ZIP.',
        'error'
      );
    } finally {
      store.setIsExporting(false);
    }
  };

  const handleExportAs9102 = async () => {
    store.setIsExporting(true);
    try {
      const bytes = await generateAs9102FullFairWorkbook(
        store.fairHeader,
        store.fairForm1,
        store.fairForm2,
        store.balloons
      );
      const stem = safeExportStem(store.fairHeader.partNumber, store.fileName);
      const blob = new Blob([new Uint8Array(bytes)], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });
      triggerFileDownload(blob, `${stem}_AS9102_FAIR_Package.xlsx`);
      store.notify('Exported full 3-tab AS9102 Rev C FAIR workbook (Forms 1–3).', 'success');
    } catch (err) {
      store.notify(
        err instanceof Error ? err.message : 'Failed to export AS9102 Excel file.',
        'error'
      );
    } finally {
      store.setIsExporting(false);
    }
  };

  const handleExportShopSheet = async () => {
    store.setIsExporting(true);
    try {
      const bytes = await generateShopSheetWorkbook(
        store.fairHeader,
        store.balloons,
        store.tolerances,
        store.fileName,
        store.shopTemplate
      );
      const stem = safeExportStem(store.fairHeader.partNumber, store.fileName);
      const blob = new Blob([new Uint8Array(bytes)], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });
      triggerFileDownload(blob, `${stem}_Shop_Inspection.xlsx`);
      store.notify('Exported Shop Floor Inspection workbook with live Pass/Fail.', 'success');
    } catch (err) {
      store.notify(
        err instanceof Error ? err.message : 'Failed to export Shop Sheet Excel file.',
        'error'
      );
    } finally {
      store.setIsExporting(false);
    }
  };

  const handleExportPdfReport = async () => {
    store.setIsExporting(true);
    try {
      const pdfBytes = await generatePrintableFairPdfReport({
        fairHeader: store.fairHeader,
        fairForm1: store.fairForm1,
        fairForm2: store.fairForm2,
        balloons: store.balloons,
        tolerances: store.tolerances,
        shopTemplate: store.shopTemplate,
        fileName: store.fileName,
        exportBranding: store.exportBranding,
      });
      const stem = safeExportStem(store.fairHeader.partNumber, store.fileName);
      const blob = new Blob([new Uint8Array(pdfBytes)], { type: 'application/pdf' });
      triggerFileDownload(blob, `${stem}_FAIR_Inspection_Report.pdf`);
      store.notify('Exported printable vector FAIR & Shop Inspection Report (.pdf).', 'success');
    } catch (err) {
      store.notify(
        err instanceof Error ? err.message : 'Failed to generate printable PDF report.',
        'error'
      );
    } finally {
      store.setIsExporting(false);
    }
  };

  const handleExportCsv = () => {
    const csv = generateInspectionCsv(store.fairHeader, store.balloons);
    const stem = safeExportStem(store.fairHeader.partNumber, store.fileName);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    triggerFileDownload(blob, `${stem}_inspection.csv`);
    store.notify('Exported inspection CSV.', 'success');
  };

  const handleSaveProjectJson = () => {
    downloadProjectJson({
      fileName: store.fileName,
      fairHeader: store.fairHeader,
      fairForm1: store.fairForm1,
      fairForm2: store.fairForm2,
      shopTemplate: store.shopTemplate,
      tolerances: store.tolerances,
      zoneGrid: store.zoneGrid,
      balloonStyle: store.balloonStyle,
      numbering: store.numbering,
      exportBranding: store.exportBranding,
      balloons: store.balloons,
      revisionClouds: store.revisionClouds,
    });
    store.notify('Saved .balloon.json project file.', 'success');
  };

  // Expose live `window.printBalloon` & W3C WebMCP tools without re-registering on every render
  const agentControllerRef = useRef<AgentBridgeController | null>(null);
  agentControllerRef.current = {
    getSnapshot: () => ({
      hasDocument: Boolean(store.pdfDoc),
      fileName: store.fileName,
      pageCount: store.pageCount,
      currentPage: store.currentPage,
      fairHeader: store.fairHeader,
      fairForm1: store.fairForm1,
      fairForm2: store.fairForm2,
      shopTemplate: store.shopTemplate,
      tolerances: store.tolerances,
      zoneGrid: store.zoneGrid,
      balloonStyle: store.balloonStyle,
      numbering: store.numbering,
      exportBranding: store.exportBranding,
      balloons: store.balloons,
      revisionClouds: store.revisionClouds,
      selectedIds: store.selectedIds,
    }),
    canUndo: store.canUndo,
    canRedo: store.canRedo,
    undo: store.undo,
    redo: store.redo,
    loadSampleDrawing: store.loadSampleDrawing,
    addProgrammaticBalloon: store.addProgrammaticBalloon,
    updateBalloonField: store.updateBalloonField,
    updateBalloonMeasuredValue: store.updateBalloonMeasuredValue,
    deleteBalloon: store.deleteBalloon,
    importCmmCsvText: store.importCmmCsvText,
    renumberBalloons: store.renumberBalloons,
    bulkUpdateBalloons: store.bulkUpdateBalloons,
    setExportBranding: store.setExportBranding,
    patchFairHeader: store.patchFairHeader,
    setFairForm1: store.setFairForm1,
    loadProjectJsonText: store.loadProjectJsonText,
    rotateCurrentSheet: store.rotateCurrentSheet,
    setCurrentPage: store.setCurrentPage,
    focusBalloonById: (id) => {
      store.selectBalloonAndFocusPage(id, false);
      canvasHandleRef.current?.focusBalloon(id);
    },
    exportAs9102: handleExportAs9102,
    exportShopSheet: handleExportShopSheet,
    exportPdfReport: handleExportPdfReport,
    exportBalloonedPdf: handleExportPdf,
    exportFullPackageZip: handleExportFullPackageZip,
  };

  useEffect(() => {
    return registerAgentBridge(() => {
      if (!agentControllerRef.current) {
        throw new Error('PrintBalloon agent controller is not initialized.');
      }
      return agentControllerRef.current;
    });
  }, []);

  const isTopBottom = store.splitOrientation === 'horizontal';
  const primaryPct = `${Math.round(store.splitRatio * 100)}%`;

  return (
    <div className="h-screen w-screen flex flex-col overflow-hidden bg-slate-50 dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100">
      <Toolbar
        hasDocument={Boolean(store.pdfDoc)}
        fileName={store.fileName}
        pageCount={store.pageCount}
        currentPage={store.currentPage}
        onChangePage={store.setCurrentPage}
        onRotateSheet={(deg) => void store.rotateCurrentSheet(deg)}
        zoom={store.zoom}
        onChangeZoom={store.setZoom}
        onFitWidth={() => canvasHandleRef.current?.fitWidth()}
        onFitPage={() => canvasHandleRef.current?.fitPage()}
        tool={store.tool}
        onChangeTool={store.setTool}
        ocrRotation={store.ocrRotation}
        onChangeOcrRotation={store.setOcrRotation}
        canUndo={store.canUndo}
        canRedo={store.canRedo}
        onUndo={store.undo}
        onRedo={store.redo}
        splitOrientation={store.splitOrientation}
        onToggleSplitOrientation={store.toggleSplitOrientation}
        theme={store.theme}
        onToggleTheme={store.toggleTheme}
        tolerances={store.tolerances}
        balloonCount={store.balloons.length}
        isExporting={store.isExporting}
        isAutoDetecting={store.isAutoDetecting}
        hasDiffOverlay={Boolean(store.previousPdfDoc)}
        diffOverlayEnabled={store.diffOverlayEnabled}
        shopSampleCount={store.shopTemplate.sampleCount}
        onAutoDetectPage={() => void canvasHandleRef.current?.runAutoDetectPage()}
        onToggleDiffOverlay={() => store.setDiffOverlayEnabled((v) => !v)}
        onOpenFairForms={openFairForms}
        onOpenReadinessCheck={() => setReadinessOpen(true)}
        onOpenFile={store.openDrawingFile}
        onSwapRevision={store.swapPdfRevision}
        onLoadProjectJson={store.loadProjectJsonFile}
        onSaveProjectJson={handleSaveProjectJson}
        onExportPdf={handleExportPdf}
        onExportCurrentSheetPdf={handleExportCurrentSheetPdf}
        onExportBatchSheetZip={handleExportBatchSheetZip}
        onExportFullPackageZip={handleExportFullPackageZip}
        onExportAs9102={handleExportAs9102}
        onExportShopSheet={handleExportShopSheet}
        onExportPdfReport={handleExportPdfReport}
        onExportCsv={handleExportCsv}
        onOpenSettings={() => setSettingsOpen(true)}
        showThumbnails={showThumbnails}
        onToggleThumbnails={() => setShowThumbnails((v) => !v)}
        onOpenShortcuts={() => setShortcutsOpen(true)}
        storageMode={store.storageMode}
        folderName={store.folderName}
        folderNeedsReconnect={store.folderNeedsReconnect}
        saveStatus={store.saveStatus}
        onReconnectFolder={() => void store.reconnectLocalFolder()}
      />

      <main
        ref={workspaceRef}
        className={`flex-1 min-h-0 flex ${isTopBottom ? 'flex-col' : 'flex-row'}`}
      >
        <div
          className="flex min-h-0 min-w-0 shrink-0"
          style={isTopBottom ? { height: primaryPct } : { width: primaryPct }}
        >
          {showThumbnails && store.pdfDoc && (
            <SheetThumbnailDrawer
              pdfDoc={store.pdfDoc}
              pageCount={store.pageCount}
              currentPage={store.currentPage}
              balloons={store.balloons}
              revisionClouds={store.revisionClouds}
              shopSampleCount={store.shopTemplate.sampleCount}
              onSelectPage={store.setCurrentPage}
              onClose={() => setShowThumbnails(false)}
            />
          )}
          <DrawingCanvas
            ref={canvasHandleRef}
            pdfDoc={store.pdfDoc}
            currentPage={store.currentPage}
            zoom={store.zoom}
            onChangeZoom={store.setZoom}
            tool={store.tool}
            ocrRotation={store.ocrRotation}
            tolerances={store.tolerances}
            balloons={store.balloons}
            revisionClouds={store.revisionClouds}
            balloonStyle={store.balloonStyle}
            zoneGrid={store.zoneGrid}
            selectedIds={store.selectedIds}
            selectedCloudId={store.selectedCloudId}
            isLoadingDoc={store.isLoadingDoc}
            isOcrRunning={store.isOcrRunning}
            previousPdfDoc={store.previousPdfDoc}
            previousFileName={store.previousFileName}
            diffOverlayEnabled={store.diffOverlayEnabled}
            onToggleDiffOverlay={() => store.setDiffOverlayEnabled((v) => !v)}
            diffOpacity={store.diffOpacity}
            onChangeDiffOpacity={store.setDiffOpacity}
            onClearDiffOverlay={store.clearDiffOverlay}
            autoCandidates={store.autoCandidates}
            isAutoDetecting={store.isAutoDetecting}
            autoDetectMode={store.autoDetectMode}
            onSetAutoDetecting={store.setIsAutoDetecting}
            onSetAutoCandidates={store.setAutoCandidates}
            onToggleAutoCandidate={store.toggleAutoCandidate}
            onCommitAutoCandidates={store.commitAutoCandidates}
            onDismissAutoCandidates={store.dismissAutoCandidates}
            recentSessions={store.recentSessions}
            resumeCandidate={store.resumeCandidate}
            onResumeSession={store.resumeSession}
            onDismissResume={store.dismissResumeCandidate}
            onRemoveRecentSession={store.removeRecentSession}
            onClearRecentSessions={store.clearRecentSessions}
            onSetOcrRunning={store.setIsOcrRunning}
            onSelectSingle={store.setSelectedId}
            onSelectCloud={store.setSelectedCloudId}
            onToggleSelect={store.toggleSelectId}
            onSetSelection={store.setSelectedIds}
            onAddManualBalloon={store.addManualBalloon}
            onAddCapturedBalloon={store.addCapturedBalloon}
            onMoveBalloonsByDelta={store.moveBalloonsByDelta}
            onAlignSelected={store.alignSelectedBalloons}
            onDistributeSelected={store.distributeSelectedBalloons}
            onGroupSelected={store.groupSelectedBalloons}
            onAddSubBalloon={store.addSubBalloon}
            onUpdateBalloonBox={store.updateBalloonBox}
            onSetBalloonLeaderTarget={store.setBalloonLeaderTarget}
            onAddRevisionCloud={store.addRevisionCloud}
            onUpdateRevisionCloud={store.updateRevisionCloud}
            onDeleteRevisionCloud={store.deleteRevisionCloud}
            onApplyReReadText={store.applyReReadText}
            onOpenFile={store.openDrawingFile}
            onLoadSample={store.loadSampleDrawing}
            onNotify={store.notify}
          />
        </div>

        <div
          role="separator"
          aria-orientation={isTopBottom ? 'horizontal' : 'vertical'}
          aria-label="Resize drawing and table split"
          onPointerDown={handleSplitterPointerDown}
          className={`shrink-0 bg-slate-200 dark:bg-slate-800 hover:bg-blue-500/70 dark:hover:bg-blue-500/70 transition-colors flex items-center justify-center ${
            isTopBottom ? 'h-1.5 cursor-row-resize' : 'w-1.5 cursor-col-resize'
          }`}
        >
          <div
            className={`rounded-full bg-slate-400/70 dark:bg-slate-600 ${
              isTopBottom ? 'w-10 h-0.5' : 'h-10 w-0.5'
            }`}
          />
        </div>

        <div className="flex-1 min-h-0 min-w-0 flex flex-col">
          <InspectionTable
            tableMode={store.tableMode}
            onChangeTableMode={store.setTableMode}
            fairHeader={store.fairHeader}
            onChangeFairHeader={store.setFairHeader}
            numbering={store.numbering}
            onChangeNumbering={store.setNumbering}
            balloons={store.balloons}
            selectedIds={store.selectedIds}
            activeUnits={store.tolerances.units}
            onSelectBalloon={(id, additive) => {
              store.selectBalloonAndFocusPage(id, additive);
              if (!additive) {
                canvasHandleRef.current?.focusBalloon(id);
              }
            }}
            onSetSelection={store.setSelectedIds}
            onBulkUpdate={store.bulkUpdateBalloons}
            onDeleteBalloons={store.deleteBalloons}
            onUpdateField={store.updateBalloonField}
            onUpdateMeasuredValue={store.updateBalloonMeasuredValue}
            onReparseRequirement={store.reparseBalloonRequirement}
            onImportCmmCsv={(file) => void store.importCmmCsvFile(file)}
            onDeleteBalloon={store.deleteBalloon}
            onRenumber={store.renumberBalloons}
            onAddSubBalloon={store.addSubBalloon}
            onInsertAfter={store.insertBalloonAfter}
            onReorderBalloon={store.reorderBalloon}
            onConvertRowUnits={store.convertBalloonUnitsById}
            onConvertAllUnits={store.convertAllBalloonsUnits}
            shopSampleCount={store.shopTemplate.sampleCount}
            onOpenFairForms={openFairForms}
            onOpenReadinessCheck={() => setReadinessOpen(true)}
          />
        </div>
      </main>

      <SettingsModal
        isOpen={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        tolerances={store.tolerances}
        onChangeTolerances={store.setTolerances}
        onSetUnitPreference={store.setUnitPreference}
        balloonStyle={store.balloonStyle}
        onChangeBalloonStyle={store.setBalloonStyle}
        stylePresets={store.stylePresets}
        onSaveStylePreset={store.saveCurrentStyleAsPreset}
        onDeleteStylePreset={store.deleteCustomStylePreset}
        onImportStylePresets={store.importCustomStylePresets}
        autoDetectMode={store.autoDetectMode}
        onChangeAutoDetectMode={store.setAutoDetectMode}
        zoneGrid={store.zoneGrid}
        onChangeZoneGrid={store.setZoneGrid}
        exportBranding={store.exportBranding}
        onChangeExportBranding={store.setExportBranding}
        storageMode={store.storageMode}
        folderName={store.folderName}
        folderNeedsReconnect={store.folderNeedsReconnect}
        directoryPickerSupported={store.directoryPickerSupported}
        storageEstimate={store.storageEstimate}
        currentProjectBytes={store.currentProjectBytes}
        persistenceStatus={store.persistenceStatus}
        onChooseLocalFolder={() => void store.chooseLocalFolder()}
        onSwitchToBrowserCache={() => void store.switchToBrowserCache()}
        onReconnectFolder={() => void store.reconnectLocalFolder()}
        onReloadFromFolder={() => void store.reloadFromLocalFolder()}
        onRequestPersistentStorage={() => void store.requestPersistentStorage()}
        onClearBrowserCache={() => void store.clearRecentSessions()}
        onNotify={store.notify}
      />

      <FairFormsModal
        isOpen={fairModalOpen}
        initialTab={fairModalTab}
        onClose={() => setFairModalOpen(false)}
        fairHeader={store.fairHeader}
        onChangeFairHeader={store.patchFairHeader}
        fairForm1={store.fairForm1}
        onChangeFairForm1={store.setFairForm1}
        fairForm2={store.fairForm2}
        onChangeFairForm2={store.setFairForm2}
        shopTemplate={store.shopTemplate}
        onChangeShopTemplate={store.setShopTemplate}
        canExtractTitleBlock={Boolean(store.pdfDoc)}
        onExtractTitleBlock={() => void store.extractTitleBlockFromCurrentPdf(true)}
        onExportFullFair={handleExportAs9102}
        onExportShopSheet={handleExportShopSheet}
        onNotify={store.notify}
      />

      <FairReadinessModal
        isOpen={readinessOpen}
        onClose={() => setReadinessOpen(false)}
        fairHeader={store.fairHeader}
        fairForm1={store.fairForm1}
        fairForm2={store.fairForm2}
        balloons={store.balloons}
        shopSampleCount={store.shopTemplate.sampleCount}
        numbering={store.numbering}
        onJumpToBalloon={(id) => {
          store.selectBalloonAndFocusPage(id, false);
          canvasHandleRef.current?.focusBalloon(id);
        }}
        onOpenFairForms={(tab) => openFairForms(tab)}
        onExportAs9102={handleExportAs9102}
        onExportPdfReport={handleExportPdfReport}
        onExportFullPackageZip={handleExportFullPackageZip}
      />

      <ShortcutsModal isOpen={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />

      <StorageSetupModal
        isOpen={store.needsStorageSetup}
        directoryPickerSupported={store.directoryPickerSupported}
        onChooseBrowserCache={store.completeStorageSetupWithBrowser}
        onChooseLocalFolder={() => void store.completeStorageSetupWithFolder()}
      />

      {store.pendingProjectImport && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="import-project-mode-title"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) store.cancelProjectImport();
          }}
        >
          <div className="w-full max-w-md rounded-lg bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-700 shadow-2xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
              <h2
                id="import-project-mode-title"
                className="text-sm font-semibold text-slate-900 dark:text-slate-100"
              >
                Import Project Characteristics
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                {store.pendingProjectImport.sourceLabel} ({store.pendingProjectImport.project.balloons.length}{' '}
                characteristics)
              </p>
            </div>
            <div className="px-5 py-4 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              Your workspace currently has {store.balloons.length} characteristic(s). Would you like
              to merge the imported characteristics with your current work, or replace them?
            </div>
            <div className="flex flex-wrap items-center justify-end gap-2 px-5 py-3 bg-slate-50 dark:bg-[#0B0F17] border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={store.cancelProjectImport}
                className="h-8 px-3 text-xs font-medium rounded-md text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => store.confirmProjectImport('merge')}
                className="h-8 px-3 text-xs font-medium rounded-md text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800 hover:bg-blue-100 dark:hover:bg-blue-900/60 cursor-pointer"
              >
                Merge with Current
              </button>
              <button
                type="button"
                onClick={() => store.confirmProjectImport('replace')}
                className="h-8 px-3 text-xs font-medium rounded-md text-white bg-slate-900 dark:bg-blue-600 hover:bg-slate-800 dark:hover:bg-blue-500 cursor-pointer"
              >
                Replace Current
              </button>
            </div>
          </div>
        </div>
      )}

      <OfflineIndicator />

      {store.toast && (
        <div
          role="status"
          aria-live="polite"
          className={`fixed bottom-4 right-4 z-50 max-w-md px-3.5 py-2.5 rounded-md border text-xs font-medium shadow-lg transition-opacity ${
            store.toast.tone === 'error'
              ? 'bg-red-50 dark:bg-red-950 text-red-900 dark:text-red-100 border-red-200 dark:border-red-800'
              : store.toast.tone === 'warning'
                ? 'bg-amber-50 dark:bg-amber-950 text-amber-900 dark:text-amber-100 border-amber-200 dark:border-amber-800'
                : store.toast.tone === 'success'
                  ? 'bg-emerald-50 dark:bg-emerald-950 text-emerald-900 dark:text-emerald-100 border-emerald-200 dark:border-emerald-800'
                  : 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border-slate-200 dark:border-slate-700'
          }`}
        >
          {store.toast.message}
        </div>
      )}
    </div>
  );
}
