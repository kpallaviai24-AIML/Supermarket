import type { BoundingBox, NmsMethod } from '../types/smartshelf';
import { computeIoU } from './shelfGapDetector';

export interface NmsComparisonMetrics {
  method: NmsMethod;
  retainedCount: number;
  suppressedCount: number;
  duplicateDetections: number;
  precision: number;
  recall: number;
  falsePositives: number;
  falseNegatives: number;
  boxes: BoundingBox[];
}

/**
 * Standard Greedy Non-Maximum Suppression
 */
export function applyStandardNms(
  candidates: BoundingBox[],
  confThreshold: number,
  iouThreshold: number
): BoundingBox[] {
  const sorted = candidates
    .filter((b) => b.confidence >= confThreshold)
    .map((b) => ({ ...b }))
    .sort((a, b) => b.confidence - a.confidence);

  const kept: BoundingBox[] = [];
  const suppressed = new Set<string>();

  for (let i = 0; i < sorted.length; i++) {
    const current = sorted[i];
    if (suppressed.has(current.id)) continue;
    kept.push(current);

    for (let j = i + 1; j < sorted.length; j++) {
      const candidate = sorted[j];
      if (suppressed.has(candidate.id)) continue;
      if (computeIoU(current, candidate) > iouThreshold) {
        suppressed.add(candidate.id);
      }
    }
  }

  return kept;
}

/**
 * Gaussian Soft-NMS (Bodla et al., ICCV 2017)
 * Decays overlapping neighbor confidence instead of hard elimination,
 * preserving tightly packed adjacent supermarket products.
 */
export function applySoftNms(
  candidates: BoundingBox[],
  confThreshold: number,
  iouThreshold: number,
  sigma = 0.5
): BoundingBox[] {
  const pool = candidates
    .filter((b) => b.confidence >= confThreshold * 0.7)
    .map((b) => ({ ...b }));
  const kept: BoundingBox[] = [];

  while (pool.length > 0) {
    pool.sort((a, b) => b.confidence - a.confidence);
    const best = pool.shift()!;
    if (best.confidence < confThreshold) break;
    kept.push(best);

    for (const box of pool) {
      const iou = computeIoU(best, box);
      if (iou > iouThreshold * 0.65) {
        const decay = Math.exp(-(iou * iou) / sigma);
        box.confidence = Number((box.confidence * decay).toFixed(4));
      }
    }
  }

  return kept.filter((b) => b.confidence >= confThreshold);
}

/**
 * Weighted Boxes Fusion (Solovyev et al., 2021)
 * Clusters overlapping predictions and averages coordinates weighted by confidence.
 */
export function applyWeightedBoxesFusion(
  candidates: BoundingBox[],
  confThreshold: number,
  iouThreshold: number
): BoundingBox[] {
  const sorted = candidates
    .filter((b) => b.confidence >= confThreshold * 0.75)
    .map((b) => ({ ...b }))
    .sort((a, b) => b.confidence - a.confidence);

  interface Cluster {
    boxes: BoundingBox[];
    fused: BoundingBox;
  }

  const clusters: Cluster[] = [];

  for (const box of sorted) {
    let bestCluster: Cluster | null = null;
    let bestIoU = -1;

    for (const cluster of clusters) {
      const iou = computeIoU(cluster.fused, box);
      if (iou >= iouThreshold && iou > bestIoU) {
        bestIoU = iou;
        bestCluster = cluster;
      }
    }

    if (bestCluster) {
      bestCluster.boxes.push(box);
      const totalWeight = bestCluster.boxes.reduce((acc, b) => acc + b.confidence, 0);
      const x1 = bestCluster.boxes.reduce((acc, b) => acc + b.x1 * b.confidence, 0) / totalWeight;
      const y1 = bestCluster.boxes.reduce((acc, b) => acc + b.y1 * b.confidence, 0) / totalWeight;
      const x2 = bestCluster.boxes.reduce((acc, b) => acc + b.x2 * b.confidence, 0) / totalWeight;
      const y2 = bestCluster.boxes.reduce((acc, b) => acc + b.y2 * b.confidence, 0) / totalWeight;
      const avgConf = Math.min(0.99, totalWeight / bestCluster.boxes.length + 0.03 * (bestCluster.boxes.length - 1));
      bestCluster.fused = {
        ...bestCluster.boxes[0],
        x1: Number(x1.toFixed(4)),
        y1: Number(y1.toFixed(4)),
        x2: Number(x2.toFixed(4)),
        y2: Number(y2.toFixed(4)),
        confidence: Number(avgConf.toFixed(3)),
      };
    } else {
      clusters.push({
        boxes: [box],
        fused: { ...box },
      });
    }
  }

  return clusters
    .map((c) => c.fused)
    .filter((b) => b.confidence >= confThreshold);
}

export function runNmsPipeline(
  candidates: BoundingBox[],
  method: NmsMethod,
  confThreshold: number,
  iouThreshold: number
): BoundingBox[] {
  if (method === 'standard') return applyStandardNms(candidates, confThreshold, iouThreshold);
  if (method === 'soft-nms') return applySoftNms(candidates, confThreshold, iouThreshold);
  return applyWeightedBoxesFusion(candidates, confThreshold, iouThreshold);
}

/**
 * Evaluate NMS methods against ground-truth reference boxes
 */
export function evaluateNmsMethod(
  candidates: BoundingBox[],
  groundTruth: BoundingBox[],
  method: NmsMethod,
  confThreshold: number,
  iouThreshold: number
): NmsComparisonMetrics {
  const output = runNmsPipeline(candidates, method, confThreshold, iouThreshold);

  let truePositives = 0;
  let duplicates = 0;
  const matchedGt = new Set<string>();

  for (const pred of output) {
    let bestGtId: string | null = null;
    let bestIoU = 0;
    for (const gt of groundTruth) {
      const iou = computeIoU(pred, gt);
      if (iou >= 0.5 && iou > bestIoU) {
        bestIoU = iou;
        bestGtId = gt.id;
      }
    }
    if (bestGtId) {
      if (!matchedGt.has(bestGtId)) {
        matchedGt.add(bestGtId);
        truePositives++;
      } else {
        duplicates++;
      }
    }
  }

  const falsePositives = Math.max(0, output.length - truePositives);
  const falseNegatives = Math.max(0, groundTruth.length - truePositives);
  const precision = output.length > 0 ? truePositives / output.length : 0;
  const recall = groundTruth.length > 0 ? truePositives / groundTruth.length : 0;

  return {
    method,
    retainedCount: output.length,
    suppressedCount: Math.max(0, candidates.length - output.length),
    duplicateDetections: duplicates,
    precision: Number(precision.toFixed(3)),
    recall: Number(recall.toFixed(3)),
    falsePositives,
    falseNegatives,
    boxes: output,
  };
}
