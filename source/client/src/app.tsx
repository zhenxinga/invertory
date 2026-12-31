import React from 'react';
import { Route, Routes } from 'react-router-dom';

import Layout from './components/Layout';
import NotFound from './pages/NotFound/NotFound';
import DashboardPage from './pages/DashboardPage/DashboardPage';
import ProductsPage from './pages/ProductsPage/ProductsPage';
import ProductDetailPage from './pages/ProductDetailPage/ProductDetailPage';
import InboundPage from './pages/InboundPage/InboundPage';
import OutboundPage from './pages/OutboundPage/OutboundPage';
import OutboundCompletionPage from './pages/OutboundPage/OutboundCompletionPage';
import AlertsPage from './pages/AlertsPage/GroupAlertsPage';
import AnalyticsPage from './pages/AnalyticsPage/AnalyticsPage';
import WarehouseSettingsPage from './pages/WarehouseSettingsPage/WarehouseSettingsPage';
import ThresholdConfigPage from './pages/SettingsPage/ThresholdConfigPage/ThresholdConfigPage';
import StocktakePage from './pages/StocktakePage/StocktakePage';
import LoginPage from './pages/LoginPage/LoginPage';

const RoutesComponent = () => {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route element={<Layout />}>
        <Route index element={<DashboardPage />} />
        <Route path="/products" element={<ProductsPage />} />
        <Route path="/products/:id" element={<ProductDetailPage />} />
        <Route path="/alerts" element={<AlertsPage />} />
        <Route path="/inbound" element={<InboundPage />} />
        <Route path="/returns" element={<InboundPage />} />
        <Route path="/outbound" element={<OutboundPage />} />
        <Route path="/outbound/pending" element={<OutboundCompletionPage />} />
        <Route path="/analytics" element={<AnalyticsPage />} />
        <Route path="/stocktake" element={<StocktakePage />} />
        <Route path="/settings/warehouses" element={<WarehouseSettingsPage />} />
        <Route path="/settings/threshold" element={<ThresholdConfigPage />} />
      </Route>
      <Route path="*" element={<NotFound />} />
    </Routes>
  );
};

export default RoutesComponent;
