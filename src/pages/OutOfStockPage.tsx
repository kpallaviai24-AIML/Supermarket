import React, { useMemo, useState } from 'react';
import { CheckCircle2, Play, RotateCcw } from 'lucide-react';
import { PageHeader } from '../components/PageHeader';
import { ShelfAnnotationCanvas } from '../components/ShelfAnnotationCanvas';
import { useAppState } from '../context/AppStateContext';
import { SAMPLE_SHELF_PRESETS } from '../data/researchData';
import type { SyntheticTestRecord } from '../types/smartshelf';
import { runNmsPipeline } from '../utils/nmsPostProcessor';
import { detectShelfRowsAndGaps } from '../utils/shelfGapDetector';
import { evaluateSyntheticGaps } from '../utils/syntheticEvaluator';

export const OutOfStockPage: React.FC = () => {
  const { state, pushToast } = useAppState();
  const [activeTab, setActiveTab] = useState<'gap-inspector' | 'synthetic-testing'>('gap-inspector');
  const [presetId, setPresetId] = useState(SAMPLE_SHELF_PRESETS[0].id);
  const [removedIds, setRemovedIds] = useState<string[]>([]);
  const [syntheticResult, setSyntheticResult] = useState<SyntheticTestRecord | null>(null);

  const preset = SAMPLE_SHELF_PRESETS.find((p) => p.id === presetId) ?? SAMPLE_SHELF_PRESETS[0];

  const baselineDetection = useMemo(() => {
    const postNms = runNmsPipeline(preset.rawCandidates, 'soft-nms', 0.45, 0.45);
    return detectShelfRowsAndGaps(postNms, {
      imageWidth: preset.width,
      imageHeight: preset.height,
      minGapWidthRatio: state.settings.minGapWidthRatio,
    });
  }, [preset, state.settings.minGapWidthRatio]);

  const syntheticDetection = useMemo(() => {
    const edited = baselineDetection.annotatedBoxes.map((b) =>
      removedIds.includes(b.id) ? { ...b, isSyntheticRemoved: true } : b
    );
    return detectShelfRowsAndGaps(edited, {
      imageWidth: preset.width,
      imageHeight: preset.height,
      minGapWidthRatio: state.settings.minGapWidthRatio,
    });
  }, [baselineDetection.annotatedBoxes, preset, removedIds, state.settings.minGapWidthRatio]);

  const handleToggleBox = (boxId: string) => {
    setRemovedIds((prev) =>
      prev.includes(boxId) ? prev.filter((id) => id !== boxId) : [...prev, boxId]
    );
    setSyntheticResult(null);
  };

  const handleRunSyntheticEval = () => {
    if (removedIds.length === 0) {
      pushToast('error', 'Click one or more product boxes on the left shelf first.');
      return;
    }
    const removedBoxes = baselineDetection.annotatedBoxes.filter((b) =>
      removedIds.includes(b.id)
    );
    const metrics = evaluateSyntheticGaps(
      removedBoxes,
      baselineDetection.gaps,
      syntheticDetection.gaps
    );

    setSyntheticResult({
      id: `syn-${Date.now()}`,
      sourceImageName: preset.imageName,
      sourceImageUrl: preset.imageUrl,
      removedBoxes,
      detectedGaps: syntheticDetection.gaps,
      precision: metrics.precision,
      recall: metrics.recall,
      f1Score: metrics.f1Score,
      falsePositiveRate: metrics.falsePositiveRate,
      falseNegativeRate: metrics.falseNegativeRate,
      localizationIoU: metrics.localizationIoU,
      timestamp: new Date().toISOString(),
      isSynthetic: true,
    });
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Out-of-Stock Gap Check"
        actions={
          <div className="grid grid-cols-2 sm:inline-flex items-center gap-1 p-1 bg-slate-900 border border-slate-800 rounded-lg shrink-0 w-full sm:w-auto">
            <button
              type="button"
              onClick={() => setActiveTab('gap-inspector')}
              className={`px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap text-center transition-colors ${
                activeTab === 'gap-inspector' ? 'bg-slate-800 text-slate-100' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Gap View
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('synthetic-testing')}
              className={`px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap text-center transition-colors ${
                activeTab === 'synthetic-testing' ? 'bg-slate-800 text-slate-100' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Interactive Removal Test
            </button>
          </div>
        }
      />

      <section className="bg-slate-900 border border-slate-800 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          {SAMPLE_SHELF_PRESETS.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => {
                setPresetId(p.id);
                setRemovedIds([]);
                setSyntheticResult(null);
              }}
              className={`px-3 py-1.5 rounded-md border font-medium transition-colors ${
                presetId === p.id
                  ? 'bg-sky-600 text-white border-sky-500'
                  : 'bg-slate-950 text-slate-300 border-slate-700 hover:bg-slate-800'
              }`}
            >
              {p.title.split('(')[0].trim()}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-4 text-[11px]">
          <span className="font-semibold text-emerald-400">Green: Product</span>
          <span className="font-semibold text-rose-400">Red Dashed: Empty Shelf Space</span>
        </div>
      </section>

      {activeTab === 'gap-inspector' ? (
        <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
          <div className="xl:col-span-2">
            <ShelfAnnotationCanvas
              imageUrl={preset.imageUrl}
              imageName={preset.imageName}
              detections={baselineDetection.annotatedBoxes}
              gaps={baselineDetection.gaps}
              heightClass="h-[440px]"
            />
          </div>

          <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-5">
            <div className="space-y-2.5">
              <h3 className="font-display font-semibold text-sm text-slate-100">
                Shelf Row Fill Level
              </h3>
              {baselineDetection.shelfRows.map((row) => {
                const pct = Math.round(row.occupancyRatio * 100);
                return (
                  <div key={row.rowIndex} className="space-y-1 text-xs">
                    <div className="flex justify-between">
                      <span className="text-slate-200 font-medium">
                        Row {row.rowIndex} ({row.productIds.length} items)
                      </span>
                      <span className="font-mono tabular-nums text-sky-400">{pct}%</span>
                    </div>
                    <div className="h-2 rounded-full bg-slate-950 overflow-hidden">
                      <div
                        className={`h-full rounded-full ${pct < 80 ? 'bg-amber-500' : 'bg-emerald-500'}`}
                        style={{ width: `${Math.min(100, pct)}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="pt-3 border-t border-slate-800 space-y-2.5">
              <h3 className="font-display font-semibold text-sm text-slate-100">
                Empty Gaps ({baselineDetection.gaps.length})
              </h3>
              {baselineDetection.gaps.length === 0 ? (
                <div className="p-3 rounded-lg bg-slate-950/60 border border-slate-800 text-xs text-emerald-300 flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>No empty shelf spaces found.</span>
                </div>
              ) : (
                baselineDetection.gaps.map((gap) => (
                  <div key={gap.id} className="border border-slate-800 bg-slate-950/60 rounded-lg p-3 text-xs space-y-1">
                    <div className="flex justify-between font-semibold">
                      <span className="text-rose-400">Row {gap.rowIndex} · Out-of-Stock Gap</span>
                      <span className="font-mono tabular-nums text-slate-400">
                        {Math.round(gap.confidence * 100)}%
                      </span>
                    </div>
                    <div className="text-slate-300">
                      Estimated missing: <strong className="text-slate-100">{gap.estimatedMissingUnits} units</strong>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      ) : (
        <div className="space-y-5">
          <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4 text-xs">
            <span className="text-slate-200 font-medium">
              Click any green product box on the left image to remove it, then click <strong className="text-sky-400">Test Gap Detection</strong>.
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setRemovedIds([]);
                  setSyntheticResult(null);
                }}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-700 bg-slate-950 text-slate-200 hover:bg-slate-800 font-medium"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reset ({removedIds.length})</span>
              </button>
              <button
                type="button"
                onClick={handleRunSyntheticEval}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white font-medium"
              >
                <Play className="w-3.5 h-3.5" />
                <span>Test Gap Detection</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
            <div className="space-y-1.5">
              <div className="text-xs font-semibold text-slate-200">
                1. Click Products to Remove ({removedIds.length} removed)
              </div>
              <ShelfAnnotationCanvas
                imageUrl={preset.imageUrl}
                imageName={preset.imageName}
                detections={baselineDetection.annotatedBoxes}
                gaps={[]}
                mode="synthetic-remove"
                removedIds={removedIds}
                onToggleBoxRemoval={handleToggleBox}
                heightClass="h-[360px]"
                testId="synthetic-source-canvas"
              />
            </div>

            <div className="space-y-1.5">
              <div className="text-xs font-semibold text-slate-200">
                2. Detected Empty Shelf Result
              </div>
              <ShelfAnnotationCanvas
                imageUrl={preset.imageUrl}
                imageName={`test_${preset.imageName}`}
                detections={syntheticDetection.annotatedBoxes}
                gaps={syntheticDetection.gaps}
                mode="annotated"
                removedIds={removedIds}
                heightClass="h-[360px]"
                testId="synthetic-result-canvas"
              />
            </div>
          </div>

          {syntheticResult && (
            <section className="grid grid-cols-2 sm:grid-cols-4 gap-4">
              {[
                ['Precision', `${(syntheticResult.precision * 100).toFixed(1)}%`, 'text-emerald-400'],
                ['Recall', `${(syntheticResult.recall * 100).toFixed(1)}%`, 'text-sky-400'],
                ['F1 Score', `${(syntheticResult.f1Score * 100).toFixed(1)}%`, 'text-amber-400'],
                ['Gaps Found', String(syntheticResult.detectedGaps.length), 'text-rose-400'],
              ].map(([label, val, tone]) => (
                <div key={label} className="bg-slate-900 border border-slate-800 rounded-xl p-4">
                  <div className="text-xs text-slate-400">{label}</div>
                  <div className={`font-mono tabular-nums text-2xl font-bold mt-1 ${tone}`}>
                    {val}
                  </div>
                </div>
              ))}
            </section>
          )}
        </div>
      )}
    </div>
  );
};
