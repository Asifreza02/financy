import { lazy, Suspense } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter, Navigate, Route, Routes, useLocation, useSearchParams } from 'react-router-dom';
import { AppShell } from '../components/layout/AppShell.jsx';
import { LoadingSpinner } from '../components/ui/Primitives.jsx';
import { useAuth } from '../features/auth/authContext.js';
import { AuthPage } from '../features/auth/AuthPage.jsx';
import { AuthProvider } from '../features/auth/AuthProvider.jsx';
import { ErrorBoundary } from './ErrorBoundary.jsx';

const DashboardPage = lazy(() =>
  import('../features/dashboard/DashboardPage.jsx').then((m) => ({ default: m.DashboardPage }))
);
const TransactionsPage = lazy(() =>
  import('../features/transactions/TransactionsPage.jsx').then((m) => ({
    default: m.TransactionsPage,
  }))
);
const BudgetsPage = lazy(() =>
  import('../features/budgets/BudgetsPage.jsx').then((m) => ({ default: m.BudgetsPage }))
);
const AccountsPage = lazy(() =>
  import('../features/accounts/AccountsPage.jsx').then((m) => ({ default: m.AccountsPage }))
);
const ImportPage = lazy(() =>
  import('../features/statements/ImportPage.jsx').then((m) => ({ default: m.ImportPage }))
);
const SubscriptionsPage = lazy(() =>
  import('../features/subscriptions/SubscriptionsPage.jsx').then((m) => ({
    default: m.SubscriptionsPage,
  }))
);
const GroupsPage = lazy(() =>
  import('../features/groups/GroupsPage.jsx').then((m) => ({ default: m.GroupsPage }))
);
const GroupDetailPage = lazy(() =>
  import('../features/groups/GroupDetailPage.jsx').then((m) => ({ default: m.GroupDetailPage }))
);
const JoinTripPage = lazy(() =>
  import('../features/groups/JoinTripPage.jsx').then((m) => ({ default: m.JoinTripPage }))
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
