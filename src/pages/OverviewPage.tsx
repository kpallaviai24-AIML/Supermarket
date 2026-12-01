import React, { useMemo } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  FolderUp,
  Image as ImageIcon,
  Package,
  ShieldCheck,
} from 'lucide-react';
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
import { useAppState } from '../context/AppStateContext';
import {
  computeCategoryDistribution,
  computeDashboardKpis,
  computeShelfAvailabilitySeries,
} from '../utils/dashboardStats';

const CHART_TOOLTIP_STYLE = {
  backgroundColor: '#020617',
  border: '1px solid #1e293b',
  borderRadius: '8px',
  color: '#f8fafc',
  fontSize: '12px',
};

export const OverviewPage: React.FC = () => {
  const { state, setActiveRoute } = useAppState();

  const kpis = useMemo(
    () => computeDashboardKpis(state.analyses, state.alerts, state.benchmarks),
    [state.analyses, state.alerts, state.benchmarks]
  );

  const categoryData = useMemo(
    () => computeCategoryDistribution(state.analyses).slice(0, 6),
    [state.analyses]
  );

  const availabilityData = useMemo(
    () => computeShelfAvailabilitySeries(state.analyses).slice(0, 4),
    [state.analyses]
  );

  const shelfCards = useMemo(() => {
    return state.analyses.slice(0, 4).map((item) => {
      const meanConf =
        item.detections.length > 0
          ? Math.round(
              (item.detections.reduce((s, d) => s + d.confidence, 0) / item.detections.length) *
                100
            )
          : 0;
      const cleanLabel = item.aisleTag
        ? item.aisleTag.replace(/^Dataset:\s*/i, '')
        : item.imageName.replace(/\.(jpg|jpeg|png|webp)$/i, '');
      return {
        id: item.id,
        title: cleanLabel,
        imageUrl: item.imageUrl,
        products: item.detections.length,
        gaps: item.gaps.length,
        meanConf,
      };
    });
  }, [state.analyses]);

  const primaryKpis = [
    {
      label: 'Shelves Checked',
      value: String(kpis.totalImagesAnalyzed),
      icon: ImageIcon,
      tone: 'text-sky-400',
    },
    {
      label: 'Products Detected',
      value: kpis.totalProductsDetected.toLocaleString(),
      icon: Package,
      tone: 'text-emerald-400',
    },
    {
      label: 'Empty Shelf Gaps',
      value: String(kpis.emptyShelfSpaces),
      icon: AlertTriangle,
      tone: 'text-rose-400',
    },
    {
      label: 'Model Confidence',
      value: `${kpis.avgConfidencePct}%`,
      icon: ShieldCheck,
      tone: 'text-amber-400',
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Shelf Prediction Overview"
        actions={
          <>
            <button
              type="button"
              onClick={() => setActiveRoute('dataset-explorer')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-700 bg-slate-900 hover:bg-slate-800 text-slate-200 text-xs font-medium whitespace-nowrap transition-colors"
            >
              <FolderUp className="w-3.5 h-3.5 text-sky-400" />
              <span>Upload Dataset</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveRoute('image-analysis')}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-medium whitespace-nowrap transition-colors"
            >
              <span>Detect Shelf</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </>
        }
      />

      {/* 4 Big Visual KPIs */}
      <section aria-label="Primary Operational Metrics" className="grid grid-cols-2 xl:grid-cols-4 gap-4">
        {primaryKpis.map((card) => {
          const Icon = card.icon;
          return (
            <div
              key={card.label}
              className="bg-slate-900 border border-slate-800 rounded-xl p-5 flex flex-col justify-between gap-2"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-slate-400">{card.label}</span>
                <Icon className={`w-4 h-4 ${card.tone} shrink-0`} />
              </div>
              <div className="font-mono tabular-nums text-3xl font-bold tracking-tight text-slate-50">
                {card.value}
              </div>
            </div>
          );
        })}
      </section>

      {/* Visual Shelf Status Cards */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="font-display font-semibold text-sm text-slate-100">
            Shelf Status Summary
          </h3>
          <button
            type="button"
            onClick={() => setActiveRoute('out-of-stock')}
            className="text-xs font-medium text-sky-400 hover:text-sky-300"
          >
            Check Out-of-Stock Gaps
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          {shelfCards.map((shelf) => (
            <button
              key={shelf.id}
              type="button"
              onClick={() => setActiveRoute('image-analysis')}
              className="text-left bg-slate-900 border border-slate-800 hover:border-slate-700 rounded-xl overflow-hidden transition-colors"
            >
              <div className="h-28 w-full bg-slate-950 overflow-hidden relative">
                <img
                  src={shelf.imageUrl}
                  alt={shelf.title}
                  className="w-full h-full object-cover opacity-85"
                />
                <span
                  className={`absolute top-2.5 right-2.5 inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold backdrop-blur ${
                    shelf.gaps === 0
                      ? 'bg-emerald-950/85 text-emerald-300 border border-emerald-500/40'
                      : 'bg-rose-950/85 text-rose-300 border border-rose-500/40'
                  }`}
                >
                  {shelf.gaps === 0 ? (
                    <>
                      <CheckCircle2 className="w-3 h-3" />
                      <span>Stocked</span>
                    </>
                  ) : (
                    <>
                      <AlertTriangle className="w-3 h-3" />
                      <span>Restock ({shelf.gaps})</span>
                    </>
                  )}
                </span>
              </div>

              <div className="p-4 space-y-3">
                <div className="text-xs font-semibold text-slate-100 truncate">{shelf.title}</div>
                <div className="grid grid-cols-3 gap-2 pt-2 border-t border-slate-800 text-xs">
                  <div>
                    <div className="text-[11px] text-slate-500">Products</div>
                    <div className="font-mono tabular-nums font-semibold text-slate-100">
                      {shelf.products}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-500">Gaps</div>
                    <div
                      className={`font-mono tabular-nums font-semibold ${
                        shelf.gaps > 0 ? 'text-rose-400' : 'text-emerald-400'
                      }`}
                    >
                      {shelf.gaps}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-500">Conf</div>
                    <div className="font-mono tabular-nums font-semibold text-sky-400">
                      {shelf.meanConf}%
                    </div>
                  </div>
                </div>
              </div>
            </button>
          ))}
        </div>
      </section>

      {/* 2 Clean Visual Charts */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-3">
          <h3 className="font-display font-semibold text-sm text-slate-100">
            Stocked Products vs Missing Units
          </h3>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={availabilityData} margin={{ top: 8, right: 12, left: -12, bottom: 8 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" vertical={false} />
                <XAxis
                  dataKey="name"
                  interval={0}
                  tick={{ fontSize: 10, fill: '#94a3b8' }}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis tick={{ fontSize: 11, fill: '#94a3b8' }} axisLine={false} tickLine={false} />
                <Tooltip contentStyle={CHART_TOOLTIP_STYLE} />
                <Legend wrapperStyle={{ fontSize: '11px', color: '#cbd5e1' }} />
                <Bar dataKey="stocked" name="Products" stackId="a" fill="#10b981" barSize={36} isAnimationActive={false} />
                <Bar dataKey="emptySlots" name="Missing Units" stackId="a" fill="#f43f5e" radius={[4, 4, 0, 0]} barSize={36} isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-3">
          <h3 className="font-display font-semibold text-sm text-slate-100">
            Top Detected Product Categories
          </h3>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={categoryData} layout="vertical" margin={{ top: 4, right: 16, left: 16, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" horizontal={false} />
                <XAxis type="number" tick={{ fontSize: 11, fill: '#94a3b8' }} axisLine={false} tickLine={false} />
                <YAxis type="category" dataKey="category" width={120} tick={{ fontSize: 11, fill: '#cbd5e1' }} axisLine={false} tickLine={false} />
                <Tooltip contentStyle={CHART_TOOLTIP_STYLE} />
                <Bar dataKey="count" name="Items" fill="#38bdf8" radius={[0, 4, 4, 0]} barSize={16} isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </section>
    </div>
  );
};
