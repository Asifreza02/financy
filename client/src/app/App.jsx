import { Suspense } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter, Navigate, Route, Routes, useLocation, useSearchParams } from 'react-router-dom';
import { AppShell } from '../components/layout/AppShell.jsx';
import { LoadingSpinner } from '../components/ui/Primitives.jsx';
import { useAuth } from '../features/auth/authContext.js';
import { AuthPage } from '../features/auth/AuthPage.jsx';
import { AuthProvider } from '../features/auth/AuthProvider.jsx';
import { lazyWithRetry } from '../utils/lazyWithRetry.js';
import { ErrorBoundary } from './ErrorBoundary.jsx';

const DashboardPage = lazyWithRetry(
  () => import('../features/dashboard/DashboardPage.jsx'),
  'DashboardPage'
);
const TransactionsPage = lazyWithRetry(
  () => import('../features/transactions/TransactionsPage.jsx'),
  'TransactionsPage'
);
const BudgetsPage = lazyWithRetry(
  () => import('../features/budgets/BudgetsPage.jsx'),
  'BudgetsPage'
);
const AccountsPage = lazyWithRetry(
  () => import('../features/accounts/AccountsPage.jsx'),
  'AccountsPage'
);
const ImportPage = lazyWithRetry(
  () => import('../features/statements/ImportPage.jsx'),
  'ImportPage'
);
const SubscriptionsPage = lazyWithRetry(
  () => import('../features/subscriptions/SubscriptionsPage.jsx'),
  'SubscriptionsPage'
);
const GroupsPage = lazyWithRetry(
  () => import('../features/groups/GroupsPage.jsx'),
  'GroupsPage'
);
const GroupDetailPage = lazyWithRetry(
  () => import('../features/groups/GroupDetailPage.jsx'),
  'GroupDetailPage'
);
const JoinTripPage = lazyWithRetry(
  () => import('../features/groups/JoinTripPage.jsx'),
  'JoinTripPage'
);

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30 * 1000,
      retry: (failureCount, error) => {
        const status = error?.response?.status;
        if (status && status >= 400 && status < 500) return false;
        return failureCount < 2;
      },
    },
  },
});

function ProtectedRoute({ children }) {
  const { isAuthenticated, isInitializing } = useAuth();
  const location = useLocation();
  if (isInitializing) return <LoadingSpinner label="Restoring session..." />;
  if (!isAuthenticated) {
    const target = `${location.pathname}${location.search}`;
    const loginPath =
      target && target !== '/' && target !== '/dashboard'
        ? `/auth?redirect=${encodeURIComponent(target)}`
        : '/auth';
    return <Navigate to={loginPath} replace />;
  }
  return children;
}

function PublicOnlyRoute({ children }) {
  const { isAuthenticated, isInitializing } = useAuth();
  const [searchParams] = useSearchParams();
  if (isInitializing) return <LoadingSpinner label="Loading Financy..." />;
  if (isAuthenticated) {
    const raw = searchParams.get('redirect') || '';
    const safe = raw.startsWith('/') && !raw.startsWith('//') ? raw : '/dashboard';
    return <Navigate to={safe} replace />;
  }
  return children;
}

export function App() {
  return (
    <ErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <AuthProvider>
          <BrowserRouter>
            <Suspense fallback={<LoadingSpinner label="Loading page..." />}>
              <Routes>
                <Route
                  path="/auth"
                  element={
                    <PublicOnlyRoute>
                      <AuthPage />
                    </PublicOnlyRoute>
                  }
                />
                <Route
                  element={
                    <ProtectedRoute>
                      <AppShell />
                    </ProtectedRoute>
                  }
                >
                  <Route path="/dashboard" element={<DashboardPage />} />
                  <Route path="/transactions" element={<TransactionsPage />} />
                  <Route path="/import" element={<ImportPage />} />
                  <Route path="/subscriptions" element={<SubscriptionsPage />} />
                  <Route path="/groups" element={<GroupsPage />} />
                  <Route path="/groups/:id" element={<GroupDetailPage />} />
                  <Route path="/trips/join/:code" element={<JoinTripPage />} />
                  <Route path="/budgets" element={<BudgetsPage />} />
                  <Route path="/accounts" element={<AccountsPage />} />
                </Route>
                <Route path="*" element={<Navigate to="/dashboard" replace />} />
              </Routes>
            </Suspense>
          </BrowserRouter>
        </AuthProvider>
      </QueryClientProvider>
    </ErrorBoundary>
  );
}
