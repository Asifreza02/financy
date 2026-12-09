import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeftRight,
  Bell,
  CalendarClock,
  CheckCircle2,
  FileUp,
  LayoutDashboard,
  LogOut,
  Menu,
  PiggyBank,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { Link, NavLink, Outlet } from 'react-router-dom';
import { useAuth } from '../../features/auth/authContext.js';
import { notificationsApi, subscriptionsApi } from '../../services/api.js';
import { formatCents } from '../../utils/format.js';

const NAV_ITEMS = [
  { to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { to: '/transactions', label: 'Transactions', icon: ArrowLeftRight },
  { to: '/import', label: 'Import Statement', icon: FileUp },
  { to: '/subscriptions', label: 'Subscriptions & Bills', icon: CalendarClock },
  { to: '/groups', label: 'Trips & Splits', icon: Users },
  { to: '/budgets', label: 'Budgets', icon: PiggyBank },
  { to: '/accounts', label: 'Accounts', icon: Wallet },
];

export function AppShell() {
  const { user, logout } = useAuth();
  const queryClient = useQueryClient();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [bellOpen, setBellOpen] = useState(false);
  const currency = user?.currency || 'USD';

  const remindersQuery = useQuery({
    queryKey: ['subscriptions', 'reminders'],
    queryFn: () => subscriptionsApi.reminders(),
    enabled: Boolean(user),
    refetchInterval: 60_000,
  });

  const inAppQuery = useQuery({
    queryKey: ['notifications', 'in_app'],
    queryFn: () => notificationsApi.list(false),
    enabled: Boolean(user),
    refetchInterval: 30_000,
  });

  const reminderAction = useMutation({
    mutationFn: async ({ action, id }) => {
      if (action === 'pay') return subscriptionsApi.pay(id, {});
      if (action === 'snooze') return subscriptionsApi.snooze(id, 1);
      if (action === 'dismiss') return subscriptionsApi.dismiss(id);
      if (action === 'markRead') return notificationsApi.markRead(id);
      if (action === 'markAllRead') return notificationsApi.markAllRead();
      return null;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['subscriptions'] });
      queryClient.invalidateQueries({ queryKey: ['notifications'] });
      queryClient.invalidateQueries({ queryKey: ['transactions'] });
      queryClient.invalidateQueries({ queryKey: ['accounts'] });
      queryClient.invalidateQueries({ queryKey: ['budgets'] });
      queryClient.invalidateQueries({ queryKey: ['analytics'] });
    },
  });

  const reminders = remindersQuery.data?.reminders || [];
  const counts = remindersQuery.data?.counts || { total: 0, overdue: 0 };
  const inAppList = inAppQuery.data?.notifications || [];
  const unreadCount = inAppQuery.data?.unreadCount || 0;
  const badgeTotal = unreadCount > 0 ? unreadCount : counts.total;

  return (
    <div className="min-h-screen flex bg-slate-50">
      {/* Desktop Sidebar */}
      <aside className="hidden md:flex md:w-64 md:flex-col bg-slate-900 text-slate-100">
        <div className="px-6 py-5 border-b border-slate-800 flex items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5">
            <div className="h-8 w-8 rounded-lg bg-indigo-500 flex items-center justify-center font-bold text-white">
              F
            </div>
            <div>
              <span className="text-lg font-bold tracking-tight">Financy</span>
              <p className="text-xs text-slate-400">Cashflow & Guardrails</p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setBellOpen((prev) => !prev)}
            aria-label="Bill reminders"
            className="relative p-1.5 rounded-lg bg-slate-800 text-slate-200 hover:bg-slate-700"
          >
            <Bell className="w-4 h-4" />
            {badgeTotal > 0 && (
              <span
                className={`absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full text-[10px] font-bold flex items-center justify-center text-white ${
                  counts.overdue > 0 ? 'bg-rose-600' : 'bg-amber-500'
                }`}
              >
                {badgeTotal}
              </span>
            )}
          </button>
        </div>

        {bellOpen && (
          <div className="mx-3 mt-3 p-3 rounded-lg bg-slate-800 border border-slate-700 text-xs space-y-3">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-white">
                Notifications ({unreadCount} unread)
              </span>
              <div className="flex items-center gap-2">
                {unreadCount > 0 && (
                  <button
                    type="button"
                    onClick={() => reminderAction.mutate({ action: 'markAllRead' })}
                    className="text-slate-300 hover:text-white"
                  >
                    Mark all read
                  </button>
                )}
                <Link
                  to="/subscriptions"
                  onClick={() => setBellOpen(false)}
                  className="text-indigo-300 hover:underline"
                >
                  Manage
                </Link>
              </div>
            </div>

            {inAppList.length > 0 && (
              <div className="space-y-1.5 max-h-40 overflow-y-auto">
                {inAppList.slice(0, 6).map((n) => (
                  <div
                    key={n.id}
                    className={`p-2 rounded border ${
                      n.isRead
                        ? 'bg-slate-900/40 border-slate-800 text-slate-400'
                        : 'bg-slate-900 border-indigo-500/50 text-slate-100'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="font-medium">{n.title}</span>
                      {!n.isRead && (
                        <button
                          type="button"
                          onClick={() => reminderAction.mutate({ action: 'markRead', id: n.id })}
                          className="text-[10px] text-indigo-300 hover:underline shrink-0"
                        >
                          Read
                        </button>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-400 mt-0.5">{n.message}</p>
                  </div>
                ))}
              </div>
            )}

            <div className="pt-1 border-t border-slate-700/70">
              <p className="font-semibold text-slate-300 mb-1.5">
                Due Bills & Subscriptions ({counts.total})
              </p>
              {reminders.length === 0 ? (
                <p className="text-slate-400">No bills or subscriptions due right now.</p>
              ) : (
                <div className="space-y-2 max-h-48 overflow-y-auto">
                  {reminders.map((item) => (
                    <div
                      key={item.id}
                      className="p-2 rounded bg-slate-900/70 border border-slate-700 space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-medium text-white truncate">{item.name}</span>
                        <span className="text-rose-400 font-semibold shrink-0">
                          -{formatCents(item.amountCents, currency)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-[11px] text-slate-400">
                        <span>
                          {item.daysUntilDue < 0
                            ? `Overdue ${Math.abs(item.daysUntilDue)}d`
                            : item.daysUntilDue === 0
                              ? 'Due today'
                              : `Due in ${item.daysUntilDue}d`}
                        </span>
                        <div className="flex items-center gap-2">
                          {!item.isVariableAmount && (
                            <button
                              type="button"
                              onClick={() => reminderAction.mutate({ action: 'pay', id: item.id })}
                              className="inline-flex items-center gap-0.5 text-emerald-400 hover:text-emerald-300"
                            >
                              <CheckCircle2 className="w-3 h-3" />
                              Pay
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => reminderAction.mutate({ action: 'snooze', id: item.id })}
                            className="text-slate-300 hover:text-white"
                          >
                            Snooze
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        <nav className="flex-1 px-3 py-4 space-y-1">
          {NAV_ITEMS.map(({ to, label, icon: Icon }) => (
            <NavLink
              key={to}
              to={to}
              className={({ isActive }) =>
                `flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition ${
                  isActive
                    ? 'bg-indigo-600 text-white'
                    : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                }`
              }
            >
              <Icon className="w-4 h-4" />
              {label}
            </NavLink>
          ))}
        </nav>

        <div className="p-4 border-t border-slate-800">
          <div className="flex items-center justify-between gap-2 mb-3">
            <div className="min-w-0">
              <p className="text-sm font-medium text-white truncate">{user?.name}</p>
              <p className="text-xs text-slate-400 truncate">{user?.email}</p>
            </div>
            <span className="px-2 py-0.5 text-xs font-semibold rounded bg-slate-800 text-indigo-300">
              {user?.currency}
            </span>
          </div>
          <button
            type="button"
            onClick={logout}
            className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-lg text-xs font-medium bg-slate-800 text-slate-200 hover:bg-slate-700"
          >
            <LogOut className="w-4 h-4" />
            Sign out
          </button>
        </div>
      </aside>

      {/* Mobile Header + Drawer */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="md:hidden bg-slate-900 text-white px-4 py-3 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="h-7 w-7 rounded bg-indigo-500 flex items-center justify-center font-bold">
              F
            </div>
            <span className="font-bold">Financy</span>
          </div>
          <button
            type="button"
            onClick={() => setMobileOpen((prev) => !prev)}
            aria-label="Toggle menu"
            className="p-1.5 rounded-lg hover:bg-slate-800"
          >
            {mobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </header>

        {mobileOpen && (
          <div className="md:hidden bg-slate-900 text-slate-100 px-3 pb-4 space-y-1 border-b border-slate-800">
            {NAV_ITEMS.map(({ to, label, icon: Icon }) => (
              <NavLink
                key={to}
                to={to}
                onClick={() => setMobileOpen(false)}
                className={({ isActive }) =>
                  `flex items-center gap-3 px-3 py-2 rounded-lg text-sm font-medium ${
                    isActive ? 'bg-indigo-600 text-white' : 'text-slate-300 hover:bg-slate-800'
                  }`
                }
              >
                <Icon className="w-4 h-4" />
                {label}
              </NavLink>
            ))}
            <button
              type="button"
              onClick={logout}
              className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-sm text-rose-300 hover:bg-slate-800"
            >
              <LogOut className="w-4 h-4" />
              Sign out ({user?.name})
            </button>
          </div>
        )}

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto">
          <Outlet />
        </main>
      </div>
    </div>
  );
}

