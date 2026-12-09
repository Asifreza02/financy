import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  Bell,
  PiggyBank,
  Repeat,
  Wallet,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Link } from 'react-router-dom';
import { AlertBanner, Badge, Card, LoadingSpinner } from '../../components/ui/Primitives.jsx';
import { analyticsApi, budgetsApi, subscriptionsApi } from '../../services/api.js';
import {
  formatCents,
  formatMonthLabel,
  getCurrentMonth,
  getErrorMessage,
} from '../../utils/format.js';
import { useAuth } from '../auth/authContext.js';

export function DashboardPage() {
  const { user } = useAuth();
  const [month, setMonth] = useState(getCurrentMonth);
  const currency = user?.currency || 'USD';

  const overviewQuery = useQuery({
    queryKey: ['analytics', 'overview', month],
    queryFn: () => analyticsApi.overview(month),
  });

  const trendsQuery = useQuery({
    queryKey: ['analytics', 'trends', 6],
    queryFn: () => analyticsApi.trends(6),
  });

  const budgetsQuery = useQuery({
    queryKey: ['budgets', month],
    queryFn: () => budgetsApi.list(month),
  });

  const remindersQuery = useQuery({
    queryKey: ['subscriptions', 'reminders'],
    queryFn: () => subscriptionsApi.reminders(),
  });

  if (overviewQuery.isLoading || trendsQuery.isLoading) {
    return <LoadingSpinner label="Loading financial overview..." />;
  }

  if (overviewQuery.isError) {
    return <AlertBanner message={getErrorMessage(overviewQuery.error)} />;
  }

  const overview = overviewQuery.data;
  const chartData = (trendsQuery.data || []).map((row) => ({
    name: formatMonthLabel(row.month),
    Income: Number((row.incomeCents / 100).toFixed(2)),
    Expense: Number((row.expenseCents / 100).toFixed(2)),
  }));
  const budgets = budgetsQuery.data?.budgets || [];
  const alertBudgets = budgets.filter((b) => b.status !== 'HEALTHY');
  const reminders = remindersQuery.data?.reminders || [];
  const reminderCounts = remindersQuery.data?.counts || { total: 0, overdue: 0 };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Financial Overview</h1>
          <p className="text-sm text-slate-500">
            Track net cashflow, category burn rate, and monthly budget guardrails.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <label htmlFor="dashboard-month" className="text-sm font-medium text-slate-600">
            Month
          </label>
          <input
            id="dashboard-month"
            type="month"
            value={month}
            onChange={(e) => setMonth(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
          />
          <Link
            to="/transactions"
            className="px-4 py-2 bg-indigo-600 text-white text-sm font-medium rounded-lg hover:bg-indigo-700"
          >
            + Add Entry
          </Link>
        </div>
      </div>

      {/* KPI Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card className="p-5">
          <div className="flex items-center justify-between text-slate-500 text-xs font-medium uppercase">
            <span>Total Balance</span>
            <Wallet className="w-4 h-4 text-indigo-600" />
          </div>
          <p className="mt-2 text-2xl font-bold text-slate-900">
            {formatCents(overview.totalBalanceCents, currency)}
          </p>
          <p className="mt-1 text-xs text-slate-500">Across all active wallets</p>
        </Card>

        <Card className="p-5">
          <div className="flex items-center justify-between text-slate-500 text-xs font-medium uppercase">
            <span>Monthly Income</span>
            <ArrowUpRight className="w-4 h-4 text-emerald-600" />
          </div>
          <p className="mt-2 text-2xl font-bold text-emerald-600">
            {formatCents(overview.incomeCents, currency)}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {overview.transactionCount} entries in {formatMonthLabel(month)}
          </p>
        </Card>

        <Card className="p-5">
          <div className="flex items-center justify-between text-slate-500 text-xs font-medium uppercase">
            <span>Monthly Expense</span>
            <ArrowDownRight className="w-4 h-4 text-rose-600" />
          </div>
          <p className="mt-2 text-2xl font-bold text-rose-600">
            {formatCents(overview.expenseCents, currency)}
          </p>
          <p className="mt-1 text-xs text-slate-500 flex items-center gap-1">
            <Repeat className="w-3.5 h-3.5" /> {overview.recurringCount} recurring flagged
          </p>
        </Card>

        <Card className="p-5">
          <div className="flex items-center justify-between text-slate-500 text-xs font-medium uppercase">
            <span>Net Savings Rate</span>
            <PiggyBank className="w-4 h-4 text-indigo-600" />
          </div>
          <p className="mt-2 text-2xl font-bold text-slate-900">{overview.savingsRatePct}%</p>
          <p className="mt-1 text-xs text-slate-500">
            Net: {formatCents(overview.netCents, currency)}
          </p>
        </Card>
      </div>

      {/* Bill & Subscription Reminder Strip */}
      {reminders.length > 0 && (
        <Card className="p-4 border-indigo-200 bg-indigo-50/60">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-indigo-950 text-sm font-medium">
              <Bell className="w-4 h-4 text-indigo-600 shrink-0" />
              <span>
                {reminderCounts.total} upcoming/due bill or subscription reminder(s)
                {reminderCounts.overdue > 0 ? ` (${reminderCounts.overdue} overdue)` : ''}:{' '}
                <strong>{reminders[0].name}</strong> (
                {formatCents(reminders[0].amountCents, currency)}).
              </span>
            </div>
            <Link
              to="/subscriptions"
              className="text-xs font-semibold text-indigo-700 hover:underline"
            >
              Manage bills &rarr;
            </Link>
          </div>
        </Card>
      )}

      {/* Budget Alert Strip */}
      {alertBudgets.length > 0 && (
        <Card className="p-4 border-amber-200 bg-amber-50/70">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-amber-900 text-sm font-medium">
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
              <span>
                {overview.budgetAlerts.exceededCount} exceeded and{' '}
                {overview.budgetAlerts.warningCount} warning budget(s) in {formatMonthLabel(month)}.
              </span>
            </div>
            <Link to="/budgets" className="text-xs font-semibold text-indigo-700 hover:underline">
              Review budgets &rarr;
            </Link>
          </div>
        </Card>
      )}

      {/* Charts & Breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <Card className="p-6 lg:col-span-2">
          <h2 className="text-base font-semibold text-slate-900 mb-4">
            6-Month Cashflow Trend
          </h2>
          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="name" tick={{ fontSize: 12 }} />
                <YAxis tick={{ fontSize: 12 }} />
                <Tooltip />
                <Legend />
                <Bar dataKey="Income" fill="#10b981" radius={[4, 4, 0, 0]} />
                <Bar dataKey="Expense" fill="#f43f5e" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card className="p-6">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-base font-semibold text-slate-900">Top Expense Categories</h2>
            <Badge variant="neutral">{formatMonthLabel(month)}</Badge>
          </div>

          {overview.categoryBreakdown.length === 0 ? (
            <p className="text-sm text-slate-500 py-8 text-center">
              No expenses recorded for this month yet.
            </p>
          ) : (
            <div className="space-y-4">
              {overview.categoryBreakdown.map((item) => {
                const share =
                  overview.expenseCents > 0
                    ? Math.round((item.totalCents / overview.expenseCents) * 100)
                    : 0;
                return (
                  <div key={item.categoryId}>
                    <div className="flex items-center justify-between text-sm mb-1">
                      <span className="flex items-center gap-2 font-medium text-slate-700">
                        <span
                          className="w-2.5 h-2.5 rounded-full"
                          style={{ backgroundColor: item.color }}
                        />
                        {item.name}
                      </span>
                      <span className="text-slate-900 font-semibold">
                        {formatCents(item.totalCents, currency)} ({share}%)
                      </span>
                    </div>
                    <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                      <div
                        className="h-full rounded-full"
                        style={{ width: `${share}%`, backgroundColor: item.color }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}

