import type {
  AlertSeverity,
  BoundingBox,
  GapClassification,
  ShelfGap,
  ShelfRow,
} from '../types/smartshelf';

export interface GapDetectionOptions {
  imageWidth: number;
  imageHeight: number;
  /** Minimum ratio of gap width to local median product width to flag as a shelf gap */
  minGapWidthRatio?: number;
  /** Minimum absolute pixel gap width to ignore tiny packing clearances */
  minGapPx?: number;
  /** Minimum average confidence of flanking products */
  minNeighborConfidence?: number;
  /** Optional external planogram / stock confirmation map keyed by row index */
  confirmedOutOfStockRows?: number[];
  /** Optional horizontal shelf boundaries [leftNorm, rightNorm] */
  shelfBoundaryX?: [number, number];
}

export interface GapDetectionResult {
  annotatedBoxes: BoundingBox[];
  shelfRows: ShelfRow[];
  gaps: ShelfGap[];
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 !== 0
    ? sorted[mid]
    : (sorted[mid - 1] + sorted[mid]) / 2;
}

function yOverlapRatio(a: BoundingBox, b: BoundingBox): number {
  const interTop = Math.max(a.y1, b.y1);
  const interBottom = Math.min(a.y2, b.y2);
  const inter = Math.max(0, interBottom - interTop);
  const minH = Math.max(1e-6, Math.min(a.y2 - a.y1, b.y2 - b.y1));
  return inter / minH;
}

export function computeIoU(a: BoundingBox, b: BoundingBox): number {
  const xA = Math.max(a.x1, b.x1);
  const yA = Math.max(a.y1, b.y1);
  const xB = Math.min(a.x2, b.x2);
  const yB = Math.min(a.y2, b.y2);
  const interArea = Math.max(0, xB - xA) * Math.max(0, yB - yA);
  if (interArea <= 0) return 0;
  const areaA = Math.max(1e-6, (a.x2 - a.x1) * (a.y2 - a.y1));
  const areaB = Math.max(1e-6, (b.x2 - b.x1) * (b.y2 - b.y1));
  return interArea / (areaA + areaB - interArea);
}

/**
 * 10-Step Shelf-Row Grouping and Out-of-Stock Gap Detection Algorithm
 */
export function detectShelfRowsAndGaps(
  rawBoxes: BoundingBox[],
  options: GapDetectionOptions
): GapDetectionResult {
  const {
    imageWidth,
    imageHeight,
    minGapWidthRatio = 1.05,
    minGapPx = 28,
    minNeighborConfidence = 0.45,
    confirmedOutOfStockRows = [],
    shelfBoundaryX,
  } = options;

  const activeBoxes = rawBoxes
    .filter((b) => !b.isSyntheticRemoved && b.x2 > b.x1 && b.y2 > b.y1)
    .map((b) => ({ ...b }));

  if (activeBoxes.length === 0) {
    return { annotatedBoxes: [], shelfRows: [], gaps: [] };
  }

  const resolvedBoundaryX: [number, number] = shelfBoundaryX ?? [
    Math.min(...activeBoxes.map((b) => b.x1)),
    Math.max(...activeBoxes.map((b) => b.x2)),
  ];

  // Flag overlapping pairs for visual inspection
  for (let i = 0; i < activeBoxes.length; i++) {
    let maxIoU = 0;
    for (let j = 0; j < activeBoxes.length; j++) {
      if (i === j) continue;
      const iou = computeIoU(activeBoxes[i], activeBoxes[j]);
      if (iou > maxIoU) maxIoU = iou;
    }
    activeBoxes[i].overlapIoU = Number(maxIoU.toFixed(3));
    activeBoxes[i].isOverlapping = maxIoU >= 0.25;
    activeBoxes[i].isLowConfidence = activeBoxes[i].confidence < 0.55;
  }

  // STEP 3: Group detected products into shelf rows by vertical center & Y-overlap
  const sortedByY = [...activeBoxes].sort(
    (a, b) => (a.y1 + a.y2) / 2 - (b.y1 + b.y2) / 2
  );

  interface RowBucket {
    boxes: BoundingBox[];
    yCenterSum: number;
  }

  const buckets: RowBucket[] = [];

  for (const box of sortedByY) {
    const boxCenterY = (box.y1 + box.y2) / 2;
    const boxHeight = box.y2 - box.y1;
    let bestBucket: RowBucket | null = null;
    let bestScore = -1;

    for (const bucket of buckets) {
      const avgY = bucket.yCenterSum / bucket.boxes.length;
      const refBox = bucket.boxes[0];
      const refHeight = refBox.y2 - refBox.y1;
      const centerDiff = Math.abs(boxCenterY - avgY);
      const overlap = yOverlapRatio(box, refBox);

      if (centerDiff <= Math.max(boxHeight, refHeight) * 0.58 || overlap >= 0.38) {
        const score = overlap - centerDiff;
        if (score > bestScore) {
          bestScore = score;
          bestBucket = bucket;
        }
      }
    }

    if (bestBucket) {
      bestBucket.boxes.push(box);
      bestBucket.yCenterSum += boxCenterY;
    } else {
      buckets.push({ boxes: [box], yCenterSum: boxCenterY });
    }
  }

  // Sort buckets top-to-bottom and assign rowIndex
  buckets.sort(
    (a, b) => a.yCenterSum / a.boxes.length - b.yCenterSum / b.boxes.length
  );

  const shelfRows: ShelfRow[] = [];
  const gaps: ShelfGap[] = [];

  buckets.forEach((bucket, idx) => {
    const rowIndex = idx + 1;
    // STEP 4: Sort products within each row from left to right
    bucket.boxes.sort((a, b) => a.x1 - b.x1);
    bucket.boxes.forEach((b) => {
      b.shelfRow = rowIndex;
    });

    const yMin = Math.min(...bucket.boxes.map((b) => b.y1));
    const yMax = Math.max(...bucket.boxes.map((b) => b.y2));
    const yCenter = (yMin + yMax) / 2;

    const widths = bucket.boxes.map((b) => b.x2 - b.x1);
    const medianProductWidth = median(widths);

    // STEP 5: Calculate horizontal distances between neighbouring bounding boxes
    const positiveSpacings: number[] = [];
    for (let i = 0; i < bucket.boxes.length - 1; i++) {
      const dist = bucket.boxes[i + 1].x1 - bucket.boxes[i].x2;
      if (dist >= 0) positiveSpacings.push(dist);
    }
    const medianSpacing =
      positiveSpacings.length > 0 ? median(positiveSpacings) : 0.008;

    const occupiedSpan = widths.reduce((sum, w) => sum + w, 0);
    const totalShelfSpan = Math.max(0.01, resolvedBoundaryX[1] - resolvedBoundaryX[0]);
    const occupancyRatio = Math.min(1, occupiedSpan / totalShelfSpan);

    shelfRows.push({
      rowIndex,
      yMin,
      yMax,
      yCenter,
      productIds: bucket.boxes.map((b) => b.id),
      medianProductWidth,
      medianSpacing,
      occupancyRatio: Number(occupancyRatio.toFixed(3)),
    });

    // STEP 6-10: Identify unusually large horizontal gaps and filter false positives
    const thresholdNorm = Math.max(
      minGapPx / Math.max(1, imageWidth),
      medianProductWidth * minGapWidthRatio
    );

    const evaluateGap = (
      x1: number,
      x2: number,
      leftBox: BoundingBox | null,
      rightBox: BoundingBox | null,
      isEdgeGap: boolean
    ) => {
      const gapWidthNorm = x2 - x1;
      const gapWidthPx = Math.round(gapWidthNorm * imageWidth);
      if (gapWidthNorm < thresholdNorm || gapWidthPx < minGapPx) return;

      const avgNeighborConf =
        leftBox && rightBox
          ? (leftBox.confidence + rightBox.confidence) / 2
          : leftBox?.confidence ?? rightBox?.confidence ?? 0.5;

      // Filter false gaps when flanking detections are unreliable
      if (avgNeighborConf < minNeighborConfidence && gapWidthNorm < medianProductWidth * 1.6) {
        return;
      }

      const unitPitch = Math.max(0.02, medianProductWidth + Math.min(medianSpacing, 0.02));
      const estimatedMissingUnits = Math.max(1, Math.round(gapWidthNorm / unitPitch));

      // Score gap confidence using normalized width ratio + neighbor confidence + row density
      const widthRatio = gapWidthNorm / Math.max(0.015, medianProductWidth);
      const rowConsistency = bucket.boxes.length >= 3 ? 0.94 : 0.72;
      const rawScore =
        Math.min(0.98, 0.48 + Math.min(0.32, (widthRatio - 0.8) * 0.14) + avgNeighborConf * 0.18) *
        rowConsistency *
        (isEdgeGap ? 0.85 : 1.0);
      const confidence = Number(Math.max(0.35, Math.min(0.97, rawScore)).toFixed(2));

      let classification: GapClassification;
      let severity: AlertSeverity;
      let rationale: string;

      if (confirmedOutOfStockRows.includes(rowIndex) && widthRatio >= 1.25) {
        classification = 'Confirmed Out-of-Stock';
        severity = 'critical';
        rationale = `Gap (${gapWidthPx}px, ~${estimatedMissingUnits} facings) corroborated by external shelf planogram ground truth.`;
      } else if (!isEdgeGap && widthRatio >= 1.55 && avgNeighborConf >= 0.72 && bucket.boxes.length >= 3) {
        classification = 'Possible Out-of-Stock Location';
        severity = 'critical';
        rationale = `Horizontal span (${gapWidthPx}px) exceeds ${widthRatio.toFixed(1)}x median product width between high-confidence neighbors; requires physical verification.`;
      } else if (avgNeighborConf >= 0.6 && widthRatio >= 1.05) {
        classification = 'Potential Empty Shelf Space';
        severity = 'warning';
        rationale = `Noticeable horizontal clearance (${gapWidthPx}px) detected in Row ${rowIndex}; could indicate depleted facings or normal shelf divider spacing.`;
      } else {
        classification = 'Uncertain Shelf Gap';
        severity = 'info';
        rationale = `Ambiguous spacing (${gapWidthPx}px) near shelf boundary or lower-confidence detections; inspect before restocking.`;
      }

      const gapTop = Math.max(0, yMin + (yMax - yMin) * 0.05);
      const gapBottom = Math.min(1, yMax - (yMax - yMin) * 0.05);

      gaps.push({
        id: `gap-r${rowIndex}-${gaps.length + 1}`,
        rowIndex,
        x1: Number(x1.toFixed(4)),
        y1: Number(gapTop.toFixed(4)),
        x2: Number(x2.toFixed(4)),
        y2: Number(gapBottom.toFixed(4)),
        gapWidthNorm: Number(gapWidthNorm.toFixed(4)),
        gapWidthPx,
        expectedSpacingPx: Math.round(medianSpacing * imageWidth),
        estimatedMissingUnits,
        adjacentLeftLabel: leftBox?.category ?? 'Shelf Left Edge',
        adjacentRightLabel: rightBox?.category ?? 'Shelf Right Edge',
        confidence,
        classification,
        severity,
        rationale,
      });
    };

    // Check internal horizontal gaps between consecutive boxes
    for (let i = 0; i < bucket.boxes.length - 1; i++) {
      const leftBox = bucket.boxes[i];
      const rightBox = bucket.boxes[i + 1];
      if (rightBox.x1 > leftBox.x2) {
        evaluateGap(leftBox.x2, rightBox.x1, leftBox, rightBox, false);
      }
    }

    // Check shelf boundary edge gaps if a substantial row segment is empty
    if (bucket.boxes.length >= 2) {
      const firstBox = bucket.boxes[0];
      if (firstBox.x1 - resolvedBoundaryX[0] >= thresholdNorm * 1.45) {
        evaluateGap(resolvedBoundaryX[0], firstBox.x1, null, firstBox, true);
      }
      const lastBox = bucket.boxes[bucket.boxes.length - 1];
      if (resolvedBoundaryX[1] - lastBox.x2 >= thresholdNorm * 1.45) {
        evaluateGap(lastBox.x2, resolvedBoundaryX[1], lastBox, null, true);
      }
    }
  });

  // Sort annotated boxes cleanly by row then x1
  activeBoxes.sort((a, b) => (a.shelfRow ?? 0) - (b.shelfRow ?? 0) || a.x1 - b.x1);

  return {
    annotatedBoxes: activeBoxes,
    shelfRows,
    gaps,
  };
}
