export type NavRoute =
  | 'overview'
  | 'image-analysis'
  | 'dataset-explorer'
  | 'out-of-stock'
  | 'model-comparison';

export type ModelArchitectureId =
  | 'yolov8-baseline'
  | 'yolov8-p2'
  | 'yolov8-cbam'
  | 'yolov8-se'
  | 'smartshelf-integrated';

export type NmsMethod = 'standard' | 'soft-nms' | 'wbf';

export type GapClassification =
  | 'Potential Empty Shelf Space'
  | 'Possible Out-of-Stock Location'
  | 'Confirmed Out-of-Stock'
  | 'Uncertain Shelf Gap';

export type AlertSeverity = 'critical' | 'warning' | 'info';

export type DataSourceMode = 'demo' | 'live-backend' | 'simulated-client' | 'synthetic-test';

export interface BoundingBox {
  id: string;
  /** Normalized [0..1] coordinates relative to image width/height */
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  label: string;
  category: string;
  confidence: number;
  shelfRow?: number;
  isLowConfidence?: boolean;
  isOverlapping?: boolean;
  overlapIoU?: number;
  isSyntheticRemoved?: boolean;
}

export interface ShelfRow {
  rowIndex: number;
  yMin: number;
  yMax: number;
  yCenter: number;
  productIds: string[];
  medianProductWidth: number;
  medianSpacing: number;
  occupancyRatio: number;
}

export interface ShelfGap {
  id: string;
  rowIndex: number;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  gapWidthNorm: number;
  gapWidthPx: number;
  expectedSpacingPx: number;
  estimatedMissingUnits: number;
  adjacentLeftLabel?: string;
  adjacentRightLabel?: string;
  confidence: number;
  classification: GapClassification;
  severity: AlertSeverity;
  rationale: string;
}

export interface AnalysisRecord {
  id: string;
  imageName: string;
  imageUrl: string;
  imageWidth: number;
  imageHeight: number;
  modelUsed: ModelArchitectureId;
  nmsMethod: NmsMethod;
  confidenceThreshold: number;
  iouThreshold: number;
  processingTimeMs: number;
  timestamp: string;
  detections: BoundingBox[];
  shelfRows: ShelfRow[];
  gaps: ShelfGap[];
  sourceMode: DataSourceMode;
  aisleTag?: string;
  notes?: string;
}

export interface AlertItem {
  id: string;
  analysisId: string;
  imageName: string;
  shelfRow: number;
  gapClassification: GapClassification | 'Low-Confidence Warning';
  severity: AlertSeverity;
  message: string;
  confidence: number;
  timestamp: string;
  status: 'open' | 'acknowledged' | 'resolved' | 'false-positive';
  repeatCount: number;
}

export interface SyntheticTestRecord {
  id: string;
  sourceImageName: string;
  sourceImageUrl: string;
  removedBoxes: BoundingBox[];
  detectedGaps: ShelfGap[];
  precision: number;
  recall: number;
  f1Score: number;
  falsePositiveRate: number;
  falseNegativeRate: number;
  localizationIoU: number;
  timestamp: string;
  isSynthetic: true;
}

export interface ModelBenchmark {
  id: ModelArchitectureId;
  name: string;
  shortName: string;
  description: string;
  precision: number;
  recall: number;
  map50: number;
  map5095: number;
  f1Score: number;
  smallObjectRecall: number;
  smallObjectPrecision: number;
  gapPrecision: number;
  gapRecall: number;
  inferenceTimeMs: number;
  fps: number;
  modelSizeMb: number;
  paramsMillions: number;
  gflops: number;
  status: 'reference-benchmark' | 'weights-required';
  sourceNote: string;
}

export interface LiteratureEntry {
  id: string;
  title: string;
  authors: string;
  year: number;
  venue: string;
  methodology: string;
  dataset: string;
  results: string;
  limitations: string;
  researchGap: string;
  url: string;
}

export interface ExperimentEntry {
  id: string;
  experimentCode: string;
  memberName: string;
  architecture: string;
  datasetVersion: string;
  hyperparameters: string;
  trainingDuration: string;
  map50: number;
  map5095: number;
  precision: number;
  recall: number;
  observations: string;
  isDemoData: boolean;
  createdAt: string;
}

export interface TeamTask {
  id: string;
  title: string;
  category: 'role' | 'common';
  completed: boolean;
  deliverable: string;
}

export interface TeamMember {
  id: string;
  name: string;
  roleTitle: string;
  focusModule: string;
  codeReference: string;
  experimentSummary: string;
  tasks: TeamTask[];
}

export interface SystemSettings {
  backendUrl: string;
  weightFile: 'best.pt' | 'last.pt';
  datasetPath: string;
  defaultModel: ModelArchitectureId;
  defaultNms: NmsMethod;
  defaultConfidence: number;
  defaultIou: number;
  defaultResolution: 640 | 1024 | 1280;
  minGapWidthRatio: number;
  storageMode: 'local-json' | 'fastapi-remote';
}

export interface BackendConnectionStatus {
  backendConnected: boolean;
  modelLoaded: boolean;
  loadedModelName: string | null;
  loadedWeights: string | null;
  datasetAvailable: boolean;
  checkedAt: string | null;
  message: string;
}

export interface AppState {
  analyses: AnalysisRecord[];
  alerts: AlertItem[];
  syntheticTests: SyntheticTestRecord[];
  experiments: ExperimentEntry[];
  literature: LiteratureEntry[];
  team: TeamMember[];
  settings: SystemSettings;
  benchmarks: ModelBenchmark[];
}
