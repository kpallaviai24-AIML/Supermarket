import express from 'express';
import fs from 'fs';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import { buildInitialSeedState } from './src/data/researchData.ts';
import type {
  AlertItem,
  AnalysisRecord,
  AppState,
  ExperimentEntry,
  LiteratureEntry,
  SyntheticTestRecord,
  SystemSettings,
} from './src/types/smartshelf.ts';

const PORT = 3000;
const DATA_DIR = path.resolve(process.cwd(), 'data');
const DB_FILE = path.join(DATA_DIR, 'smartshelf_db.json');

function ensureDb(): AppState {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(DB_FILE)) {
    const seed = buildInitialSeedState();
    fs.writeFileSync(DB_FILE, JSON.stringify(seed, null, 2), 'utf-8');
    return seed;
  }
  try {
    const raw = fs.readFileSync(DB_FILE, 'utf-8');
    return JSON.parse(raw) as AppState;
  } catch {
    const seed = buildInitialSeedState();
    fs.writeFileSync(DB_FILE, JSON.stringify(seed, null, 2), 'utf-8');
    return seed;
  }
}

function saveDb(state: AppState): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  fs.writeFileSync(DB_FILE, JSON.stringify(state, null, 2), 'utf-8');
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '25mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      service: 'smartshelf-web-orchestrator',
      timestamp: new Date().toISOString(),
    });
  });

  app.get('/api/state', (_req, res) => {
    const state = ensureDb();
    res.json(state);
  });

  app.post('/api/analyses', (req, res) => {
    const record = req.body as AnalysisRecord;
    if (!record || !record.imageName || !Array.isArray(record.detections)) {
      res.status(400).json({ error: 'Invalid analysis payload.' });
      return;
    }

    const state = ensureDb();
    const existingIdx = state.analyses.findIndex((a) => a.id === record.id);
    if (existingIdx >= 0) {
      state.analyses[existingIdx] = record;
    } else {
      state.analyses.unshift(record);
    }

    // Generate alerts for detected gaps and low-confidence boxes
    const newAlerts: AlertItem[] = record.gaps.map((gap) => ({
      id: `alert-${record.id}-${gap.id}`,
      analysisId: record.id,
      imageName: record.imageName,
      shelfRow: gap.rowIndex,
      gapClassification: gap.classification,
      severity: gap.severity,
      message: `Row ${gap.rowIndex}: ${gap.classification} (${gap.gapWidthPx}px, ~${gap.estimatedMissingUnits} facings) near ${gap.adjacentLeftLabel ?? 'Edge'}.`,
      confidence: gap.confidence,
      timestamp: record.timestamp,
      status: gap.severity === 'critical' ? 'open' : 'acknowledged',
      repeatCount: 1,
    }));

    const lowConf = record.detections.filter((d) => d.isLowConfidence);
    if (lowConf.length > 0) {
      newAlerts.push({
        id: `alert-${record.id}-lowconf`,
        analysisId: record.id,
        imageName: record.imageName,
        shelfRow: lowConf[0].shelfRow ?? 1,
        gapClassification: 'Low-Confidence Warning',
        severity: 'warning',
        message: `${lowConf.length} low-confidence prediction(s) (<0.55) in ${record.imageName}.`,
        confidence: lowConf[0].confidence,
        timestamp: record.timestamp,
        status: 'open',
        repeatCount: 1,
      });
    }

    state.alerts = [
      ...newAlerts,
      ...state.alerts.filter((a) => a.analysisId !== record.id),
    ];

    saveDb(state);
    res.status(201).json({ record, alerts: newAlerts });
  });

  app.delete('/api/analyses/:id', (req, res) => {
    const { id } = req.params;
    const state = ensureDb();
    state.analyses = state.analyses.filter((a) => a.id !== id);
    state.alerts = state.alerts.filter((a) => a.analysisId !== id);
    saveDb(state);
    res.json({ ok: true });
  });

  app.patch('/api/alerts/:id', (req, res) => {
    const { id } = req.params;
    const { status } = req.body as { status: AlertItem['status'] };
    const state = ensureDb();
    const alert = state.alerts.find((a) => a.id === id);
    if (!alert) {
      res.status(404).json({ error: 'Alert not found' });
      return;
    }
    alert.status = status;
    saveDb(state);
    res.json(alert);
  });

  app.post('/api/synthetic-tests', (req, res) => {
    const testRecord = req.body as SyntheticTestRecord;
    const state = ensureDb();
    state.syntheticTests.unshift(testRecord);
    saveDb(state);
    res.status(201).json(testRecord);
  });

  app.post('/api/experiments', (req, res) => {
    const entry = req.body as ExperimentEntry;
    const state = ensureDb();
    state.experiments.unshift(entry);
    saveDb(state);
    res.status(201).json(entry);
  });

  app.post('/api/literature', (req, res) => {
    const entry = req.body as LiteratureEntry;
    const state = ensureDb();
    state.literature.unshift(entry);
    saveDb(state);
    res.status(201).json(entry);
  });

  app.patch('/api/team/:memberId/tasks/:taskId', (req, res) => {
    const { memberId, taskId } = req.params;
    const { completed } = req.body as { completed: boolean };
    const state = ensureDb();
    const member = state.team.find((m) => m.id === memberId);
    const task = member?.tasks.find((t) => t.id === taskId);
    if (!task) {
      res.status(404).json({ error: 'Team task not found' });
      return;
    }
    task.completed = Boolean(completed);
    saveDb(state);
    res.json(member);
  });

  app.put('/api/settings', (req, res) => {
    const nextSettings = req.body as SystemSettings;
    const state = ensureDb();
    state.settings = { ...state.settings, ...nextSettings };
    saveDb(state);
    res.json(state.settings);
  });

  app.post('/api/reset-demo', (_req, res) => {
    const seed = buildInitialSeedState();
    saveDb(seed);
    res.json(seed);
  });

  app.post('/api/proxy/fastapi-health', async (req, res) => {
    const { backendUrl } = req.body as { backendUrl?: string };
    const target = (backendUrl || 'http://localhost:8000').replace(/\/$/, '');
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 2000);
      const response = await fetch(`${target}/health`, { signal: controller.signal });
      clearTimeout(timeout);
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      const data = await response.json();
      if (data?.service !== 'smartshelf-fastapi') {
        throw new Error('Port did not respond as SmartShelf FastAPI service');
      }
      res.json({
        backendConnected: true,
        modelLoaded: Boolean(data.model_loaded),
        loadedModelName: data.loaded_model ?? null,
        loadedWeights: data.weights_file ?? null,
        datasetAvailable: Boolean(data.dataset_available),
        checkedAt: new Date().toISOString(),
        message: data.message ?? 'Connected to FastAPI YOLOv8 inference service.',
      });
    } catch {
      res.json({
        backendConnected: false,
        modelLoaded: false,
        loadedModelName: null,
        loadedWeights: null,
        datasetAvailable: false,
        checkedAt: new Date().toISOString(),
        message: `External FastAPI server unreachable at ${target}. Running in explicit Demo / Simulated Mode.`,
      });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`SmartShelf AI running on http://localhost:${PORT}`);
  });
}

startServer();
