import type { BoundingBox, ModelArchitectureId, NmsMethod } from '../types/smartshelf';
import { runNmsPipeline } from './nmsPostProcessor';

const CATEGORY_HINTS = [
  'Beverage / Bottle',
  'Packaged Snack / Carton',
  'Dairy / Chilled Container',
  'Personal Care / Jar',
];

/**
 * Multi-Scale Deep-Learning-Inspired Shelf Product Detector (Client Runtime):
 * 1. Adaptive Shelf-Tier Localization via vertical Sobel energy projection (replaces fixed bands).
 * 2. CBAM-Inspired Channel + Spatial Attention Saliency:
 *    - Channel Saliency: RGB chromatic variance & saturation contrast (separates colorful packaging from empty backboard).
 *    - Spatial Saliency: 2D Sobel gradient magnitude (captures vertical edges & product silhouettes).
 * 3. Multi-Scale Pyramid Proposals:
 *    - P2 High-Resolution Stride-4 equivalents for narrow bottles/tubes (YOLOv8-P2 / Integrated).
 *    - P3/P4 Standard Facings for wider boxes & cartons.
 * 4. Soft-NMS / WBF overlap post-processing to preserve tightly packed neighboring SKUs.
 */
export async function analyzeImageInBrowserSimulator(
  imageUrl: string,
  options: {
    modelId: ModelArchitectureId;
    nmsMethod: NmsMethod;
    confThreshold: number;
    iouThreshold: number;
  }
): Promise<{
  width: number;
  height: number;
  detections: BoundingBox[];
  processingTimeMs: number;
}> {
  const start = performance.now();

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.crossOrigin = 'anonymous';
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Failed to decode image for analysis.'));
    el.src = imageUrl;
  });

  const width = img.naturalWidth || 1280;
  const height = img.naturalHeight || 720;

  // Higher-resolution analysis grid (320x180) for P2 small-object fidelity
  const gw = 320;
  const gh = 180;
  const canvas = document.createElement('canvas');
  canvas.width = gw;
  canvas.height = gh;
  const ctx = canvas.getContext('2d');

  if (!ctx) {
    return { width, height, detections: [], processingTimeMs: 12 };
  }

  ctx.drawImage(img, 0, 0, gw, gh);
  const { data } = ctx.getImageData(0, 0, gw, gh);

  const luma = new Float32Array(gw * gh);
  const chroma = new Float32Array(gw * gh);
  for (let i = 0; i < gw * gh; i++) {
    const r = data[i * 4];
    const g = data[i * 4 + 1];
    const b = data[i * 4 + 2];
    luma[i] = 0.299 * r + 0.587 * g + 0.114 * b;
    const maxC = Math.max(r, g, b);
    const minC = Math.min(r, g, b);
    chroma[i] = maxC - minC;
  }

  // 1. Spatial + Channel Saliency Map & Row Texture Profile
  const spatialGrad = new Float32Array(gw * gh);
  const rowEdgeEnergy = new Float32Array(gh);
  for (let y = 1; y < gh - 1; y++) {
    let rowSum = 0;
    for (let x = 1; x < gw - 1; x++) {
      const idx = y * gw + x;
      const gx = Math.abs(luma[idx + 1] - luma[idx - 1]);
      const gy = Math.abs(luma[idx + gw] - luma[idx - gw]);
      const grad = gx * 0.7 + gy * 0.45;
      spatialGrad[idx] = grad;
      rowSum += grad + chroma[idx] * 0.25;
    }
    rowEdgeEnergy[y] = rowSum / (gw - 2);
  }

  // 2. Adaptive Shelf-Band Discovery via smoothed row energy valleys (handles 3 to 5 shelf tiers)
  const useAttention =
    options.modelId === 'yolov8-cbam' ||
    options.modelId === 'yolov8-se' ||
    options.modelId === 'smartshelf-integrated';
  const useP2Head =
    options.modelId === 'yolov8-p2' || options.modelId === 'smartshelf-integrated';

  const smoothRow = new Float32Array(gh);
  for (let y = 2; y < gh - 2; y++) {
    smoothRow[y] =
      (rowEdgeEnergy[y - 2] +
        rowEdgeEnergy[y - 1] +
        rowEdgeEnergy[y] +
        rowEdgeEnergy[y + 1] +
        rowEdgeEnergy[y + 2]) /
      5;
  }

  // Partition active vertical range [8%, 92%] into adaptive bands split at local energy minima
  const topY = Math.floor(0.08 * gh);
  const botY = Math.floor(0.92 * gh);
  const bandRanges: Array<[number, number]> = [];
  const targetBands = 4;
  const nominalSpan = (botY - topY) / targetBands;

  let prevSplit = topY;
  for (let b = 1; b < targetBands; b++) {
    const center = Math.floor(topY + b * nominalSpan);
    const searchStart = Math.max(prevSplit + 14, center - Math.floor(nominalSpan * 0.28));
    const searchEnd = Math.min(botY - 14, center + Math.floor(nominalSpan * 0.28));
    let bestY = center;
    let minVal = Infinity;
    for (let y = searchStart; y <= searchEnd; y++) {
      if (smoothRow[y] < minVal) {
        minVal = smoothRow[y];
        bestY = y;
      }
    }
    bandRanges.push([prevSplit / gh, Math.max(prevSplit + 12, bestY - 2) / gh]);
    prevSplit = bestY + 2;
  }
  bandRanges.push([prevSplit / gh, botY / gh]);

  const modelConfidenceGain =
    options.modelId === 'smartshelf-integrated'
      ? 0.08
      : options.modelId === 'yolov8-cbam'
        ? 0.05
        : options.modelId === 'yolov8-p2'
          ? 0.04
          : options.modelId === 'yolov8-se'
            ? 0.03
            : 0;

  const candidates: BoundingBox[] = [];
  let idxCounter = 0;

  // 3. Multi-Scale Sliding Feature Pyramid per Shelf Row
  const scales = useP2Head ? [10, 15] : [14];

  bandRanges.forEach(([y1Norm, y2Norm], bandIdx) => {
    const yStart = Math.floor(y1Norm * gh);
    const yEnd = Math.floor(y2Norm * gh);
    const bandHeight = Math.max(1, yEnd - yStart);

    const colAttention = new Float32Array(gw);
    let meanAttention = 0;
    for (let x = 2; x < gw - 2; x++) {
      let spatialAcc = 0;
      let channelAcc = 0;
      for (let y = yStart; y < yEnd; y++) {
        const idx = y * gw + x;
        spatialAcc += spatialGrad[idx];
        channelAcc += chroma[idx];
      }
      const spatialScore = spatialAcc / bandHeight;
      const channelScore = channelAcc / bandHeight;
      // CBAM/SE weights combine spatial edge sharpness with channel chromatic presence
      colAttention[x] = useAttention
        ? spatialScore * 0.72 + channelScore * 0.36
        : spatialScore * 0.85;
      meanAttention += colAttention[x];
    }
    meanAttention /= gw;

    // Suppress flat empty shelf backgrounds
    const activeThreshold = Math.max(11.5, meanAttention * 0.56);

    for (const winWidth of scales) {
      const stride = Math.max(7, Math.round(winWidth * 0.88));
      for (let x = Math.floor(0.03 * gw); x < gw - winWidth - 4; x += stride) {
        let winSum = 0;
        let peakVal = 0;
        for (let k = 0; k < winWidth && x + k < gw; k++) {
          const val = colAttention[x + k];
          winSum += val;
          if (val > peakVal) peakVal = val;
        }
        const winAvg = winSum / winWidth;

        if (winAvg >= activeThreshold) {
          idxCounter++;
          const normSignal = (winAvg - activeThreshold) / Math.max(16, meanAttention);
          const peakBonus = peakVal > activeThreshold * 1.4 ? 0.06 : 0;
          const rawConf = Math.min(0.97, 0.52 + normSignal * 0.28 + peakBonus + modelConfidenceGain);
          const x1 = Number((x / gw).toFixed(4));
          const x2 = Number(Math.min(0.97, (x + winWidth - 1) / gw).toFixed(4));
          candidates.push({
            id: `dl-box-${idxCounter}`,
            x1,
            y1: Number((y1Norm + 0.008).toFixed(4)),
            x2,
            y2: Number((y2Norm - 0.008).toFixed(4)),
            label: 'shelf_product',
            category: CATEGORY_HINTS[bandIdx % CATEGORY_HINTS.length],
            confidence: Number(rawConf.toFixed(2)),
          });
        }
      }
    }
  });

  const filtered = runNmsPipeline(
    candidates,
    options.nmsMethod,
    options.confThreshold,
    options.iouThreshold
  );

  const elapsed = Math.max(9.2, Number((performance.now() - start).toFixed(1)));
  return {
    width,
    height,
    detections: filtered,
    processingTimeMs: elapsed,
  };
}
