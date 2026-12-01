export interface ValidationIssue {
  severity: 'error' | 'warning';
  code:
    | 'MISSING_ANNOTATION'
    | 'INVALID_BBOX'
    | 'DUPLICATE_IMAGE'
    | 'INVALID_FORMAT'
    | 'MISSING_DATASET_PATH';
  message: string;
  line?: number;
}

export interface DatasetValidationReport {
  format: 'yolo' | 'sku110k-csv' | 'data-yaml';
  totalRecords: number;
  validRecords: number;
  issues: ValidationIssue[];
  passed: boolean;
}

export function validateYoloAnnotations(
  content: string,
  imageFiles: string[] = []
): DatasetValidationReport {
  const lines = content
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const issues: ValidationIssue[] = [];
  let validRecords = 0;

  if (lines.length === 0) {
    issues.push({
      severity: 'warning',
      code: 'MISSING_ANNOTATION',
      message: 'Annotation file is empty; 0 bounding boxes found.',
    });
  }

  lines.forEach((line, idx) => {
    const parts = line.split(/\s+/);
    if (parts.length !== 5) {
      issues.push({
        severity: 'error',
        code: 'INVALID_FORMAT',
        line: idx + 1,
        message: `Line ${idx + 1}: Expected 5 space-separated YOLO tokens (class cx cy w h), got ${parts.length}.`,
      });
      return;
    }

    const [clsStr, cxStr, cyStr, wStr, hStr] = parts;
    const cls = Number(clsStr);
    const cx = Number(cxStr);
    const cy = Number(cyStr);
    const w = Number(wStr);
    const h = Number(hStr);

    if (
      !Number.isInteger(cls) ||
      cls < 0 ||
      [cx, cy, w, h].some((n) => Number.isNaN(n))
    ) {
      issues.push({
        severity: 'error',
        code: 'INVALID_FORMAT',
        line: idx + 1,
        message: `Line ${idx + 1}: Non-numeric coordinate or negative class ID.`,
      });
      return;
    }

    if (cx < 0 || cx > 1 || cy < 0 || cy > 1 || w <= 0 || w > 1 || h <= 0 || h > 1) {
      issues.push({
        severity: 'error',
        code: 'INVALID_BBOX',
        line: idx + 1,
        message: `Line ${idx + 1}: Normalized coordinates out of [0, 1] range or zero width/height.`,
      });
      return;
    }

    validRecords++;
  });

  const seen = new Set<string>();
  for (const file of imageFiles) {
    if (seen.has(file)) {
      issues.push({
        severity: 'warning',
        code: 'DUPLICATE_IMAGE',
        message: `Duplicate image filename detected: ${file}`,
      });
    }
    seen.add(file);
  }

  return {
    format: 'yolo',
    totalRecords: lines.length,
    validRecords,
    issues,
    passed: issues.every((i) => i.severity !== 'error') && lines.length > 0,
  };
}

export function validateSku110kCsv(content: string): DatasetValidationReport {
  const lines = content
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const issues: ValidationIssue[] = [];
  let validRecords = 0;

  if (lines.length === 0) {
    issues.push({
      severity: 'error',
      code: 'MISSING_ANNOTATION',
      message: 'CSV content is empty.',
    });
    return {
      format: 'sku110k-csv',
      totalRecords: 0,
      validRecords: 0,
      issues,
      passed: false,
    };
  }

  const startIdx = lines[0].toLowerCase().includes('x1') ? 1 : 0;

  for (let i = startIdx; i < lines.length; i++) {
    const cols = lines[i].split(',').map((c) => c.trim());
    if (cols.length < 8) {
      issues.push({
        severity: 'error',
        code: 'INVALID_FORMAT',
        line: i + 1,
        message: `Row ${i + 1}: Expected 8 SKU-110K columns (image_name,x1,y1,x2,y2,class,width,height), got ${cols.length}.`,
      });
      continue;
    }

    const [imgName, x1s, y1s, x2s, y2s, , ws, hs] = cols;
    const x1 = Number(x1s);
    const y1 = Number(y1s);
    const x2 = Number(x2s);
    const y2 = Number(y2s);
    const w = Number(ws);
    const h = Number(hs);

    if (!imgName) {
      issues.push({
        severity: 'error',
        code: 'MISSING_ANNOTATION',
        line: i + 1,
        message: `Row ${i + 1}: Missing image_name field.`,
      });
      continue;
    }

    if ([x1, y1, x2, y2, w, h].some((v) => Number.isNaN(v))) {
      issues.push({
        severity: 'error',
        code: 'INVALID_FORMAT',
        line: i + 1,
        message: `Row ${i + 1}: Non-numeric bounding box or image dimensions.`,
      });
      continue;
    }

    if (x2 <= x1 || y2 <= y1 || x1 < 0 || y1 < 0 || x2 > w || y2 > h) {
      issues.push({
        severity: 'error',
        code: 'INVALID_BBOX',
        line: i + 1,
        message: `Row ${i + 1}: Invalid bounding box (${x1},${y1},${x2},${y2}) for ${w}x${h} image.`,
      });
      continue;
    }

    validRecords++;
  }

  return {
    format: 'sku110k-csv',
    totalRecords: Math.max(0, lines.length - startIdx),
    validRecords,
    issues,
    passed: issues.every((i) => i.severity !== 'error') && validRecords > 0,
  };
}

export function validateDataYaml(content: string): DatasetValidationReport {
  const issues: ValidationIssue[] = [];
  const hasTrain = /^train\s*:/m.test(content);
  const hasVal = /^val\s*:/m.test(content);
  const hasNc = /^nc\s*:/m.test(content);
  const hasNames = /^names\s*:/m.test(content);

  if (!hasTrain) {
    issues.push({
      severity: 'error',
      code: 'MISSING_DATASET_PATH',
      message: 'Missing required "train:" split path in data.yaml.',
    });
  }
  if (!hasVal) {
    issues.push({
      severity: 'error',
      code: 'MISSING_DATASET_PATH',
      message: 'Missing required "val:" split path in data.yaml.',
    });
  }
  if (!hasNc || !hasNames) {
    issues.push({
      severity: 'warning',
      code: 'INVALID_FORMAT',
      message: 'Ensure both "nc" (class count) and "names" list are defined.',
    });
  }

  return {
    format: 'data-yaml',
    totalRecords: 4,
    validRecords: [hasTrain, hasVal, hasNc, hasNames].filter(Boolean).length,
    issues,
    passed: hasTrain && hasVal,
  };
}
