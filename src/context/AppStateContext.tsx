import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { buildInitialSeedState } from '../data/researchData';
import type {
  AlertItem,
  AnalysisRecord,
  AppState,
  BackendConnectionStatus,
  ExperimentEntry,
  LiteratureEntry,
  NavRoute,
  SyntheticTestRecord,
  SystemSettings,
} from '../types/smartshelf';

export interface ToastMessage {
  id: string;
  type: 'success' | 'error' | 'info';
  text: string;
}

interface AppStateContextValue {
  state: AppState;
  loading: boolean;
  activeRoute: NavRoute;
  setActiveRoute: (route: NavRoute) => void;
  backendStatus: BackendConnectionStatus;
  checkFastApiHealth: (overrideUrl?: string) => Promise<BackendConnectionStatus>;
  saveAnalysis: (record: AnalysisRecord, options?: { silent?: boolean }) => Promise<void>;
  deleteAnalysis: (id: string) => Promise<void>;
  updateAlertStatus: (id: string, status: AlertItem['status']) => Promise<void>;
  addSyntheticTest: (record: SyntheticTestRecord) => Promise<void>;
  addExperiment: (entry: ExperimentEntry) => Promise<void>;
  addLiterature: (entry: LiteratureEntry) => Promise<void>;
  toggleTeamTask: (memberId: string, taskId: string, completed: boolean) => Promise<void>;
  updateSettings: (settings: SystemSettings) => Promise<void>;
  resetDemoData: () => Promise<void>;
  toasts: ToastMessage[];
  pushToast: (type: ToastMessage['type'], text: string) => void;
  dismissToast: (id: string) => void;
}

const AppStateContext = createContext<AppStateContextValue | null>(null);

export function AppStateProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<AppState>(() => buildInitialSeedState());
  const [loading, setLoading] = useState(true);
  const [activeRoute, setActiveRoute] = useState<NavRoute>('overview');
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [backendStatus, setBackendStatus] = useState<BackendConnectionStatus>({
    backendConnected: false,
    modelLoaded: false,
    loadedModelName: null,
    loadedWeights: null,
    datasetAvailable: false,
    checkedAt: null,
    message: 'External FastAPI backend not probed yet. Running in Demo / Client Simulation mode.',
  });

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const pushToast = useCallback((type: ToastMessage['type'], text: string) => {
    const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev.slice(-3), { id, type, text }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  const checkFastApiHealth = useCallback(
    async (overrideUrl?: string): Promise<BackendConnectionStatus> => {
      const targetUrl = overrideUrl ?? state.settings.backendUrl;
      try {
        const res = await fetch('/api/proxy/fastapi-health', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ backendUrl: targetUrl }),
        });
        const data = (await res.json()) as BackendConnectionStatus;
        setBackendStatus(data);
        return data;
      } catch {
        const fallback: BackendConnectionStatus = {
          backendConnected: false,
          modelLoaded: false,
          loadedModelName: null,
          loadedWeights: null,
          datasetAvailable: false,
          checkedAt: new Date().toISOString(),
          message: 'Unable to probe FastAPI backend. Using Demo / Client Simulation mode.',
        };
        setBackendStatus(fallback);
        return fallback;
      }
    },
    [state.settings.backendUrl]
  );

  useEffect(() => {
    let mounted = true;
    async function load() {
      try {
        const res = await fetch('/api/state');
        if (res.ok) {
          const data = (await res.json()) as AppState;
          if (mounted) {
            setState(data);
            void checkFastApiHealth(data.settings.backendUrl);
          }
        }
      } catch {
        // Keep initial seed state if server is temporarily unavailable
      } finally {
        if (mounted) setLoading(false);
      }
    }
    void load();
    return () => {
      mounted = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const saveAnalysis = useCallback(
    async (record: AnalysisRecord, options?: { silent?: boolean }) => {
      const res = await fetch('/api/analyses', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(record),
      });
      if (!res.ok) throw new Error('Failed to save analysis record.');
      const { alerts: newAlerts } = (await res.json()) as {
        record: AnalysisRecord;
        alerts: AlertItem[];
      };

      setState((prev) => ({
        ...prev,
        analyses: [record, ...prev.analyses.filter((a) => a.id !== record.id)],
        alerts: [
          ...newAlerts,
          ...prev.alerts.filter((a) => a.analysisId !== record.id),
        ],
      }));
      if (!options?.silent) {
        pushToast('success', `Saved ${record.imageName} (${record.detections.length} products, ${record.gaps.length} gaps).`);
      }
    },
    [pushToast]
  );

  const deleteAnalysis = useCallback(
    async (id: string) => {
      const res = await fetch(`/api/analyses/${encodeURIComponent(id)}`, { method: 'DELETE' });
      if (!res.ok) throw new Error('Failed to delete analysis.');
      setState((prev) => ({
        ...prev,
        analyses: prev.analyses.filter((a) => a.id !== id),
        alerts: prev.alerts.filter((a) => a.analysisId !== id),
      }));
      pushToast('info', 'Analysis record removed.');
    },
    [pushToast]
  );

  const updateAlertStatus = useCallback(
    async (id: string, status: AlertItem['status']) => {
      const res = await fetch(`/api/alerts/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status }),
      });
      if (!res.ok) throw new Error('Failed to update alert status.');
      setState((prev) => ({
        ...prev,
        alerts: prev.alerts.map((a) => (a.id === id ? { ...a, status } : a)),
      }));
      pushToast('success', `Alert marked as ${status}.`);
    },
    [pushToast]
  );

  const addSyntheticTest = useCallback(
    async (record: SyntheticTestRecord) => {
      const res = await fetch('/api/synthetic-tests', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(record),
      });
      if (!res.ok) throw new Error('Failed to store synthetic test.');
      setState((prev) => ({
        ...prev,
        syntheticTests: [record, ...prev.syntheticTests],
      }));
      pushToast('success', `Synthetic gap test recorded (F1: ${(record.f1Score * 100).toFixed(1)}%).`);
    },
    [pushToast]
  );

  const addExperiment = useCallback(
    async (entry: ExperimentEntry) => {
      const res = await fetch('/api/experiments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(entry),
      });
      if (!res.ok) throw new Error('Failed to log experiment.');
      setState((prev) => ({
        ...prev,
        experiments: [entry, ...prev.experiments],
      }));
      pushToast('success', `Experiment ${entry.experimentCode} added.`);
    },
    [pushToast]
  );

  const addLiterature = useCallback(
    async (entry: LiteratureEntry) => {
      const res = await fetch('/api/literature', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(entry),
      });
      if (!res.ok) throw new Error('Failed to save literature entry.');
      setState((prev) => ({
        ...prev,
        literature: [entry, ...prev.literature],
      }));
      pushToast('success', 'Literature entry added.');
    },
    [pushToast]
  );

  const toggleTeamTask = useCallback(
    async (memberId: string, taskId: string, completed: boolean) => {
      const res = await fetch(
        `/api/team/${encodeURIComponent(memberId)}/tasks/${encodeURIComponent(taskId)}`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ completed }),
        }
      );
      if (!res.ok) throw new Error('Failed to update task.');
      setState((prev) => ({
        ...prev,
        team: prev.team.map((m) =>
          m.id === memberId
            ? {
                ...m,
                tasks: m.tasks.map((t) => (t.id === taskId ? { ...t, completed } : t)),
              }
            : m
        ),
      }));
    },
    []
  );

  const updateSettings = useCallback(
    async (settings: SystemSettings) => {
      const res = await fetch('/api/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(settings),
      });
      if (!res.ok) throw new Error('Failed to save settings.');
      setState((prev) => ({ ...prev, settings }));
      pushToast('success', 'System settings updated.');
    },
    [pushToast]
  );

  const resetDemoData = useCallback(async () => {
    const res = await fetch('/api/reset-demo', { method: 'POST' });
    if (!res.ok) throw new Error('Failed to reset demo data.');
    const fresh = (await res.json()) as AppState;
    setState(fresh);
    pushToast('info', 'Demo dataset restored to initial baseline.');
  }, [pushToast]);

  return (
    <AppStateContext.Provider
      value={{
        state,
        loading,
        activeRoute,
        setActiveRoute,
        backendStatus,
        checkFastApiHealth,
        saveAnalysis,
        deleteAnalysis,
        updateAlertStatus,
        addSyntheticTest,
        addExperiment,
        addLiterature,
        toggleTeamTask,
        updateSettings,
        resetDemoData,
        toasts,
        pushToast,
        dismissToast,
      }}
    >
      {children}
    </AppStateContext.Provider>
  );
}

export function useAppState() {
  const ctx = useContext(AppStateContext);
  if (!ctx) throw new Error('useAppState must be used inside AppStateProvider');
  return ctx;
}
