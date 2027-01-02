import React, { useState, useMemo } from 'react';
import ReactDOM from 'react-dom/client';
import App from './App.tsx';
import { InventoryClientContext, BackendType, InventoryClient } from './api/client';
import { CanonicalApiClient, StorageMode } from './api/canonical';
import { GraphQLAdapter } from './api/graphql';
import { FastifyRESTAdapter } from './api/fastify';
import { LaravelRESTAdapter } from './api/laravel';
import { PythonRESTAdapter } from './api/python';
import './index.css';

function ClientProvider({ children }: { children: React.ReactNode }) {
  const [backendType, setBackendTypeState] = useState<BackendType>(() => {
    // The Fastify backend was saved as "express" before it was renamed
    if (localStorage.getItem('backend_type') === 'express') localStorage.setItem('backend_type', 'fastify');
    return (localStorage.getItem('backend_type') as BackendType) || 'graphql';
  });
  const [storageMode, setStorageModeState] = useState<StorageMode>(() => {
    const stored = localStorage.getItem('storage_mode');
    if (stored === 'canonical' || stored === 'legacy') return stored;
    return import.meta.env.VITE_STORAGE_MODE === 'legacy' ? 'legacy' : 'canonical';
  });

  const setBackendType = (type: BackendType) => {
    localStorage.setItem('backend_type', type);
    // Clear auth token when changing backends to avoid cross-endpoint token pollution
    localStorage.removeItem('auth_token');
    setBackendTypeState(type);
    window.location.reload(); // Hard reload to fully reset state & socket connections
  };

  const setStorageMode = (mode: StorageMode) => {
    localStorage.setItem('storage_mode', mode);
    setStorageModeState(mode);
  };

  const client = useMemo<InventoryClient>(() => {
    switch (backendType) {
      case 'fastify':
        return new FastifyRESTAdapter();
      case 'laravel':
        return new LaravelRESTAdapter();
      case 'python':
        return new PythonRESTAdapter();
      case 'graphql':
      default:
        return new GraphQLAdapter();
    }
  }, [backendType]);

  const canonicalClient = useMemo(
    () => new CanonicalApiClient(backendType),
    [backendType]
  );

  const value = useMemo(() => ({
    client,
    backendType,
    setBackendType,
    storageMode,
    setStorageMode,
    canonicalClient,
  }), [client, backendType, storageMode, canonicalClient]);

  return (
    <InventoryClientContext.Provider value={value}>
      {children}
    </InventoryClientContext.Provider>
  );
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ClientProvider>
      <App />
    </ClientProvider>
  </React.StrictMode>
);
