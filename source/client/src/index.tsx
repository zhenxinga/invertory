import React, { useEffect } from 'react';
import axios from 'axios';
import { createRoot } from "react-dom/client";
import { BrowserRouter } from 'react-router-dom';
import { ErrorBoundary } from 'react-error-boundary';

import { AppContainer } from '@lark-apaas/client-toolkit/components/AppContainer';
import { ErrorRender } from '@lark-apaas/client-toolkit/components/ErrorRender';

import RoutesComponent from "./app.tsx";
import './index.css';

const CLIENT_BASE_PATH = process.env.CLIENT_BASE_PATH || '/';

const MainApp = () => {
  useEffect(() => {
    const interceptor = axios.interceptors.response.use(response => response, error => {
      if (axios.isAxiosError(error) && error.response?.status === 401 && !String(error.config?.url || '').includes('/api/local-auth/')) {
        window.dispatchEvent(new CustomEvent('local-auth-required', { detail: { url: error.config?.url } }));
      }
      return Promise.reject(error);
    });
    return () => { axios.interceptors.response.eject(interceptor); };
  }, []);
  return (
    <BrowserRouter basename={CLIENT_BASE_PATH}>
      <AppContainer defaultTheme="light">
        <ErrorBoundary
          fallbackRender={({ error, resetErrorBoundary }) => (
            <ErrorRender error={error as Error} resetErrorBoundary={resetErrorBoundary} />
          )}
        >
          <RoutesComponent />
        </ErrorBoundary>
      </AppContainer>
    </BrowserRouter>
  );
};

createRoot(document.getElementById("root")!).render(<MainApp />);
