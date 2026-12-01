import React, { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { PageHeader } from '../components/PageHeader';
import { ShelfAnnotationCanvas } from '../components/ShelfAnnotationCanvas';
import { useAppState } from '../context/AppStateContext';
import { SAMPLE_SHELF_PRESETS } from '../data/researchData';
import { evaluateNmsMethod } from '../utils/nmsPostProcessor';

const DARK_TOOLTIP = {
  backgroundColor: '#020617',
  border: '1px solid #334155',
  borderRadius: '8px',
  color: '#f8fafc',
  fontSize: '12px',
};

export const ModelComparisonPage: React.FC = () => {
  const { state } = useAppState();
  const [subTab, setSubTab] = useState<'models' | 'nms-overlap'>('models');
  const [nmsPresetId, setNmsPresetId] = useState(SAMPLE_SHELF_PRESETS[3].id);

  const nmsPreset =
    SAMPLE_SHELF_PRESETS.find((p) => p.id === nmsPresetId) ?? SAMPLE_SHELF_PRESETS[3];

  const nmsComparison = useMemo(() => {
    const gtBoxes = nmsPreset.rawCandidates.filter((b) => !b.id.endsWith('-dup'));
    const std = evaluateNmsMethod(nmsPreset.rawCandidates, gtBoxes, 'standard', 0.45, 0.35);
    const soft = evaluateNmsMethod(nmsPreset.rawCandidates, gtBoxes, 'soft-nms', 0.45, 0.35);
    const wbf = evaluateNmsMethod(nmsPreset.rawCandidates, gtBoxes, 'wbf', 0.45, 0.35);
    return { std, soft, wbf };
  }, [nmsPreset]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Deep Learning Model Performance"
        actions={
          <div className="flex items-center gap-1 p-1 bg-slate-900 border border-slate-800 rounded-lg">
            <button
              type="button"
              onClick={() => setSubTab('models')}
              className={`px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap transition-colors ${
                subTab === 'models' ? 'bg-slate-800 text-slate-100' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Model Accuracy
            </button>
            <button
              type="button"
              onClick={() => setSubTab('nms-overlap')}
              className={`px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap transition-colors ${
                subTab === 'nms-overlap' ? 'bg-slate-800 text-slate-100' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Overlap Filtering (NMS)
            </button>
          </div>
        }
      />

      {subTab === 'models' ? (
        <div className="space-y-6">
          <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-4">
            <h3 className="font-display font-semibold text-sm text-slate-100">
              Model Accuracy Comparison (mAP@0.5 vs Small-Object Recall)
            </h3>
            <div className="h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={state.benchmarks} margin={{ top: 8, right: 16, left: -12, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" vertical={false} />
                  <XAxis dataKey="shortName" interval={0} tick={{ fontSize: 11, fill: '#94a3b8' }} />
                  <YAxis domain={[0.5, 1]} tick={{ fontSize: 11, fill: '#94a3b8' }} />
                  <Tooltip contentStyle={DARK_TOOLTIP} />
                  <Legend wrapperStyle={{ fontSize: '11px', color: '#cbd5e1' }} />
                  <Bar dataKey="map50" name="Overall Accuracy (mAP@0.5)" fill="#0ea5e9" radius={[4, 4, 0, 0]} isAnimationActive={false} />
                  <Bar dataKey="smallObjectRecall" name="Small-Object Recall" fill="#10b981" radius={[4, 4, 0, 0]} isAnimationActive={false} />
                  <Bar dataKey="f1Score" name="F1-Score" fill="#a855f7" radius={[4, 4, 0, 0]} isAnimationActive={false} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-950 border-b border-slate-800 text-slate-400">
                  <tr>
                    <th className="py-3 px-4 font-medium">Model Architecture</th>
                    <th className="py-3 px-4 font-medium text-right">Precision</th>
                    <th className="py-3 px-4 font-medium text-right">Recall</th>
                    <th className="py-3 px-4 font-medium text-right">mAP@0.5</th>
                    <th className="py-3 px-4 font-medium text-right">Small Recall</th>
                    <th className="py-3 px-4 font-medium text-right">Speed</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {state.benchmarks.map((m) => (
                    <tr key={m.name} className="hover:bg-slate-800/40">
                      <td className="py-3 px-4 font-semibold text-slate-100">{m.name}</td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-200">{m.precision.toFixed(3)}</td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-200">{m.recall.toFixed(3)}</td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-sky-400">
                        {m.map50.toFixed(3)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-emerald-400 font-semibold">
                        {m.smallObjectRecall.toFixed(3)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-300">{m.inferenceTimeMs} ms</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : (
        <div className="space-y-5">
          <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 flex flex-wrap items-center gap-2">
            {SAMPLE_SHELF_PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setNmsPresetId(p.id)}
                className={`px-3 py-1.5 rounded-md border text-xs font-medium transition-colors ${
                  nmsPresetId === p.id
                    ? 'bg-sky-600 text-white border-sky-500'
                    : 'bg-slate-950 text-slate-300 border-slate-700 hover:bg-slate-800'
                }`}
              >
                {p.title.split('(')[0].trim()}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            {[
              { title: 'Standard NMS', metrics: nmsComparison.std },
              { title: 'Soft-NMS (Gaussian)', metrics: nmsComparison.soft },
              { title: 'Weighted Boxes Fusion', metrics: nmsComparison.wbf },
            ].map((item) => (
              <div key={item.title} className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-3">
                <h3 className="font-display font-semibold text-sm text-slate-100">{item.title}</h3>
                <ShelfAnnotationCanvas
                  imageUrl={nmsPreset.imageUrl}
                  imageName={nmsPreset.imageName}
                  detections={item.metrics.boxes}
                  gaps={[]}
                  heightClass="h-52"
                  showControls={false}
                />
                <div className="grid grid-cols-3 gap-2 text-xs">
                  <div className="bg-slate-950 border border-slate-800 rounded-lg p-2">
                    <div className="text-slate-400 text-[11px]">Detected</div>
                    <div className="font-mono tabular-nums font-semibold text-slate-100">{item.metrics.retainedCount}</div>
                  </div>
                  <div className="bg-slate-950 border border-slate-800 rounded-lg p-2">
                    <div className="text-slate-400 text-[11px]">Precision</div>
                    <div className="font-mono tabular-nums font-semibold text-emerald-400">{item.metrics.precision.toFixed(3)}</div>
                  </div>
                  <div className="bg-slate-950 border border-slate-800 rounded-lg p-2">
                    <div className="text-slate-400 text-[11px]">Recall</div>
                    <div className="font-mono tabular-nums font-semibold text-sky-400">{item.metrics.recall.toFixed(3)}</div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
