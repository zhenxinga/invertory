import React, { useEffect, useState } from 'react';
import { Route, Routes, Navigate, useLocation } from 'react-router-dom';
import axios from 'axios';
import { getDataloom } from '@lark-apaas/client-toolkit/dataloom';

import Layout from './components/Layout';
import NotFound from './pages/NotFound/NotFound';
import DashboardPage from './pages/DashboardPage/DashboardPage';
import ProductsPage from './pages/ProductsPage/ProductsPage';
import ProductDetailPage from './pages/ProductDetailPage/ProductDetailPage';
import InboundPage from './pages/InboundPage/InboundPage';
import OutboundPage from './pages/OutboundPage/OutboundPage';
import AlertsPage from './pages/AlertsPage/GroupAlertsPage';
import AnalyticsPage from './pages/AnalyticsPage/AnalyticsPage';
import WarehouseSettingsPage from './pages/WarehouseSettingsPage/WarehouseSettingsPage';
import ThresholdConfigPage from './pages/SettingsPage/ThresholdConfigPage/ThresholdConfigPage';
import StocktakePage from './pages/StocktakePage/StocktakePage';
import LoginPage from './pages/LoginPage/LoginPage';

declare global { interface Window { __LOCAL_DEMO_AUTH__?: boolean } }

const AuthenticatedLayout: React.FC = () => {
  const location = useLocation();
  const [state, setState] = useState<'checking' | 'allowed' | 'denied'>('checking');
  useEffect(() => {
    let active = true;
    const check = async () => {
      try {
        let authenticated = false;
        if (window.__LOCAL_DEMO_AUTH__ === true) {
          await axios.get('/api/local-auth/session');
          authenticated = true;
        } else {
          const dataloom = await getDataloom();
          const result = await dataloom.service.session.getUserInfo();
          authenticated = Boolean(result.data?.user_info?.user_id);
        }
        if (active) setState(authenticated ? 'allowed' : 'denied');
      } catch {
        if (active) setState('denied');
      }
    };
    void check();
    return () => { active = false; };
  }, [location.pathname]);
  if (state === 'checking') return <div className="flex min-h-screen items-center justify-center text-sm text-muted-foreground">正在验证登录状态…</div>;
  if (state === 'denied') return <Navigate to={`/login?next=${encodeURIComponent(location.pathname + location.search)}`} replace />;
  return <Layout />;
};

const RoutesComponent = () => {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route element={<AuthenticatedLayout />}>
        <Route index element={<DashboardPage />} />
        <Route path="/products" element={<ProductsPage />} />
        <Route path="/products/:id" element={<ProductDetailPage />} />
        <Route path="/alerts" element={<AlertsPage />} />
        <Route path="/inbound" element={<InboundPage />} />
        <Route path="/returns" element={<InboundPage />} />
        <Route path="/outbound" element={<OutboundPage />} />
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
