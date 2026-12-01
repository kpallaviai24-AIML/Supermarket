import test from 'node:test';
import assert from 'node:assert/strict';
import { applyStandardNms, applySoftNms, applyWeightedBoxesFusion } from './nmsPostProcessor';
import type { BoundingBox } from '../types/smartshelf';

test('Soft-NMS retains tightly packed overlapping shelf products better than aggressive hard NMS', () => {
  const candidates: BoundingBox[] = [
    { id: 'c1', x1: 0.10, y1: 0.20, x2: 0.22, y2: 0.45, label: 'object', category: 'Bottle', confidence: 0.94 },
    // Adjacent overlapping bottle with ~0.35 IoU
    { id: 'c2', x1: 0.16, y1: 0.20, x2: 0.28, y2: 0.45, label: 'object', category: 'Bottle', confidence: 0.88 },
  ];

  const hard = applyStandardNms(candidates, 0.45, 0.30);
  const soft = applySoftNms(candidates, 0.45, 0.30, 0.65);

  assert.equal(hard.length, 1);
  assert.equal(soft.length, 2);
});

test('Weighted Boxes Fusion merges duplicate detections of the same product', () => {
  const duplicates: BoundingBox[] = [
    { id: 'd1', x1: 0.40, y1: 0.20, x2: 0.50, y2: 0.40, label: 'object', category: 'Box', confidence: 0.91 },
    { id: 'd2', x1: 0.41, y1: 0.21, x2: 0.51, y2: 0.40, label: 'object', category: 'Box', confidence: 0.85 },
  ];

  const fused = applyWeightedBoxesFusion(duplicates, 0.45, 0.55);
  assert.equal(fused.length, 1);
  assert.equal(fused[0].confidence >= 0.91, true);
});
