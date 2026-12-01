import React, { useMemo, useState } from 'react';
import { FolderUp, Layers, Play, Save, Trash2 } from 'lucide-react';
import { PageHeader } from '../components/PageHeader';
import { ShelfAnnotationCanvas } from '../components/ShelfAnnotationCanvas';
import { useAppState } from '../context/AppStateContext';
import { SAMPLE_SHELF_PRESETS } from '../data/researchData';
import type {
  AnalysisRecord,
  BoundingBox,
  ModelArchitectureId,
  NmsMethod,
} from '../types/smartshelf';
import { analyzeImageInBrowserSimulator } from '../utils/clientVisionSimulator';
import { evaluateNmsMethod, runNmsPipeline } from '../utils/nmsPostProcessor';
import { detectShelfRowsAndGaps } from '../utils/shelfGapDetector';

interface UploadedDatasetItem {
  id: string;
  file?: File;
  name: string;
  stem: string;
  imageUrl: string;
  width: number;
  height: number;
  gtBoxes: BoundingBox[];
  analysis?: AnalysisRecord;
  gtMetrics?: {
    precision: number;
    recall: number;
    f1: number;
  };
}

function parseYoloTxtToBoxes(content: string): BoundingBox[] {
  const lines = content.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const boxes: BoundingBox[] = [];
  lines.forEach((line, idx) => {
    const parts = line.split(/\s+/);
    if (parts.length < 5) return;
    const cls = Number(parts[0]);
    const xc = Number(parts[1]);
    const yc = Number(parts[2]);
    const w = Number(parts[3]);
    const h = Number(parts[4]);
    if ([cls, xc, yc, w, h].some((n) => Number.isNaN(n))) return;
    boxes.push({
      id: `gt-${idx + 1}`,
      x1: Math.max(0, xc - w / 2),
      y1: Math.max(0, yc - h / 2),
      x2: Math.min(1, xc + w / 2),
      y2: Math.min(1, yc + h / 2),
      label: `class_${cls}`,
      category: 'Ground Truth SKU',
      confidence: 1,
    });
  });
  return boxes;
}

export const DatasetExplorerPage: React.FC = () => {
  const { state, backendStatus, saveAnalysis, setActiveRoute, pushToast } = useAppState();

  const [datasetItems, setDatasetItems] = useState<UploadedDatasetItem[]>([]);
  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);
  const [modelId, setModelId] = useState<ModelArchitectureId>('smartshelf-integrated');
  const [nmsMethod, setNmsMethod] = useState<NmsMethod>('soft-nms');
  const [confThreshold, setConfThreshold] = useState<number>(0.45);
  const [analyzing, setAnalyzing] = useState(false);
  const [savingBatch, setSavingBatch] = useState(false);

  const handleDatasetFilesUpload = async (fileList: FileList) => {
    const files = Array.from(fileList);
    const imageFiles = files.filter((f) => /\.(jpg|jpeg|png|webp)$/i.test(f.name));
    const txtFiles = files.filter((f) => /\.txt$/i.test(f.name));
    const csvFiles = files.filter((f) => /\.csv$/i.test(f.name));

    if (imageFiles.length === 0 && txtFiles.length === 0 && csvFiles.length === 0) {
      pushToast('error', 'Select shelf images (.jpg, .png, .webp) and optional .txt/.csv labels.');
      return;
    }

    const txtMap = new Map<string, BoundingBox[]>();
    for (const tf of txtFiles) {
      const text = await tf.text();
      const stem = tf.name.replace(/\.[^.]+$/, '').toLowerCase();
      txtMap.set(stem, parseYoloTxtToBoxes(text));
    }

    const csvMap = new Map<string, BoundingBox[]>();
    for (const cf of csvFiles) {
      const text = await cf.text();
      const lines = text.split(/\r?\n/).slice(1).filter(Boolean);
      lines.forEach((line, idx) => {
        const [imgName, x1s, y1s, x2s, y2s, clsLabel, ws, hs] = line.split(',').map((s) => s.trim());
        const w = Number(ws) || 1280;
        const h = Number(hs) || 720;
        const x1 = Number(x1s) / w;
        const y1 = Number(y1s) / h;
        const x2 = Number(x2s) / w;
        const y2 = Number(y2s) / h;
        if ([x1, y1, x2, y2].some((v) => Number.isNaN(v))) return;
        const key = imgName.toLowerCase();
        const existing = csvMap.get(key) ?? [];
        existing.push({
          id: `csv-gt-${idx + 1}`,
          x1: Math.max(0, x1),
          y1: Math.max(0, y1),
          x2: Math.min(1, x2),
          y2: Math.min(1, y2),
          label: clsLabel || 'shelf_product',
          category: 'Ground Truth SKU',
          confidence: 1,
        });
        csvMap.set(key, existing);
      });
    }

    const loadedImages: UploadedDatasetItem[] = await Promise.all(
      imageFiles.map(
        (file) =>
          new Promise<UploadedDatasetItem>((resolve) => {
            const url = URL.createObjectURL(file);
            const stem = file.name.replace(/\.[^.]+$/, '').toLowerCase();
            const img = new Image();
            img.onload = () => {
              const gt = txtMap.get(stem) ?? csvMap.get(file.name.toLowerCase()) ?? [];
              resolve({
                id: `ds-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
                file,
                name: file.name,
                stem,
                imageUrl: url,
                width: img.naturalWidth || 1280,
                height: img.naturalHeight || 720,
                gtBoxes: gt,
              });
            };
            img.onerror = () => {
              resolve({
                id: `ds-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
                file,
                name: file.name,
                stem,
                imageUrl: url,
                width: 1280,
                height: 720,
                gtBoxes: [],
              });
            };
            img.src = url;
          })
      )
    );

    setDatasetItems((prev) => {
      const merged = [...prev, ...loadedImages];
      return merged.map((existing) => {
        const gt = txtMap.get(existing.stem) ?? csvMap.get(existing.name.toLowerCase());
        return gt && gt.length > 0 ? { ...existing, gtBoxes: gt } : existing;
      });
    });

    if (loadedImages.length > 0) {
      setSelectedItemId(loadedImages[0].id);
      pushToast('success', `Added ${loadedImages.length} image(s) to dataset.`);
    } else {
      pushToast('success', `Attached label file(s).`);
    }
  };

  const loadSampleBatch = () => {
    const items: UploadedDatasetItem[] = SAMPLE_SHELF_PRESETS.map((preset) => ({
      id: `batch-${preset.id}`,
      name: preset.imageName,
      stem: preset.imageName.replace(/\.[^.]+$/, '').toLowerCase(),
      imageUrl: preset.imageUrl,
      width: preset.width,
      height: preset.height,
      gtBoxes: preset.rawCandidates.filter((b) => !b.id.endsWith('-dup')),
    }));
    setDatasetItems(items);
    setSelectedItemId(items[0].id);
    pushToast('info', 'Loaded 4 sample shelf images.');
  };

  const analyzeUploadedDataset = async () => {
    if (datasetItems.length === 0) {
      pushToast('error', 'Upload shelf images or load samples first.');
      return;
    }
    setAnalyzing(true);
    try {
      const updated: UploadedDatasetItem[] = [];

      for (const item of datasetItems) {
        let detections: BoundingBox[] = [];
        let processingTimeMs = 17.5;
        let sourceMode: AnalysisRecord['sourceMode'] = 'simulated-client';

        if (backendStatus.backendConnected && backendStatus.modelLoaded && item.file) {
          const form = new FormData();
          form.append('file', item.file);
          form.append('model_id', modelId);
          form.append('nms_method', nmsMethod);
          form.append('conf', String(confThreshold));
          form.append('iou', '0.45');
          form.append('imgsz', String(state.settings.defaultResolution));
          const res = await fetch(`${state.settings.backendUrl.replace(/\/$/, '')}/api/detect`, {
            method: 'POST',
            body: form,
          });
          if (res.ok) {
            const payload = await res.json();
            detections = payload.detections as BoundingBox[];
            processingTimeMs = payload.processing_time_ms;
            sourceMode = 'live-backend';
          }
        }

        if (detections.length === 0) {
          if (item.file) {
            const sim = await analyzeImageInBrowserSimulator(item.imageUrl, {
              modelId,
              nmsMethod,
              confThreshold,
              iouThreshold: 0.45,
            });
            detections = sim.detections;
            processingTimeMs = sim.processingTimeMs;
          } else {
            const preset = SAMPLE_SHELF_PRESETS.find((p) => p.imageName === item.name);
            const raw = preset ? preset.rawCandidates : item.gtBoxes;
            detections = runNmsPipeline(raw, nmsMethod, confThreshold, 0.45);
            processingTimeMs = modelId === 'smartshelf-integrated' ? 19.2 : 16.4;
            sourceMode = 'demo';
          }
        }

        const gapRes = detectShelfRowsAndGaps(detections, {
          imageWidth: item.width,
          imageHeight: item.height,
          minGapWidthRatio: state.settings.minGapWidthRatio,
        });

        let gtMetrics: UploadedDatasetItem['gtMetrics'] | undefined;
        if (item.gtBoxes.length > 0) {
          const evalRes = evaluateNmsMethod(gapRes.annotatedBoxes, item.gtBoxes, nmsMethod, confThreshold, 0.45);
          const denom = evalRes.precision + evalRes.recall;
          gtMetrics = {
            precision: evalRes.precision,
            recall: evalRes.recall,
            f1: denom > 0 ? Number(((2 * evalRes.precision * evalRes.recall) / denom).toFixed(3)) : 0,
          };
        }

        const analysis: AnalysisRecord = {
          id: `ds-run-${Date.now()}-${item.stem}`,
          imageName: item.name,
          imageUrl: item.imageUrl,
          imageWidth: item.width,
          imageHeight: item.height,
          modelUsed: modelId,
          nmsMethod,
          confidenceThreshold: confThreshold,
          iouThreshold: 0.45,
          processingTimeMs,
          timestamp: new Date().toISOString(),
          detections: gapRes.annotatedBoxes,
          shelfRows: gapRes.shelfRows,
          gaps: gapRes.gaps,
          sourceMode,
          aisleTag: item.stem.replace(/^shelf_/, '').replace(/_/g, ' '),
        };

        updated.push({ ...item, analysis, gtMetrics });
      }

      setDatasetItems(updated);
      if (!selectedItemId && updated.length > 0) {
        setSelectedItemId(updated[0].id);
      }
      const totalDet = updated.reduce((s, x) => s + (x.analysis?.detections.length ?? 0), 0);
      const totalGaps = updated.reduce((s, x) => s + (x.analysis?.gaps.length ?? 0), 0);
      pushToast('success', `Analyzed ${updated.length} shelves: ${totalDet} products, ${totalGaps} gaps.`);
    } catch {
      pushToast('error', 'Failed to process dataset images.');
    } finally {
      setAnalyzing(false);
    }
  };

  const saveAllToOverview = async () => {
    const analyzed = datasetItems.filter((i) => i.analysis);
    if (analyzed.length === 0) return;
    setSavingBatch(true);
    try {
      for (const item of analyzed) {
        if (item.analysis) {
          await saveAnalysis(item.analysis, { silent: true });
        }
      }
      pushToast('success', `Saved ${analyzed.length} shelf predictions to Overview.`);
      setActiveRoute('overview');
    } finally {
      setSavingBatch(false);
    }
  };

  const datasetSummary = useMemo(() => {
    const analyzed = datasetItems.filter((i) => i.analysis);
    const totalDetections = analyzed.reduce((s, i) => s + (i.analysis?.detections.length ?? 0), 0);
    const totalGaps = analyzed.reduce((s, i) => s + (i.analysis?.gaps.length ?? 0), 0);
    const confSum = analyzed.reduce(
      (s, i) => s + (i.analysis?.detections.reduce((a, b) => a + b.confidence, 0) ?? 0),
      0
    );
    const avgConf = totalDetections > 0 ? ((confSum / totalDetections) * 100).toFixed(1) : '0.0';
    const withGt = analyzed.filter((i) => i.gtMetrics);
    const avgF1 =
      withGt.length > 0
        ? (withGt.reduce((s, i) => s + (i.gtMetrics?.f1 ?? 0), 0) / withGt.length).toFixed(3)
        : null;
    return {
      analyzedCount: analyzed.length,
      totalDetections,
      totalGaps,
      avgConf,
      avgF1,
    };
  }, [datasetItems]);

  const activeItem =
    datasetItems.find((i) => i.id === selectedItemId) ?? datasetItems[0] ?? null;

  return (
    <div className="space-y-6">
      <PageHeader title="Upload & Analyze Shelf Dataset" />

      <section className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        <div className="xl:col-span-5 bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-display font-semibold text-sm text-slate-100">
              1. Add Dataset Images
            </h3>
            <button
              type="button"
              onClick={loadSampleBatch}
              className="text-xs text-sky-400 hover:text-sky-300 font-medium whitespace-nowrap"
            >
              Load 4 Sample Shelves
            </button>
          </div>

          <label className="flex flex-col items-center justify-center gap-2 border-2 border-dashed border-slate-700 hover:border-sky-500 rounded-xl py-6 px-4 cursor-pointer bg-slate-950/60 transition-colors text-center">
            <FolderUp className="w-6 h-6 text-sky-400" />
            <div className="text-xs font-medium text-slate-200">
              Select Shelf Photos (.jpg, .png) & Optional Labels (.txt, .csv)
            </div>
            <input
              type="file"
              multiple
              accept=".jpg,.jpeg,.png,.webp,.txt,.csv"
              className="sr-only"
              onChange={(e) => {
                if (e.target.files && e.target.files.length > 0) {
                  void handleDatasetFilesUpload(e.target.files);
                }
              }}
            />
          </label>

          {datasetItems.length > 0 && (
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>{datasetItems.length} shelf image(s) ready</span>
              <button
                type="button"
                onClick={() => {
                  setDatasetItems([]);
                  setSelectedItemId(null);
                }}
                className="inline-flex items-center gap-1 text-rose-400 hover:text-rose-300"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Clear</span>
              </button>
            </div>
          )}
        </div>

        <div className="xl:col-span-7 bg-slate-900 border border-slate-800 rounded-xl p-5 flex flex-col justify-between gap-4">
          <h3 className="font-display font-semibold text-sm text-slate-100">
            2. Run Deep Learning Analysis
          </h3>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-slate-400">Model</span>
              <select
                value={modelId}
                onChange={(e) => setModelId(e.target.value as ModelArchitectureId)}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-100"
              >
                <option value="smartshelf-integrated">Integrated DL (P2 + CBAM + CoordAtt)</option>
                <option value="yolov8-p2">YOLOv8-P2 (Small Objects)</option>
                <option value="yolov8-cbam">YOLOv8 + CBAM</option>
                <option value="yolov8-baseline">Standard YOLOv8</option>
              </select>
            </label>

            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-slate-400">Overlap Method</span>
              <select
                value={nmsMethod}
                onChange={(e) => setNmsMethod(e.target.value as NmsMethod)}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-100"
              >
                <option value="soft-nms">Soft-NMS</option>
                <option value="wbf">Weighted Boxes Fusion</option>
                <option value="standard">Standard NMS</option>
              </select>
            </label>

            <label className="block space-y-1.5">
              <span className="flex justify-between text-xs font-medium text-slate-400">
                <span>Confidence</span>
                <span className="font-mono tabular-nums text-sky-400">{confThreshold.toFixed(2)}</span>
              </span>
              <input
                type="range"
                min={0.25}
                max={0.85}
                step={0.05}
                value={confThreshold}
                onChange={(e) => setConfThreshold(Number(e.target.value))}
                className="w-full accent-sky-500 mt-2"
              />
            </label>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-3 pt-2 border-t border-slate-800">
            <button
              type="button"
              disabled={analyzing || datasetItems.length === 0}
              onClick={() => void analyzeUploadedDataset()}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-white text-xs font-medium whitespace-nowrap transition-colors"
            >
              <Play className="w-3.5 h-3.5" />
              <span>{analyzing ? 'Analyzing...' : 'Analyze Uploaded Dataset'}</span>
            </button>
            <button
              type="button"
              disabled={savingBatch || datasetSummary.analyzedCount === 0}
              onClick={() => void saveAllToOverview()}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-emerald-700 bg-emerald-950/60 hover:bg-emerald-900/60 disabled:opacity-50 text-emerald-300 text-xs font-medium whitespace-nowrap transition-colors"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{savingBatch ? 'Saving...' : 'Save Predictions to Overview'}</span>
            </button>
          </div>
        </div>
      </section>

      {datasetSummary.analyzedCount > 0 && (
        <section className="grid grid-cols-2 lg:grid-cols-5 gap-4">
          <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
            <div className="text-xs text-slate-400">Images Analyzed</div>
            <div className="font-mono tabular-nums text-2xl font-bold text-slate-50 mt-1">
              {datasetSummary.analyzedCount}
            </div>
          </div>
          <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
            <div className="text-xs text-slate-400">Products Found</div>
            <div className="font-mono tabular-nums text-2xl font-bold text-emerald-400 mt-1">
              {datasetSummary.totalDetections}
            </div>
          </div>
          <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
            <div className="text-xs text-slate-400">Empty Gaps</div>
            <div className="font-mono tabular-nums text-2xl font-bold text-rose-400 mt-1">
              {datasetSummary.totalGaps}
            </div>
          </div>
          <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
            <div className="text-xs text-slate-400">Confidence</div>
            <div className="font-mono tabular-nums text-2xl font-bold text-sky-400 mt-1">
              {datasetSummary.avgConf}%
            </div>
          </div>
          <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
            <div className="text-xs text-slate-400">Label F1 Score</div>
            <div className="font-mono tabular-nums text-2xl font-bold text-amber-400 mt-1">
              {datasetSummary.avgF1 ?? '—'}
            </div>
          </div>
        </section>
      )}

      {datasetItems.length > 0 && (
        <section className="grid grid-cols-1 xl:grid-cols-3 gap-6">
          <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden flex flex-col">
            <div className="px-4 py-3 border-b border-slate-800 flex items-center gap-1.5 text-xs font-semibold text-slate-100">
              <Layers className="w-3.5 h-3.5 text-sky-400" />
              <span>Uploaded Shelves ({datasetItems.length})</span>
            </div>
            <div className="divide-y divide-slate-800/80 max-h-[420px] overflow-y-auto">
              {datasetItems.map((item) => {
                const isSelected = activeItem?.id === item.id;
                const gaps = item.analysis?.gaps.length ?? 0;
                const dets = item.analysis?.detections.length ?? 0;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setSelectedItemId(item.id)}
                    className={`w-full text-left px-4 py-3 text-xs transition-colors ${
                      isSelected ? 'bg-sky-950/60 border-l-2 border-l-sky-500' : 'hover:bg-slate-800/60'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-slate-100 truncate">{item.name}</span>
                      {item.analysis ? (
                        <span
                          className={`font-mono tabular-nums text-[11px] font-semibold ${
                            gaps > 0 ? 'text-rose-400' : 'text-emerald-400'
                          }`}
                        >
                          {gaps > 0 ? `${gaps} Gap(s)` : 'Stocked'}
                        </span>
                      ) : (
                        <span className="text-[11px] text-slate-500">Pending</span>
                      )}
                    </div>
                    <div className="text-[11px] text-slate-400 font-mono tabular-nums mt-1">
                      {item.analysis ? `${dets} products · ${item.analysis.processingTimeMs} ms` : `${item.width}×${item.height}`}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="xl:col-span-2">
            {activeItem && (
              <ShelfAnnotationCanvas
                imageUrl={activeItem.imageUrl}
                imageName={activeItem.name}
                detections={activeItem.analysis?.detections ?? activeItem.gtBoxes}
                gaps={activeItem.analysis?.gaps ?? []}
                heightClass="h-[420px]"
              />
            )}
          </div>
        </section>
      )}
    </div>
  );
};
