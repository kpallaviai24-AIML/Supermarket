import test from 'node:test';
import assert from 'node:assert/strict';
import { detectShelfRowsAndGaps } from './shelfGapDetector';
import { evaluateSyntheticGaps } from './syntheticEvaluator';
import type { BoundingBox } from '../types/smartshelf';

test('detectShelfRowsAndGaps groups rows and flags horizontal empty space', () => {
  const boxes: BoundingBox[] = [
    { id: 'b1', x1: 0.05, y1: 0.1, x2: 0.13, y2: 0.3, label: 'object', category: 'Beverage Can', confidence: 0.92 },
    { id: 'b2', x1: 0.14, y1: 0.1, x2: 0.22, y2: 0.3, label: 'object', category: 'Beverage Can', confidence: 0.89 },
    // Large intentional gap from 0.22 to 0.45 (~0.23 width vs 0.08 product width)
    { id: 'b3', x1: 0.45, y1: 0.1, x2: 0.53, y2: 0.3, label: 'object', category: 'Beverage Can', confidence: 0.91 },
    { id: 'b4', x1: 0.54, y1: 0.1, x2: 0.62, y2: 0.3, label: 'object', category: 'Beverage Can', confidence: 0.88 },
    // Second row
    { id: 'b5', x1: 0.05, y1: 0.5, x2: 0.15, y2: 0.7, label: 'object', category: 'Bottle', confidence: 0.9 },
    { id: 'b6', x1: 0.16, y1: 0.5, x2: 0.26, y2: 0.7, label: 'object', category: 'Bottle', confidence: 0.87 },
  ];

  const result = detectShelfRowsAndGaps(boxes, {
    imageWidth: 1280,
    imageHeight: 720,
    minGapWidthRatio: 1.05,
    minGapPx: 30,
  });

  assert.equal(result.shelfRows.length, 2);
  assert.equal(result.shelfRows[0].productIds.length, 4);
  assert.equal(result.gaps.length >= 1, true);
  assert.equal(result.gaps[0].rowIndex, 1);
  assert.equal(result.gaps[0].classification, 'Possible Out-of-Stock Location');
  assert.equal(result.gaps[0].estimatedMissingUnits >= 2, true);
});

test('Confirmed Out-of-Stock requires external planogram confirmation', () => {
  const boxes: BoundingBox[] = [
    { id: 'b1', x1: 0.05, y1: 0.1, x2: 0.13, y2: 0.3, label: 'object', category: 'Can', confidence: 0.92 },
    { id: 'b2', x1: 0.4, y1: 0.1, x2: 0.48, y2: 0.3, label: 'object', category: 'Can', confidence: 0.9 },
    { id: 'b3', x1: 0.49, y1: 0.1, x2: 0.57, y2: 0.3, label: 'object', category: 'Can', confidence: 0.9 },
  ];

  const confirmed = detectShelfRowsAndGaps(boxes, {
    imageWidth: 1000,
    imageHeight: 600,
    confirmedOutOfStockRows: [1],
  });

  assert.equal(confirmed.gaps[0].classification, 'Confirmed Out-of-Stock');
});

test('evaluateSyntheticGaps detects newly introduced removed product gap', () => {
  const boxes: BoundingBox[] = [
    { id: 'p1', x1: 0.1, y1: 0.2, x2: 0.2, y2: 0.4, label: 'object', category: 'Box', confidence: 0.9 },
    { id: 'p2', x1: 0.21, y1: 0.2, x2: 0.31, y2: 0.4, label: 'object', category: 'Box', confidence: 0.9 },
    { id: 'p3', x1: 0.32, y1: 0.2, x2: 0.42, y2: 0.4, label: 'object', category: 'Box', confidence: 0.9 },
    { id: 'p4', x1: 0.43, y1: 0.2, x2: 0.53, y2: 0.4, label: 'object', category: 'Box', confidence: 0.9 },
  ];

  const baseline = detectShelfRowsAndGaps(boxes, { imageWidth: 1000, imageHeight: 600, shelfBoundaryX: [0.08, 0.56] });
  const removed = boxes[1];
  const edited = boxes.map((b) => (b.id === removed.id ? { ...b, isSyntheticRemoved: true } : b));
  const synthetic = detectShelfRowsAndGaps(edited, { imageWidth: 1000, imageHeight: 600, shelfBoundaryX: [0.08, 0.56] });

  const metrics = evaluateSyntheticGaps([removed], baseline.gaps, synthetic.gaps);
  assert.equal(metrics.recall, 1);
  assert.equal(metrics.precision, 1);
  assert.equal(metrics.f1Score, 1);
});
