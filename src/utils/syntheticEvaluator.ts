import type { BoundingBox, ShelfGap } from '../types/smartshelf';

export interface SyntheticEvaluationMetrics {
  precision: number;
  recall: number;
  f1Score: number;
  falsePositiveRate: number;
  falseNegativeRate: number;
  localizationIoU: number;
  matchedCount: number;
}

function boxIoU(
  a: { x1: number; y1: number; x2: number; y2: number },
  b: { x1: number; y1: number; x2: number; y2: number }
): number {
  const xA = Math.max(a.x1, b.x1);
  const yA = Math.max(a.y1, b.y1);
  const xB = Math.min(a.x2, b.x2);
  const yB = Math.min(a.y2, b.y2);
  const inter = Math.max(0, xB - xA) * Math.max(0, yB - yA);
  if (inter <= 0) return 0;
  const areaA = Math.max(1e-6, (a.x2 - a.x1) * (a.y2 - a.y1));
  const areaB = Math.max(1e-6, (b.x2 - b.x1) * (b.y2 - b.y1));
  return inter / (areaA + areaB - inter);
}

/**
 * Evaluates detected shelf gaps against intentionally removed synthetic product boxes
 * (excluding any pre-existing baseline gaps on the original unedited shelf).
 */
export function evaluateSyntheticGaps(
  removedProducts: BoundingBox[],
  baselineGaps: ShelfGap[],
  syntheticGaps: ShelfGap[]
): SyntheticEvaluationMetrics {
  if (removedProducts.length === 0) {
    return {
      precision: 0,
      recall: 0,
      f1Score: 0,
      falsePositiveRate: 0,
      falseNegativeRate: 0,
      localizationIoU: 0,
      matchedCount: 0,
    };
  }

  // Isolate newly introduced gaps not already present in the baseline shelf
  const newlyDetectedGaps = syntheticGaps.filter((sg) => {
    const matchesExisting = baselineGaps.some((bg) => boxIoU(sg, bg) >= 0.45);
    return !matchesExisting;
  });

  const matchedRemoved = new Set<string>();
  const iouScores: number[] = [];

  for (const gap of newlyDetectedGaps) {
    let bestId: string | null = null;
    let bestIoU = 0;

    for (const removed of removedProducts) {
      const iou = boxIoU(gap, removed);
      // Also allow strong horizontal overlap on the same shelf row
      const xOverlap =
        Math.max(0, Math.min(gap.x2, removed.x2) - Math.max(gap.x1, removed.x1)) /
        Math.max(1e-6, removed.x2 - removed.x1);
      const effectiveScore = Math.max(iou, xOverlap * 0.72);
      if (effectiveScore >= 0.35 && effectiveScore > bestIoU) {
        bestIoU = effectiveScore;
        bestId = removed.id;
      }
    }

    if (bestId && !matchedRemoved.has(bestId)) {
      matchedRemoved.add(bestId);
      iouScores.push(bestIoU);
    }
  }

  const tp = matchedRemoved.size;
  const fp = Math.max(0, newlyDetectedGaps.length - tp);
  const fn = Math.max(0, removedProducts.length - tp);

  const precision = newlyDetectedGaps.length > 0 ? tp / newlyDetectedGaps.length : 0;
  const recall = tp / removedProducts.length;
  const f1Score = precision + recall > 0 ? (2 * precision * recall) / (precision + recall) : 0;
  const falsePositiveRate = newlyDetectedGaps.length > 0 ? fp / newlyDetectedGaps.length : 0;
  const falseNegativeRate = fn / removedProducts.length;
  const localizationIoU =
    iouScores.length > 0
      ? iouScores.reduce((sum, v) => sum + v, 0) / iouScores.length
      : 0;

  return {
    precision: Number(precision.toFixed(3)),
    recall: Number(recall.toFixed(3)),
    f1Score: Number(f1Score.toFixed(3)),
    falsePositiveRate: Number(falsePositiveRate.toFixed(3)),
    falseNegativeRate: Number(falseNegativeRate.toFixed(3)),
    localizationIoU: Number(localizationIoU.toFixed(3)),
    matchedCount: tp,
  };
}
