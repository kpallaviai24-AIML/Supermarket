import type {
  AlertItem,
  AnalysisRecord,
  ModelBenchmark,
} from '../types/smartshelf';

export interface DashboardKpis {
  totalImagesAnalyzed: number;
  totalProductsDetected: number;
  uniqueCategories: number;
  emptyShelfSpaces: number;
  outOfStockAlerts: number;
  avgConfidencePct: number;
  activeModelMap50: number | null;
  avgProcessingTimeMs: number;
}

export function computeDashboardKpis(
  analyses: AnalysisRecord[],
  alerts: AlertItem[],
  benchmarks: ModelBenchmark[]
): DashboardKpis {
  const totalImagesAnalyzed = analyses.length;

  let totalProductsDetected = 0;
  const categorySet = new Set<string>();
  let emptyShelfSpaces = 0;
  let confidenceSum = 0;
  let processingSum = 0;

  for (const record of analyses) {
    totalProductsDetected += record.detections.length;
    emptyShelfSpaces += record.gaps.length;
    processingSum += record.processingTimeMs;

    for (const det of record.detections) {
      categorySet.add(det.category);
      confidenceSum += det.confidence;
    }
  }

  const outOfStockAlerts = alerts.filter(
    (a) => a.status === 'open' || a.status === 'acknowledged'
  ).length;

  const avgConfidencePct =
    totalProductsDetected > 0
      ? Number(((confidenceSum / totalProductsDetected) * 100).toFixed(1))
      : 0;

  const avgProcessingTimeMs =
    totalImagesAnalyzed > 0
      ? Number((processingSum / totalImagesAnalyzed).toFixed(1))
      : 0;

  const primaryModelId = analyses[0]?.modelUsed ?? 'smartshelf-integrated';
  const benchmark = benchmarks.find((b) => b.id === primaryModelId);
  const activeModelMap50 = benchmark ? benchmark.map50 : null;

  return {
    totalImagesAnalyzed,
    totalProductsDetected,
    uniqueCategories: categorySet.size,
    emptyShelfSpaces,
    outOfStockAlerts,
    avgConfidencePct,
    activeModelMap50,
    avgProcessingTimeMs,
  };
}

export function computeCategoryDistribution(analyses: AnalysisRecord[]) {
  const counts = new Map<string, number>();
  for (const record of analyses) {
    for (const det of record.detections) {
      counts.set(det.category, (counts.get(det.category) ?? 0) + 1);
    }
  }
  return Array.from(counts.entries())
    .map(([category, count]) => ({ category, count }))
    .sort((a, b) => b.count - a.count);
}

export function computeConfidenceHistogram(analyses: AnalysisRecord[]) {
  const buckets = [
    { range: '0.30-0.49', min: 0.3, max: 0.5, count: 0 },
    { range: '0.50-0.64', min: 0.5, max: 0.65, count: 0 },
    { range: '0.65-0.79', min: 0.65, max: 0.8, count: 0 },
    { range: '0.80-0.89', min: 0.8, max: 0.9, count: 0 },
    { range: '0.90-1.00', min: 0.9, max: 1.01, count: 0 },
  ];

  for (const record of analyses) {
    for (const det of record.detections) {
      for (const bucket of buckets) {
        if (det.confidence >= bucket.min && det.confidence < bucket.max) {
          bucket.count++;
          break;
        }
      }
    }
  }

  return buckets.map(({ range, count }) => ({ range, count }));
}

export function computeShelfAvailabilitySeries(analyses: AnalysisRecord[]) {
  return analyses.map((record) => {
    const missingUnits = record.gaps.reduce((s, g) => s + g.estimatedMissingUnits, 0);
    const stocked = record.detections.length;
    const total = Math.max(1, stocked + missingUnits);
    const availabilityPct = Number(((stocked / total) * 100).toFixed(1));
    const cleanName = (
      record.aisleTag
        ? record.aisleTag
            .replace(/^Aisle \d+\s*·\s*/i, '')
            .replace(/^Dataset:\s*/i, '')
        : record.imageName.replace(/\.(jpg|jpeg|png|webp)$/i, '')
    )
      .replace(/^shelf_/i, '')
      .replace(/[_-]+/g, ' ')
      .replace(/\b\w/g, (c) => c.toUpperCase())
      .trim();
    return {
      name: cleanName.length > 18 ? `${cleanName.slice(0, 17)}…` : cleanName,
      stocked,
      emptySlots: missingUnits,
      availabilityPct,
    };
  });
}

export function computeActivitySeries(
  analyses: AnalysisRecord[],
  granularity: 'daily' | 'weekly'
) {
  const map = new Map<string, { label: string; detections: number; gaps: number; runs: number }>();

  const sorted = [...analyses].sort(
    (a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime()
  );

  for (const record of sorted) {
    const dt = new Date(record.timestamp);
    const label =
      granularity === 'daily'
        ? dt.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
        : `Wk ${Math.ceil(dt.getDate() / 7)} · ${dt.toLocaleDateString('en-US', { month: 'short' })}`;

    const entry = map.get(label) ?? { label, detections: 0, gaps: 0, runs: 0 };
    entry.detections += record.detections.length;
    entry.gaps += record.gaps.length;
    entry.runs += 1;
    map.set(label, entry);
  }

  return Array.from(map.values());
}
