/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { AppShell } from './components/AppShell';
import { AppStateProvider, useAppState } from './context/AppStateContext';
import { DatasetExplorerPage } from './pages/DatasetExplorerPage';
import { ImageAnalysisPage } from './pages/ImageAnalysisPage';
import { ModelComparisonPage } from './pages/ModelComparisonPage';
import { OutOfStockPage } from './pages/OutOfStockPage';
import { OverviewPage } from './pages/OverviewPage';

function ActiveRouteView() {
  const { activeRoute } = useAppState();

  switch (activeRoute) {
    case 'overview':
      return <OverviewPage />;
    case 'image-analysis':
      return <ImageAnalysisPage />;
    case 'dataset-explorer':
      return <DatasetExplorerPage />;
    case 'out-of-stock':
      return <OutOfStockPage />;
    case 'model-comparison':
      return <ModelComparisonPage />;
    default:
      return <OverviewPage />;
  }
}

export default function App() {
  return (
    <AppStateProvider>
      <AppShell>
        <ActiveRouteView />
      </AppShell>
    </AppStateProvider>
  );
}
