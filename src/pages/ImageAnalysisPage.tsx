import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Columns2,
  Maximize2,
  Play,
  Save,
  SplitSquareHorizontal,
  Upload,
} from 'lucide-react';
import { PageHeader } from '../components/PageHeader';
import {
  type OverlayLayerVisibility,
  ShelfAnnotationCanvas,
} from '../components/ShelfAnnotationCanvas';
import { ShelfComparisonSlider } from '../components/ShelfComparisonSlider';
import { useAppState } from '../context/AppStateContext';
import { SAMPLE_SHELF_PRESETS } from '../data/researchData';
import type {
  AnalysisRecord,
  BoundingBox,
  ModelArchitectureId,
  NmsMethod,
} from '../types/smartshelf';
import { analyzeImageInBrowserSimulator } from '../utils/clientVisionSimulator';
import { runNmsPipeline } from '../utils/nmsPostProcessor';
import { detectShelfRowsAndGaps } from '../utils/shelfGapDetector';

const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

export const ImageAnalysisPage: React.FC = () => {
  const { state, backendStatus, saveAnalysis, pushToast } = useAppState();

  const [selectedPresetId, setSelectedPresetId] = useState<string>(SAMPLE_SHELF_PRESETS[0].id);
  const [uploadedFile, setUploadedFile] = useState<{
    file: File;
    url: string;
    name: string;
    width: number;
    height: number;
  } | null>(null);

  const [modelId, setModelId] = useState<ModelArchitectureId>(state.settings.defaultModel);
  const [nmsMethod, setNmsMethod] = useState<NmsMethod>(state.settings.defaultNms);
  const [confThreshold, setConfThreshold] = useState<number>(state.settings.defaultConfidence);
  const [viewMode, setViewMode] = useState<'side-by-side' | 'split-slider' | 'annotated-only'>('side-by-side');
  const [running, setRunning] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const [visibility] = useState<OverlayLayerVisibility>({
    detectedProducts: true,
    lowConfidence: true,
    overlappingWarnings: true,
    emptyGaps: true,
    showLabels: true,
  });

  const activePreset =
    SAMPLE_SHELF_PRESETS.find((p) => p.id === selectedPresetId) ?? SAMPLE_SHELF_PRESETS[0];

  const [activeResult, setActiveResult] = useState<AnalysisRecord>(() => {
    const filtered = runNmsPipeline(
      activePreset.rawCandidates,
      state.settings.defaultNms,
      state.settings.defaultConfidence,
      state.settings.defaultIou
    );
    const { annotatedBoxes, shelfRows, gaps } = detectShelfRowsAndGaps(filtered, {
      imageWidth: activePreset.width,
      imageHeight: activePreset.height,
      minGapWidthRatio: state.settings.minGapWidthRatio,
    });
    return {
      id: `analysis-preview-${Date.now()}`,
      imageName: activePreset.imageName,
      imageUrl: activePreset.imageUrl,
      imageWidth: activePreset.width,
      imageHeight: activePreset.height,
      modelUsed: state.settings.defaultModel,
      nmsMethod: state.settings.defaultNms,
      confidenceThreshold: state.settings.defaultConfidence,
      iouThreshold: state.settings.defaultIou,
      processingTimeMs: 19.4,
      timestamp: new Date().toISOString(),
      detections: annotatedBoxes,
      shelfRows,
      gaps,
      sourceMode: 'demo',
      aisleTag: activePreset.aisleTag,
    };
  });

  const categoryBreakdown = useMemo(() => {
    const map = new Map<string, number>();
    for (const det of activeResult.detections) {
      map.set(det.category, (map.get(det.category) ?? 0) + 1);
    }
    return Array.from(map.entries())
      .map(([category, count]) => ({ category, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 6);
  }, [activeResult.detections]);

  const handleFileSelect = (file: File) => {
    setValidationError(null);
    if (!ALLOWED_TYPES.includes(file.type)) {
      setValidationError('Upload JPG, PNG, or WEBP image.');
      return;
    }
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      setUploadedFile({
        file,
        url,
        name: file.name,
        width: img.naturalWidth,
        height: img.naturalHeight,
      });
      pushToast('info', `Loaded ${file.name}. Click Run Detection.`);
    };
    img.onerror = () => setValidationError('Could not read uploaded image.');
    img.src = url;
  };

  const handleSelectPreset = (presetId: string) => {
    setUploadedFile(null);
    setValidationError(null);
    setSelectedPresetId(presetId);
    const preset = SAMPLE_SHELF_PRESETS.find((p) => p.id === presetId)!;
    const filtered = runNmsPipeline(preset.rawCandidates, nmsMethod, confThreshold, 0.45);
    const { annotatedBoxes, shelfRows, gaps } = detectShelfRowsAndGaps(filtered, {
      imageWidth: preset.width,
      imageHeight: preset.height,
      minGapWidthRatio: state.settings.minGapWidthRatio,
    });
    setActiveResult({
      id: `analysis-${Date.now()}`,
      imageName: preset.imageName,
      imageUrl: preset.imageUrl,
      imageWidth: preset.width,
      imageHeight: preset.height,
      modelUsed: modelId,
      nmsMethod,
      confidenceThreshold: confThreshold,
      iouThreshold: 0.45,
      processingTimeMs: 18.2,
      timestamp: new Date().toISOString(),
      detections: annotatedBoxes,
      shelfRows,
      gaps,
      sourceMode: 'demo',
      aisleTag: preset.aisleTag,
    });
  };

  const handleRunDetection = async () => {
    setRunning(true);
    setValidationError(null);
    try {
      if (backendStatus.backendConnected && backendStatus.modelLoaded && uploadedFile) {
        const form = new FormData();
        form.append('file', uploadedFile.file);
        form.append('model_id', modelId);
        form.append('nms_method', nmsMethod);
        form.append('conf', String(confThreshold));
        form.append('iou', '0.45');
        form.append('imgsz', String(state.settings.defaultResolution));

        const res = await fetch(`${state.settings.backendUrl.replace(/\/$/, '')}/api/detect`, {
          method: 'POST',
          body: form,
        });
        if (!res.ok) throw new Error(`FastAPI inference failed (${res.status}).`);
        const payload = await res.json();
        const { annotatedBoxes, shelfRows, gaps } = detectShelfRowsAndGaps(
          payload.detections as BoundingBox[],
          {
            imageWidth: payload.image_width,
            imageHeight: payload.image_height,
            minGapWidthRatio: state.settings.minGapWidthRatio,
          }
        );

        setActiveResult({
          id: `live-${Date.now()}`,
          imageName: payload.image_name,
          imageUrl: uploadedFile.url,
          imageWidth: payload.image_width,
          imageHeight: payload.image_height,
          modelUsed: modelId,
          nmsMethod,
          confidenceThreshold: confThreshold,
          iouThreshold: 0.45,
          processingTimeMs: payload.processing_time_ms,
          timestamp: new Date().toISOString(),
          detections: annotatedBoxes,
          shelfRows,
          gaps,
          sourceMode: 'live-backend',
        });
        pushToast('success', `Detected ${annotatedBoxes.length} products and ${gaps.length} gaps.`);
        return;
      }

      if (uploadedFile) {
        const sim = await analyzeImageInBrowserSimulator(uploadedFile.url, {
          modelId,
          nmsMethod,
          confThreshold,
          iouThreshold: 0.45,
        });
        const { annotatedBoxes, shelfRows, gaps } = detectShelfRowsAndGaps(sim.detections, {
          imageWidth: sim.width,
          imageHeight: sim.height,
          minGapWidthRatio: state.settings.minGapWidthRatio,
        });
        setActiveResult({
          id: `sim-${Date.now()}`,
          imageName: uploadedFile.name,
          imageUrl: uploadedFile.url,
          imageWidth: sim.width,
          imageHeight: sim.height,
          modelUsed: modelId,
          nmsMethod,
          confidenceThreshold: confThreshold,
          iouThreshold: 0.45,
          processingTimeMs: sim.processingTimeMs,
          timestamp: new Date().toISOString(),
          detections: annotatedBoxes,
          shelfRows,
          gaps,
          sourceMode: 'simulated-client',
        });
        pushToast('success', `Detected ${annotatedBoxes.length} products and ${gaps.length} gaps.`);
        return;
      }

      const modelFactor =
        modelId === 'smartshelf-integrated'
          ? 1.03
          : modelId === 'yolov8-p2' || modelId === 'yolov8-cbam'
            ? 1.02
            : modelId === 'yolov8-se'
              ? 1.01
              : 0.96;

      const adjustedCandidates = activePreset.rawCandidates.map((b) => ({
        ...b,
        confidence: Number(Math.min(0.99, b.confidence * modelFactor).toFixed(3)),
      }));

      const postNms = runNmsPipeline(adjustedCandidates, nmsMethod, confThreshold, 0.45);
      const { annotatedBoxes, shelfRows, gaps } = detectShelfRowsAndGaps(postNms, {
        imageWidth: activePreset.width,
        imageHeight: activePreset.height,
        minGapWidthRatio: state.settings.minGapWidthRatio,
      });

      setActiveResult({
        id: `demo-${Date.now()}`,
        imageName: activePreset.imageName,
        imageUrl: activePreset.imageUrl,
        imageWidth: activePreset.width,
        imageHeight: activePreset.height,
        modelUsed: modelId,
        nmsMethod,
        confidenceThreshold: confThreshold,
        iouThreshold: 0.45,
        processingTimeMs: modelId === 'yolov8-baseline' ? 14.2 : 19.4,
        timestamp: new Date().toISOString(),
        detections: annotatedBoxes,
        shelfRows,
        gaps,
        sourceMode: 'demo',
        aisleTag: activePreset.aisleTag,
      });
      pushToast('success', `Detected ${annotatedBoxes.length} products and ${gaps.length} gaps.`);
    } catch (err) {
      setValidationError(err instanceof Error ? err.message : 'Detection failed.');
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Shelf Product & Gap Detection"
        actions={
          <>
            <button
              type="button"
              onClick={() => void saveAnalysis(activeResult)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-700 bg-slate-900 hover:bg-slate-800 text-slate-200 text-xs font-medium whitespace-nowrap transition-colors"
            >
              <Save className="w-3.5 h-3.5" />
              <span>Save to Overview</span>
            </button>
            <button
              type="button"
              disabled={running}
              onClick={() => void handleRunDetection()}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-60 text-white text-xs font-medium whitespace-nowrap transition-colors"
            >
              <Play className="w-3.5 h-3.5" />
              <span>{running ? 'Running...' : 'Run Detection'}</span>
            </button>
          </>
        }
      />

      {/* Simple Controls Row */}
      <section className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setIsDragging(false);
            const file = e.dataTransfer.files?.[0];
            if (file) handleFileSelect(file);
          }}
          className={`xl:col-span-4 bg-slate-900 border rounded-xl p-4 flex flex-col justify-center gap-2 transition-colors ${
            isDragging ? 'border-sky-500 bg-sky-950/30' : 'border-slate-800'
          }`}
        >
          <label className="flex items-center justify-center gap-3 border border-dashed border-slate-700 bg-slate-950/60 rounded-lg py-4 px-4 cursor-pointer hover:border-sky-500 transition-colors">
            <Upload className="w-4 h-4 text-sky-400 shrink-0" />
            <span className="text-xs font-medium text-slate-200 truncate">
              {uploadedFile ? uploadedFile.name : 'Upload Shelf Photo (.jpg, .png)'}
            </span>
            <input
              type="file"
              accept=".jpg,.jpeg,.png,.webp"
              className="sr-only"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) handleFileSelect(file);
              }}
            />
          </label>
          {validationError && (
            <div role="alert" className="flex items-center gap-2 text-xs text-rose-300 bg-rose-950/50 border border-rose-500/30 rounded-lg px-3 py-1.5">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{validationError}</span>
            </div>
          )}
        </div>

        <div className="xl:col-span-8 bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {SAMPLE_SHELF_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => handleSelectPreset(preset.id)}
                className={`px-2.5 py-1 rounded-md text-xs font-medium border transition-colors ${
                  !uploadedFile && selectedPresetId === preset.id
                    ? 'bg-sky-600 text-white border-sky-500'
                    : 'bg-slate-950 text-slate-300 border-slate-700 hover:bg-slate-800'
                }`}
              >
                {preset.title.split('(')[0].trim()}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2 border-t border-slate-800">
            <label className="block space-y-1">
              <span className="text-xs font-medium text-slate-400">Model</span>
              <select
                value={modelId}
                onChange={(e) => setModelId(e.target.value as ModelArchitectureId)}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-100"
              >
                <option value="smartshelf-integrated">Integrated DL (P2 + CBAM + CoordAtt)</option>
                <option value="yolov8-p2">YOLOv8-P2 (Small Objects)</option>
                <option value="yolov8-cbam">YOLOv8 + CBAM</option>
                <option value="yolov8-baseline">Standard YOLOv8</option>
              </select>
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-medium text-slate-400">Overlap Method</span>
              <select
                value={nmsMethod}
                onChange={(e) => setNmsMethod(e.target.value as NmsMethod)}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-100"
              >
                <option value="soft-nms">Soft-NMS</option>
                <option value="wbf">Weighted Boxes Fusion</option>
                <option value="standard">Standard NMS</option>
              </select>
            </label>

            <label className="block space-y-1">
              <span className="flex justify-between text-xs font-medium text-slate-400">
                <span>Confidence</span>
                <span className="font-mono tabular-nums text-sky-400">{confThreshold.toFixed(2)}</span>
              </span>
              <input
                type="range"
                min={0.25}
                max={0.9}
                step={0.05}
                value={confThreshold}
                onChange={(e) => setConfThreshold(Number(e.target.value))}
                className="w-full accent-sky-500"
              />
            </label>
          </div>
        </div>
      </section>

      {/* Clean Telemetry + View Mode */}
      <section className="bg-slate-900 border border-slate-800 rounded-xl px-5 py-3 flex flex-wrap items-center justify-between gap-4 text-xs">
        <div className="flex flex-wrap items-center gap-5">
          <div>
            <span className="text-slate-400">Products: </span>
            <span className="font-mono tabular-nums font-semibold text-emerald-400">
              {activeResult.detections.length}
            </span>
          </div>
          <div>
            <span className="text-slate-400">Shelf Rows: </span>
            <span className="font-mono tabular-nums font-semibold text-slate-100">
              {activeResult.shelfRows.length}
            </span>
          </div>
          <div>
            <span className="text-slate-400">Empty Gaps: </span>
            <span className="font-mono tabular-nums font-semibold text-rose-400">
              {activeResult.gaps.length}
            </span>
          </div>
          <div>
            <span className="text-slate-400">Speed: </span>
            <span className="font-mono tabular-nums font-semibold text-sky-400">
              {activeResult.processingTimeMs} ms
            </span>
          </div>
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-950 border border-slate-800 rounded-lg">
          <button
            type="button"
            onClick={() => setViewMode('side-by-side')}
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
              viewMode === 'side-by-side' ? 'bg-slate-800 text-slate-100' : 'text-slate-400'
            }`}
          >
            <Columns2 className="w-3.5 h-3.5" />
            <span>Side-by-Side</span>
          </button>
          <button
            type="button"
            onClick={() => setViewMode('split-slider')}
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
              viewMode === 'split-slider' ? 'bg-slate-800 text-slate-100' : 'text-slate-400'
            }`}
          >
            <SplitSquareHorizontal className="w-3.5 h-3.5" />
            <span>Compare</span>
          </button>
          <button
            type="button"
            onClick={() => setViewMode('annotated-only')}
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
              viewMode === 'annotated-only' ? 'bg-slate-800 text-slate-100' : 'text-slate-400'
            }`}
          >
            <Maximize2 className="w-3.5 h-3.5" />
            <span>Zoom View</span>
          </button>
        </div>
      </section>

      {/* Main Visual Canvas */}
      {viewMode === 'side-by-side' && (
        <section className="grid grid-cols-1 xl:grid-cols-2 gap-5">
          <div className="space-y-1.5">
            <div className="text-xs font-medium text-slate-300">Original Image</div>
            <ShelfAnnotationCanvas
              imageUrl={activeResult.imageUrl}
              imageName={activeResult.imageName}
              detections={activeResult.detections}
              gaps={activeResult.gaps}
              mode="original"
              heightClass="h-[390px]"
              testId="original-shelf-canvas"
            />
          </div>
          <div className="space-y-1.5">
            <div className="text-xs font-medium text-slate-300">
              AI Prediction (Green = Product · Red = Empty Space)
            </div>
            <ShelfAnnotationCanvas
              imageUrl={activeResult.imageUrl}
              imageName={activeResult.imageName}
              detections={activeResult.detections}
              gaps={activeResult.gaps}
              mode="annotated"
              visibility={visibility}
              heightClass="h-[390px]"
              testId="annotated-shelf-canvas"
            />
          </div>
        </section>
      )}

      {viewMode === 'split-slider' && (
        <ShelfComparisonSlider
          imageUrl={activeResult.imageUrl}
          imageName={activeResult.imageName}
          detections={activeResult.detections}
          gaps={activeResult.gaps}
          visibility={visibility}
        />
      )}

      {viewMode === 'annotated-only' && (
        <ShelfAnnotationCanvas
          imageUrl={activeResult.imageUrl}
          imageName={activeResult.imageName}
          detections={activeResult.detections}
          gaps={activeResult.gaps}
          mode="annotated"
          visibility={visibility}
          heightClass="h-[520px]"
          testId="annotated-focus-canvas"
        />
      )}

      {/* Simple Bottom Summary Cards (No Dense Text Tables) */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-3">
          <h3 className="font-display font-semibold text-sm text-slate-100">
            Out-of-Stock Gap Summary ({activeResult.gaps.length})
          </h3>
          {activeResult.gaps.length === 0 ? (
            <div className="p-4 border border-slate-800 rounded-lg bg-slate-950/60 text-xs text-emerald-300 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>Shelf is fully stocked — no empty gaps detected.</span>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {activeResult.gaps.map((gap) => (
                <div
                  key={gap.id}
                  className="border border-slate-800 bg-slate-950/60 rounded-lg p-3.5 space-y-1 text-xs"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-rose-400">Row {gap.rowIndex} Gap</span>
                    <span className="font-mono tabular-nums text-slate-400">
                      {Math.round(gap.confidence * 100)}% conf
                    </span>
                  </div>
                  <div className="text-slate-200 font-medium">
                    ~{gap.estimatedMissingUnits} missing item(s)
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-3">
          <h3 className="font-display font-semibold text-sm text-slate-100">
            Detected Product Groups
          </h3>
          <div className="space-y-2.5">
            {categoryBreakdown.map((item) => {
              const pct = Math.round(
                (item.count / Math.max(1, activeResult.detections.length)) * 100
              );
              return (
                <div key={item.category} className="space-y-1 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="text-slate-200 font-medium">{item.category}</span>
                    <span className="font-mono tabular-nums text-sky-400">{item.count} items</span>
                  </div>
                  <div className="h-2 rounded-full bg-slate-950 overflow-hidden">
                    <div
                      className="h-full bg-sky-500 rounded-full"
                      style={{ width: `${Math.max(8, pct)}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </section>
    </div>
  );
};
