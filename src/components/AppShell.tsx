import React, { useState } from 'react';
import {
  AlertTriangle,
  Bell,
  ChevronLeft,
  ChevronRight,
  Database,
  GitCompare,
  Image as ImageIcon,
  LayoutDashboard,
  Menu,
  ScanSearch,
  X,
} from 'lucide-react';
import { useAppState } from '../context/AppStateContext';
import type { NavRoute } from '../types/smartshelf';

interface NavItem {
  id: NavRoute;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}

const NAV_ITEMS: NavItem[] = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'image-analysis', label: 'Detect Shelf', icon: ImageIcon },
  { id: 'dataset-explorer', label: 'Upload Dataset', icon: Database },
  { id: 'out-of-stock', label: 'Out-of-Stock Check', icon: AlertTriangle },
  { id: 'model-comparison', label: 'Model Performance', icon: GitCompare },
];

export const AppShell: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const {
    state,
    activeRoute,
    setActiveRoute,
    backendStatus,
    toasts,
    dismissToast,
  } = useAppState();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);

  const openAlerts = state.alerts.filter((a) => a.status === 'open');
  const activeMeta = NAV_ITEMS.find((n) => n.id === activeRoute) ?? NAV_ITEMS[0];

  const handleNavigate = (route: NavRoute) => {
    setActiveRoute(route);
    setMobileMenuOpen(false);
    setNotificationsOpen(false);
  };

  const renderSidebar = (isMobile = false) => {
    const isCompact = collapsed && !isMobile;
    return (
      <div className="flex flex-col h-full bg-slate-950 text-slate-300 border-r border-slate-800/90 select-none">
        {/* Brand Lockup */}
        <div className="px-4 py-3 border-b border-slate-800/90 flex items-center justify-between gap-2 shrink-0 min-h-[60px]">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-sky-600 flex items-center justify-center text-white shrink-0">
              <ScanSearch className="w-4 h-4" />
            </div>
            {!isCompact && (
              <div className="min-w-0">
                <div className="font-display font-semibold text-white text-xs leading-snug tracking-tight">
                  Shelf Vision AI
                </div>
                <div className="text-[10px] text-slate-400 truncate">
                  Product & Stock Monitor
                </div>
              </div>
            )}
          </div>
          {isMobile ? (
            <button
              type="button"
              onClick={() => setMobileMenuOpen(false)}
              aria-label="Close navigation menu"
              className="p-1.5 rounded text-slate-400 hover:text-white hover:bg-slate-800"
            >
              <X className="w-4 h-4" />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setCollapsed((c) => !c)}
              aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              className="hidden lg:flex p-1.5 rounded text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
            >
              {collapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
            </button>
          )}
        </div>

        {/* Simple 5-Item Navigation */}
        <nav aria-label="Primary Navigation" className="flex-1 overflow-y-auto px-3 py-5 space-y-1.5">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeRoute === item.id;
            return (
              <button
                key={item.id}
                type="button"
                title={isCompact ? item.label : undefined}
                onClick={() => handleNavigate(item.id)}
                aria-current={isActive ? 'page' : undefined}
                className={`w-full flex items-center ${
                  isCompact ? 'justify-center px-2' : 'justify-between px-3'
                } gap-2.5 py-2.5 rounded-lg text-xs font-medium transition-colors text-left ${
                  isActive
                    ? 'bg-sky-600 text-white shadow-sm'
                    : 'text-slate-300 hover:bg-slate-900 hover:text-white'
                }`}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <Icon className="w-4 h-4 shrink-0" />
                  {!isCompact && <span className="truncate whitespace-nowrap">{item.label}</span>}
                </span>
                {!isCompact && item.id === 'out-of-stock' && openAlerts.length > 0 && (
                  <span
                    className={`font-mono tabular-nums text-[11px] shrink-0 ${
                      isActive ? 'text-sky-100' : 'text-rose-400'
                    }`}
                  >
                    {openAlerts.length}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {!isCompact && (
          <div className="px-4 py-3 border-t border-slate-800/90 text-[11px] text-slate-400 flex items-center justify-between bg-slate-950">
            <span>Model Engine</span>
            <span className={backendStatus.backendConnected ? 'text-emerald-400 font-medium' : 'text-sky-400 font-medium'}>
              {backendStatus.backendConnected ? 'PyTorch Live' : 'YOLOv8 + Attention'}
            </span>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="min-h-screen flex bg-slate-950 text-slate-100">
      {/* Desktop Sidebar */}
      <aside
        className={`hidden lg:block shrink-0 sticky top-0 h-screen transition-all duration-150 ${
          collapsed ? 'w-[70px]' : 'w-60'
        }`}
      >
        {renderSidebar(false)}
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/75"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative w-64 max-w-[85vw] h-full z-10">
            {renderSidebar(true)}
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="sticky top-0 z-30 bg-slate-950/95 backdrop-blur border-b border-slate-800/90 px-4 lg:px-8 min-h-[60px] py-2 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden p-2 rounded-md border border-slate-800 bg-slate-900 text-slate-300 hover:bg-slate-800"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="min-w-0">
              <h1 className="font-display font-bold text-xs sm:text-sm text-slate-50 truncate">
                Supermarket Shelf Product Detection and Out-of-Stock Monitoring System
              </h1>
              <div className="text-[11px] text-sky-400 font-medium">
                {activeMeta.label}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            {/* Notifications */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setNotificationsOpen((v) => !v)}
                aria-label={`Notifications (${openAlerts.length} open alerts)`}
                className="relative p-2 rounded-lg border border-slate-800 bg-slate-900 text-slate-300 hover:bg-slate-800 transition-colors"
              >
                <Bell className="w-4 h-4" />
                {openAlerts.length > 0 && (
                  <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-rose-600 text-white text-[10px] font-mono tabular-nums flex items-center justify-center">
                    {openAlerts.length > 9 ? '9+' : openAlerts.length}
                  </span>
                )}
              </button>

              {notificationsOpen && (
                <div className="absolute right-0 mt-2 w-80 bg-slate-900 border border-slate-800 rounded-xl shadow-2xl z-40 overflow-hidden">
                  <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between">
                    <span className="text-xs font-semibold text-slate-100">
                      Out-of-Stock Alerts ({openAlerts.length})
                    </span>
                    <button
                      type="button"
                      onClick={() => handleNavigate('out-of-stock')}
                      className="text-xs text-sky-400 hover:text-sky-300 font-medium whitespace-nowrap"
                    >
                      Check Gaps
                    </button>
                  </div>
                  <div className="max-h-72 overflow-y-auto divide-y divide-slate-800/80">
                    {openAlerts.length === 0 ? (
                      <div className="p-4 text-xs text-slate-400 text-center">
                        All shelves look stocked.
                      </div>
                    ) : (
                      openAlerts.slice(0, 5).map((alert) => (
                        <button
                          key={alert.id}
                          type="button"
                          onClick={() => handleNavigate('out-of-stock')}
                          className="w-full text-left px-4 py-3 hover:bg-slate-800/70 transition-colors"
                        >
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span
                              className={`font-medium ${
                                alert.severity === 'critical' ? 'text-rose-400' : 'text-amber-400'
                              }`}
                            >
                              {alert.imageName} · Row {alert.shelfRow}
                            </span>
                            <span className="font-mono tabular-nums text-[11px] text-slate-400">
                              {Math.round(alert.confidence * 100)}%
                            </span>
                          </div>
                        </button>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => handleNavigate('dataset-explorer')}
              className="hidden sm:inline-flex px-3 py-1.5 rounded-lg border border-slate-700 bg-slate-900 hover:bg-slate-800 text-slate-200 text-xs font-medium whitespace-nowrap shrink-0 transition-colors"
            >
              Upload Dataset
            </button>

            <button
              type="button"
              onClick={() => handleNavigate('image-analysis')}
              className="px-3.5 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-medium whitespace-nowrap shrink-0 transition-colors"
            >
              Detect Shelf
            </button>
          </div>
        </header>

        <main className="flex-1 px-4 py-6 lg:px-8 max-w-[1440px] w-full mx-auto">
          {children}
        </main>
      </div>

      {/* Toast Notifications */}
      {toasts.length > 0 && (
        <div className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 max-w-sm">
          {toasts.map((toast) => (
            <div
              key={toast.id}
              role="status"
              className={`flex items-center justify-between gap-3 px-4 py-2.5 rounded-lg border text-xs font-medium shadow-xl ${
                toast.type === 'error'
                  ? 'bg-rose-950/95 border-rose-800 text-rose-200'
                  : toast.type === 'success'
                    ? 'bg-emerald-950/95 border-emerald-800 text-emerald-200'
                    : 'bg-slate-900 border-slate-700 text-slate-100'
              }`}
            >
              <span>{toast.text}</span>
              <button
                type="button"
                onClick={() => dismissToast(toast.id)}
                aria-label="Dismiss notification"
                className="opacity-70 hover:opacity-100"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
