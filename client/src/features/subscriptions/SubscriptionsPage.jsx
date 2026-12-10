import { useMemo, useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlarmClock,
  Bell,
  BellOff,
  CalendarClock,
  CheckCircle2,
  CreditCard,
  Pause,
  Pencil,
  Play,
  Plus,
  Receipt,
  Settings,
  SkipForward,
  Trash2,
} from 'lucide-react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import {
  AlertBanner,
  Badge,
  Card,
  LoadingSpinner,
  Modal,
} from '../../components/ui/Primitives.jsx';
import {
  accountsApi,
  authApi,
  categoriesApi,
  notificationsApi,
  subscriptionsApi,
} from '../../services/api.js';
import { predictCategoryClient } from '../../utils/categoryPredictor.js';
import {
  formatCents,
  formatDateShort,
  getErrorMessage,
  parseMajorToCents,
} from '../../utils/format.js';
import {
  getFirstZodError,
  hhmmTimeSchema,
  isoDateSchema,
  notificationPrefsSchema,
  positiveMoneySchema,
} from '../../utils/validation.js';
import { useAuth } from '../auth/authContext.js';

const CADENCE_LABELS = {
  weekly: 'Weekly',
  biweekly: 'Every 2 weeks',
  monthly: 'Monthly',
  quarterly: 'Quarterly',
  yearly: 'Yearly',
};

const REMINDER_OFFSET_OPTIONS = [
  { hours: 24, label: '1 day before' },
  { hours: 12, label: '12 hours before' },
  { hours: 6, label: '6 hours before' },
  { hours: 1, label: '1 hour before' },
];

const TIMEZONE_OPTIONS = [
  'UTC',
  'Asia/Kolkata',
  'America/New_York',
  'America/Los_Angeles',
  'Europe/London',
  'Europe/Berlin',
  'Asia/Singapore',
];

const subFormSchema = z.object({
  kind: z.enum(['subscription', 'bill']),
  name: z.string().trim().min(1, 'Name is required').max(80, 'Name is max 80 characters'),
  vendor: z.string().trim().max(80, 'Vendor is max 80 characters').optional(),
  accountId: z.string().min(1, 'Select an account'),
  categoryId: z.string().min(1, 'Select an expense category'),
  amount: positiveMoneySchema('Amount'),
  isVariableAmount: z.boolean().default(false),
  cadence: z.enum(['weekly', 'biweekly', 'monthly', 'quarterly', 'yearly']),
  nextDueDate: isoDateSchema,
  dueTimeLocal: hhmmTimeSchema.default('09:00'),
  remindDaysBefore: z.coerce.number().int().min(0, 'Min 0 days').max(30, 'Max 30 days'),
  reminderOffsetsHours: z.array(z.number().int()).default([24, 6, 1]),
  reminderEnabled: z.boolean().default(true),
  autoPay: z.boolean().default(false),
  notes: z.string().max(500, 'Notes are max 500 characters').optional(),
});

function getDueBadge(sub) {
  if (sub.status === 'paused') return { variant: 'neutral', text: 'Paused' };
  if (sub.status === 'cancelled') return { variant: 'neutral', text: 'Cancelled' };
  if (sub.dueStatus === 'OVERDUE') {
    const days = Math.abs(sub.daysUntilDue);
    return { variant: 'danger', text: `Overdue ${days}d` };
  }
  if (sub.dueStatus === 'DUE_TODAY') return { variant: 'warning', text: 'Due today' };
  if (sub.dueStatus === 'DUE_SOON') {
    return { variant: 'warning', text: `Due in ${sub.daysUntilDue}d` };
  }
  if (sub.dueStatus === 'SNOOZED') return { variant: 'indigo', text: 'Snoozed' };
  return { variant: 'neutral', text: `Due ${formatDateShort(sub.nextDueDate)}` };
}

export function SubscriptionsPage() {
  const { user, setUser } = useAuth();
  const currency = user?.currency || 'USD';
  const queryClient = useQueryClient();

  const [tab, setTab] = useState('all');
  const [modalOpen, setModalOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [editingSub, setEditingSub] = useState(null);
  const [payTarget, setPayTarget] = useState(null);
  const [payAmountInput, setPayAmountInput] = useState('');
  const [payAccountId, setPayAccountId] = useState('');
  const [categoryTouched, setCategoryTouched] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  const [prefsForm, setPrefsForm] = useState({
    timezone: user?.timezone || 'UTC',
    phoneE164: user?.phoneE164 || '',
    telegramChatId: user?.telegramChatId || '',
    inAppEnabled: user?.notificationPrefs?.inAppEnabled ?? true,
    emailEnabled: user?.notificationPrefs?.emailEnabled ?? true,
    telegramEnabled: user?.notificationPrefs?.telegramEnabled ?? false,
    whatsappEnabled: user?.notificationPrefs?.whatsappEnabled ?? false,
    quietHoursEnabled: user?.notificationPrefs?.quietHours?.enabled ?? false,
    quietStartHour: user?.notificationPrefs?.quietHours?.startHour ?? 22,
    quietEndHour: user?.notificationPrefs?.quietHours?.endHour ?? 7,
  });

  const subsQuery = useQuery({
    queryKey: ['subscriptions', 'list'],
    queryFn: () => subscriptionsApi.list(),
  });

  const remindersQuery = useQuery({
    queryKey: ['subscriptions', 'reminders'],
    queryFn: () => subscriptionsApi.reminders(),
  });

  const accountsQuery = useQuery({
    queryKey: ['accounts'],
    queryFn: () => accountsApi.list(false),
  });

  const categoriesQuery = useQuery({
    queryKey: ['categories', 'expense'],
    queryFn: () => categoriesApi.list('expense'),
  });

  const deliveriesQuery = useQuery({
    queryKey: ['notifications', 'deliveries'],
    queryFn: () => notificationsApi.deliveries(),
    enabled: settingsOpen,
  });

  const invalidateAll = () => {
    queryClient.invalidateQueries({ queryKey: ['subscriptions'] });
    queryClient.invalidateQueries({ queryKey: ['notifications'] });
    queryClient.invalidateQueries({ queryKey: ['transactions'] });
    queryClient.invalidateQueries({ queryKey: ['accounts'] });
    queryClient.invalidateQueries({ queryKey: ['budgets'] });
    queryClient.invalidateQueries({ queryKey: ['analytics'] });
  };

  const savePrefsMutation = useMutation({
    mutationFn: (payload) => authApi.updateMe(payload),
    onSuccess: (data) => {
      if (data?.user && setUser) setUser(data.user);
      setErrorMsg('');
      setSuccessMsg('Notification preferences saved.');
      setSettingsOpen(false);
    },
    onError: (err) => setErrorMsg(getErrorMessage(err)),
  });

  const testChannelMutation = useMutation({
    mutationFn: (channel) => notificationsApi.sendTest(channel),
    onSuccess: (res) => {
      invalidateAll();
      setErrorMsg('');
      setSuccessMsg(`Test reminder sent via ${res.channel}.`);
    },
    onError: (err) => setErrorMsg(getErrorMessage(err)),
  });

  const sweepMutation = useMutation({
    mutationFn: () => notificationsApi.sweep(),
    onSuccess: (res) => {
      invalidateAll();
      setErrorMsg('');
      setSuccessMsg(
        `Reminder sweep checked ${res.scanned} item(s) and dispatched ${res.dispatched} notification(s).`
      );
    },
    onError: (err) => setErrorMsg(getErrorMessage(err)),
  });

  const saveMutation = useMutation({
    mutationFn: ({ id, payload }) =>
      id ? subscriptionsApi.update(id, payload) : subscriptionsApi.create(payload),
    onSuccess: () => {
      invalidateAll();
      setModalOpen(false);
      setEditingSub(null);
      setErrorMsg('');
    },
    onError: (err) => setErrorMsg(getErrorMessage(err)),
  });

  const payMutation = useMutation({
    mutationFn: ({ id, payload }) => subscriptionsApi.pay(id, payload),
    onSuccess: (data) => {
      invalidateAll();
      setPayTarget(null);
      setErrorMsg('');
      setSuccessMsg(
        `Paid "${data.transaction.description}" (${formatCents(data.transaction.amountCents, currency)}) and updated ledger.`
      );
    },
    onError: (err) => setErrorMsg(getErrorMessage(err)),
  });

  const actionMutation = useMutation({
    mutationFn: async ({ action, id, payload }) => {
      if (action === 'skip') return subscriptionsApi.skip(id);
      if (action === 'snooze') return subscriptionsApi.snooze(id, payload?.days || 1);
      if (action === 'dismiss') return subscriptionsApi.dismiss(id);
      if (action === 'toggleStatus') return subscriptionsApi.update(id, payload);
      if (action === 'delete') return subscriptionsApi.remove(id);
      return null;
    },
    onSuccess: () => {
      invalidateAll();
      setErrorMsg('');
    },
    onError: (err) => setErrorMsg(getErrorMessage(err)),
  });

  const {
    register,
    handleSubmit,
    reset,
    setValue,
    watch,
    formState: { errors },
  } = useForm({
    resolver: zodResolver(subFormSchema),
    defaultValues: {
      kind: 'subscription',
      name: '',
      vendor: '',
      accountId: '',
      categoryId: '',
      amount: '',
      isVariableAmount: false,
      cadence: 'monthly',
      nextDueDate: new Date().toISOString().slice(0, 10),
      dueTimeLocal: '09:00',
      remindDaysBefore: 3,
      reminderOffsetsHours: [24, 6, 1],
      reminderEnabled: true,
      autoPay: false,
      notes: '',
    },
  });
  const selectedOffsets = watch('reminderOffsetsHours') || [];

  const accounts = accountsQuery.data || [];
  const expenseCategories = useMemo(() => categoriesQuery.data || [], [categoriesQuery.data]);
  const subscriptions = useMemo(() => subsQuery.data?.subscriptions || [], [subsQuery.data]);
  const summary = subsQuery.data?.summary || {
    activeCount: 0,
    monthlyCommitmentCents: 0,
    yearlyProjectedCents: 0,
    dueNext7DaysCents: 0,
    overdueCount: 0,
    dueSoonCount: 0,
  };
  const activeReminders = remindersQuery.data?.reminders || [];

  const filteredSubs = useMemo(() => {
    return subscriptions.filter((sub) => {
      if (tab === 'subscriptions') return sub.kind === 'subscription' && sub.status === 'active';
      if (tab === 'bills') return sub.kind === 'bill' && sub.status === 'active';
      if (tab === 'inactive') return sub.status !== 'active';
      return sub.status === 'active';
    });
  }, [subscriptions, tab]);

  function openCreateModal() {
    setEditingSub(null);
    setErrorMsg('');
    setCategoryTouched(false);
    const defaultSubCat =
      expenseCategories.find((c) => c.name.toLowerCase() === 'subscriptions')?.id ||
      expenseCategories[0]?.id ||
      '';
    reset({
      kind: 'subscription',
      name: '',
      vendor: '',
      accountId: accounts[0]?.id || '',
      categoryId: defaultSubCat,
      amount: '',
      isVariableAmount: false,
      cadence: 'monthly',
      nextDueDate: new Date().toISOString().slice(0, 10),
      dueTimeLocal: '09:00',
      remindDaysBefore: 3,
      reminderOffsetsHours: [24, 6, 1],
      reminderEnabled: true,
      autoPay: false,
      notes: '',
    });
    setModalOpen(true);
  }

  function openEditModal(sub) {
    setEditingSub(sub);
    setErrorMsg('');
    setCategoryTouched(true);
    reset({
      kind: sub.kind,
      name: sub.name,
      vendor: sub.vendor || '',
      accountId: sub.accountId,
      categoryId: sub.categoryId,
      amount: (sub.amountCents / 100).toFixed(2),
      isVariableAmount: Boolean(sub.isVariableAmount),
      cadence: sub.cadence,
      nextDueDate: sub.nextDueDate.slice(0, 10),
      dueTimeLocal: sub.dueTimeLocal || '09:00',
      remindDaysBefore: sub.remindDaysBefore ?? 3,
      reminderOffsetsHours: sub.reminderOffsetsHours || [24, 6, 1],
      reminderEnabled: Boolean(sub.reminderEnabled),
      autoPay: Boolean(sub.autoPay),
      notes: sub.notes || '',
    });
    setModalOpen(true);
  }

  function toggleOffsetHour(hour) {
    const next = selectedOffsets.includes(hour)
      ? selectedOffsets.filter((h) => h !== hour)
      : [...selectedOffsets, hour].sort((a, b) => b - a);
    setValue('reminderOffsetsHours', next);
  }

  function openSettingsModal() {
    setErrorMsg('');
    setPrefsForm({
      timezone: user?.timezone || 'UTC',
      phoneE164: user?.phoneE164 || '',
      telegramChatId: user?.telegramChatId || '',
      inAppEnabled: user?.notificationPrefs?.inAppEnabled ?? true,
      emailEnabled: user?.notificationPrefs?.emailEnabled ?? true,
      telegramEnabled: user?.notificationPrefs?.telegramEnabled ?? false,
      whatsappEnabled: user?.notificationPrefs?.whatsappEnabled ?? false,
      quietHoursEnabled: user?.notificationPrefs?.quietHours?.enabled ?? false,
      quietStartHour: user?.notificationPrefs?.quietHours?.startHour ?? 22,
      quietEndHour: user?.notificationPrefs?.quietHours?.endHour ?? 7,
    });
    setSettingsOpen(true);
  }

  function handleNameChange(value) {
    if (editingSub || categoryTouched) return;
    const pred = predictCategoryClient(value, 'expense', expenseCategories);
    if (pred.category?.id && pred.confidence !== 'low') {
      setValue('categoryId', pred.category.id);
    }
  }

  function onSubmit(values) {
    setSuccessMsg('');
    const payload = {
      kind: values.kind,
      name: values.name,
      vendor: values.vendor || '',
      accountId: values.accountId,
      categoryId: values.categoryId,
      amountCents: parseMajorToCents(values.amount),
      isVariableAmount: values.isVariableAmount,
      cadence: values.cadence,
      nextDueDate: new Date(`${values.nextDueDate}T12:00:00.000Z`).toISOString(),
      dueTimeLocal: values.dueTimeLocal || '09:00',
      remindDaysBefore: Number(values.remindDaysBefore),
      reminderOffsetsHours: values.reminderOffsetsHours || [24, 6, 1],
      reminderEnabled: values.reminderEnabled,
      autoPay: values.autoPay,
      notes: values.notes || '',
    };
    saveMutation.mutate({ id: editingSub?.id, payload });
  }

  function handlePayClick(sub) {
    setErrorMsg('');
    setSuccessMsg('');
    if (sub.isVariableAmount) {
      setPayTarget(sub);
      setPayAmountInput((sub.amountCents / 100).toFixed(2));
      setPayAccountId(sub.accountId);
      return;
    }
    payMutation.mutate({ id: sub.id, payload: {} });
  }

  function submitVariablePay(e) {
    e.preventDefault();
    if (!payTarget) return;
    const amountCheck = positiveMoneySchema('Actual amount').safeParse(String(payAmountInput ?? ''));
    if (!amountCheck.success) {
      setErrorMsg(getFirstZodError(amountCheck));
      return;
    }
    const targetAccountId = payAccountId || payTarget.accountId;
    if (!targetAccountId) {
      setErrorMsg('Select a payment account');
      return;
    }
    setErrorMsg('');
    payMutation.mutate({
      id: payTarget.id,
      payload: {
        amountCents: parseMajorToCents(amountCheck.data),
        accountId: targetAccountId,
      },
    });
  }

  function handleSavePrefs() {
    const parsed = notificationPrefsSchema.safeParse({
      ...prefsForm,
      quietStartHour: prefsForm.quietHoursEnabled ? prefsForm.quietStartHour : 22,
      quietEndHour: prefsForm.quietHoursEnabled ? prefsForm.quietEndHour : 7,
    });
    if (!parsed.success) {
      setErrorMsg(getFirstZodError(parsed));
      return;
    }
    setErrorMsg('');
    const clean = parsed.data;
    savePrefsMutation.mutate({
      timezone: clean.timezone,
      phoneE164: clean.phoneE164,
      telegramChatId: clean.telegramChatId,
      notificationPrefs: {
        inAppEnabled: clean.inAppEnabled,
        emailEnabled: clean.emailEnabled,
        telegramEnabled: clean.telegramEnabled,
        whatsappEnabled: clean.whatsappEnabled,
        quietHours: {
          enabled: prefsForm.quietHoursEnabled,
          startHour: clean.quietStartHour,
          endHour: clean.quietEndHour,
        },
      },
    });
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Subscriptions & Bills</h1>
          <p className="text-sm text-slate-500">
            Track recurring commitments, receive due reminders, and post payments to your ledger.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={openSettingsModal}
            className="inline-flex items-center gap-2 px-3.5 py-2 border border-slate-300 bg-white text-slate-700 text-sm font-medium rounded-lg hover:bg-slate-50"
          >
            <Settings className="w-4 h-4" />
            Notification Settings
          </button>
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center gap-2 px-4 py-2 bg-indigo-600 text-white text-sm font-medium rounded-lg hover:bg-indigo-700"
          >
            <Plus className="w-4 h-4" />
            Add Subscription / Bill
          </button>
        </div>
      </div>

      <AlertBanner message={errorMsg} />
      <AlertBanner message={successMsg} variant="success" />

      {/* KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card className="p-5">
          <div className="flex items-center justify-between text-slate-500 text-xs font-medium uppercase">
            <span>Monthly Commitment</span>
            <CalendarClock className="w-4 h-4 text-indigo-600" />
          </div>
          <p className="mt-2 text-2xl font-bold text-rose-600">
            {formatCents(summary.monthlyCommitmentCents, currency)}
          </p>
          <p className="mt-1 text-xs text-slate-500">{summary.activeCount} active item(s)</p>
        </Card>

        <Card className="p-5">
          <div className="flex items-center justify-between text-slate-500 text-xs font-medium uppercase">
            <span>Annualized Cost</span>
            <CreditCard className="w-4 h-4 text-slate-600" />
          </div>
          <p className="mt-2 text-2xl font-bold text-slate-900">
            {formatCents(summary.yearlyProjectedCents, currency)}
          </p>
          <p className="mt-1 text-xs text-slate-500">Projected 12-month burn</p>
        </Card>

        <Card className="p-5">
          <div className="flex items-center justify-between text-slate-500 text-xs font-medium uppercase">
            <span>Due Next 7 Days</span>
            <Receipt className="w-4 h-4 text-amber-600" />
          </div>
          <p className="mt-2 text-2xl font-bold text-slate-900">
            {formatCents(summary.dueNext7DaysCents, currency)}
          </p>
          <p className="mt-1 text-xs text-slate-500">Includes overdue balances</p>
        </Card>

        <Card className="p-5">
          <div className="flex items-center justify-between text-slate-500 text-xs font-medium uppercase">
            <span>Active Reminders</span>
            <Bell className="w-4 h-4 text-rose-600" />
          </div>
          <p className="mt-2 text-2xl font-bold text-slate-900">{activeReminders.length}</p>
          <p className="mt-1 text-xs text-slate-500">
            {summary.overdueCount} overdue · {summary.dueSoonCount} due soon
          </p>
        </Card>
      </div>

      {/* Active Reminders Strip */}
      {activeReminders.length > 0 && (
        <Card className="p-4 border-amber-200 bg-amber-50/60 space-y-3">
          <div className="flex items-center gap-2 text-amber-900 font-semibold text-sm">
            <Bell className="w-4 h-4 text-amber-600" />
            <span>Upcoming & Due Reminders ({activeReminders.length})</span>
          </div>
          <div className="space-y-2">
            {activeReminders.map((item) => {
              const due = getDueBadge(item);
              return (
                <div
                  key={item.id}
                  className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-white border border-amber-200 rounded-lg px-3.5 py-2.5"
                >
                  <div className="flex flex-wrap items-center gap-2 text-sm">
                    <span className="font-semibold text-slate-900">{item.name}</span>
                    <Badge variant={due.variant}>{due.text}</Badge>
                    <span className="font-semibold text-rose-600">
                      -{formatCents(item.amountCents, currency)}
                    </span>
                    <span className="text-xs text-slate-500">({item.account?.name})</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handlePayClick(item)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 bg-emerald-600 text-white text-xs font-medium rounded-md hover:bg-emerald-700"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Mark Paid
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        actionMutation.mutate({
                          action: 'snooze',
                          id: item.id,
                          payload: { days: 1 },
                        })
                      }
                      className="inline-flex items-center gap-1 px-2.5 py-1 border border-slate-300 bg-white text-slate-700 text-xs font-medium rounded-md hover:bg-slate-50"
                    >
                      <AlarmClock className="w-3.5 h-3.5" />
                      Snooze 1d
                    </button>
                    <button
                      type="button"
                      onClick={() => actionMutation.mutate({ action: 'dismiss', id: item.id })}
                      className="px-2 py-1 text-xs text-slate-500 hover:text-slate-800"
                    >
                      Dismiss
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </Card>
      )}

      {/* Filter Tabs */}
      <div className="flex flex-wrap gap-2">
        {[
          { key: 'all', label: 'All Active' },
          { key: 'subscriptions', label: 'Subscriptions' },
          { key: 'bills', label: 'Bills' },
          { key: 'inactive', label: 'Paused / Cancelled' },
        ].map((item) => (
          <button
            key={item.key}
            type="button"
            onClick={() => setTab(item.key)}
            className={`px-3.5 py-1.5 rounded-lg text-sm font-medium border transition ${
              tab === item.key
                ? 'bg-indigo-600 text-white border-indigo-600'
                : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {/* Subscriptions & Bills List */}
      {subsQuery.isLoading ? (
        <LoadingSpinner label="Loading subscriptions and bills..." />
      ) : filteredSubs.length === 0 ? (
        <Card className="p-10 text-center">
          <p className="text-slate-600 text-sm">No subscriptions or bills in this view yet.</p>
          <button
            type="button"
            onClick={openCreateModal}
            className="mt-4 px-4 py-2 bg-indigo-600 text-white text-sm font-medium rounded-lg hover:bg-indigo-700"
          >
            Add your first subscription or bill
          </button>
        </Card>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filteredSubs.map((sub) => {
            const due = getDueBadge(sub);
            return (
              <Card key={sub.id} className="p-5 flex flex-col justify-between gap-4">
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className="w-2.5 h-2.5 rounded-full"
                          style={{ backgroundColor: sub.category?.color || '#6366f1' }}
                        />
                        <h2 className="font-semibold text-slate-900">{sub.name}</h2>
                        <Badge variant={sub.kind === 'bill' ? 'indigo' : 'neutral'}>
                          {sub.kind === 'bill' ? 'Bill' : 'Subscription'}
                        </Badge>
                        {sub.autoPay && <Badge variant="success">Auto-pay</Badge>}
                      </div>
                      <p className="text-xs text-slate-500 mt-1">
                        {sub.category?.name || 'Expense'} · {sub.account?.name || 'Account'} ·{' '}
                        {CADENCE_LABELS[sub.cadence] || sub.cadence}
                      </p>
                    </div>

                    <div className="text-right shrink-0">
                      <p className="text-lg font-bold text-rose-600">
                        -{formatCents(sub.amountCents, currency)}
                      </p>
                      {sub.cadence !== 'monthly' && (
                        <p className="text-[11px] text-slate-500">
                          {formatCents(sub.monthlyEquivalentCents, currency)}/mo eq.
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-slate-600">
                    <Badge variant={due.variant}>{due.text}</Badge>
                    <span>
                      Next: {formatDateShort(sub.nextDueDate)} ({sub.dueTimeLocal || '09:00'})
                    </span>
                    <span className="inline-flex items-center gap-1 text-slate-500">
                      {sub.reminderEnabled ? (
                        <>
                          <Bell className="w-3.5 h-3.5 text-indigo-500" />
                          {(sub.reminderOffsetsHours || [24, 6, 1]).map((h) => `${h}h`).join(' · ')}
                        </>
                      ) : (
                        <>
                          <BellOff className="w-3.5 h-3.5 text-slate-400" />
                          Muted
                        </>
                      )}
                    </span>
                    {sub.isVariableAmount && <Badge variant="neutral">Variable amount</Badge>}
                  </div>
                </div>

                <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    {sub.status !== 'cancelled' && (
                      <>
                        <button
                          type="button"
                          onClick={() => handlePayClick(sub)}
                          disabled={payMutation.isPending}
                          className="inline-flex items-center gap-1 px-3 py-1.5 bg-emerald-600 text-white text-xs font-semibold rounded-lg hover:bg-emerald-700"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Mark Paid
                        </button>
                        <button
                          type="button"
                          onClick={() => actionMutation.mutate({ action: 'skip', id: sub.id })}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-slate-300 text-slate-700 text-xs font-medium rounded-lg hover:bg-slate-50"
                        >
                          <SkipForward className="w-3.5 h-3.5" />
                          Skip
                        </button>
                      </>
                    )}
                  </div>

                  <div className="flex items-center gap-1">
                    {sub.status !== 'cancelled' && (
                      <button
                        type="button"
                        onClick={() =>
                          actionMutation.mutate({
                            action: 'toggleStatus',
                            id: sub.id,
                            payload: { status: sub.status === 'active' ? 'paused' : 'active' },
                          })
                        }
                        aria-label={sub.status === 'active' ? `Pause ${sub.name}` : `Resume ${sub.name}`}
                        className="p-1.5 text-slate-500 hover:text-indigo-600 rounded"
                      >
                        {sub.status === 'active' ? (
                          <Pause className="w-4 h-4" />
                        ) : (
                          <Play className="w-4 h-4" />
                        )}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => openEditModal(sub)}
                      aria-label={`Edit ${sub.name}`}
                      className="p-1.5 text-slate-500 hover:text-indigo-600 rounded"
                    >
                      <Pencil className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => actionMutation.mutate({ action: 'delete', id: sub.id })}
                      aria-label={`Delete ${sub.name}`}
                      className="p-1.5 text-slate-500 hover:text-rose-600 rounded"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {/* Add / Edit Subscription or Bill Modal */}
      <Modal
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editingSub ? 'Edit Subscription / Bill' : 'Add Subscription or Bill'}
      >
        <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
          <AlertBanner message={errorMsg} />

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="sub-kind" className="block text-sm font-medium text-slate-700 mb-1">
                Kind
              </label>
              <select
                id="sub-kind"
                {...register('kind')}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                <option value="subscription">Subscription</option>
                <option value="bill">Bill</option>
              </select>
            </div>
            <div>
              <label htmlFor="sub-cadence" className="block text-sm font-medium text-slate-700 mb-1">
                Billing Cadence
              </label>
              <select
                id="sub-cadence"
                {...register('cadence')}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                <option value="weekly">Weekly</option>
                <option value="biweekly">Every 2 Weeks</option>
                <option value="monthly">Monthly</option>
                <option value="quarterly">Quarterly</option>
                <option value="yearly">Yearly</option>
              </select>
            </div>
          </div>

          <div>
            <label htmlFor="sub-name" className="block text-sm font-medium text-slate-700 mb-1">
              Name
            </label>
            <input
              id="sub-name"
              type="text"
              {...register('name', {
                onChange: (e) => handleNameChange(e.target.value),
              })}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              placeholder="Netflix, BESCOM Electricity, Rent..."
            />
            {errors.name && <p className="mt-1 text-xs text-rose-600">{errors.name.message}</p>}
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div>
              <label htmlFor="sub-amount" className="block text-sm font-medium text-slate-700 mb-1">
                Amount ({currency})
              </label>
              <input
                id="sub-amount"
                type="number"
                step="0.01"
                min="0.01"
                {...register('amount')}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                placeholder="15.99"
              />
              {errors.amount && (
                <p className="mt-1 text-xs text-rose-600">{errors.amount.message}</p>
              )}
            </div>

            <div>
              <label htmlFor="sub-due" className="block text-sm font-medium text-slate-700 mb-1">
                Next Due Date
              </label>
              <input
                id="sub-due"
                type="date"
                {...register('nextDueDate')}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
              {errors.nextDueDate && (
                <p className="mt-1 text-xs text-rose-600">{errors.nextDueDate.message}</p>
              )}
            </div>

            <div>
              <label
                htmlFor="sub-due-time"
                className="block text-sm font-medium text-slate-700 mb-1"
              >
                Due Time
              </label>
              <input
                id="sub-due-time"
                type="time"
                {...register('dueTimeLocal')}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
              {errors.dueTimeLocal && (
                <p className="mt-1 text-xs text-rose-600">{errors.dueTimeLocal.message}</p>
              )}
            </div>
          </div>

          <div>
            <span className="block text-sm font-medium text-slate-700 mb-1.5">
              Reminder Alerts Before Payment
            </span>
            <div className="flex flex-wrap gap-2">
              {REMINDER_OFFSET_OPTIONS.map((opt) => {
                const active = selectedOffsets.includes(opt.hours);
                return (
                  <button
                    key={opt.hours}
                    type="button"
                    onClick={() => toggleOffsetHour(opt.hours)}
                    className={`px-3 py-1 rounded-full text-xs font-medium border transition ${
                      active
                        ? 'bg-indigo-600 text-white border-indigo-600'
                        : 'bg-white text-slate-600 border-slate-300 hover:bg-slate-50'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="sub-account" className="block text-sm font-medium text-slate-700 mb-1">
                Payment Account
              </label>
              <select
                id="sub-account"
                {...register('accountId')}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                {accounts.map((acc) => (
                  <option key={acc.id} value={acc.id}>
                    {acc.name}
                  </option>
                ))}
              </select>
              {errors.accountId && (
                <p className="mt-1 text-xs text-rose-600">{errors.accountId.message}</p>
              )}
            </div>

            <div>
              <label
                htmlFor="sub-category"
                className="block text-sm font-medium text-slate-700 mb-1"
              >
                Category
              </label>
              <select
                id="sub-category"
                {...register('categoryId', {
                  onChange: () => setCategoryTouched(true),
                })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                {expenseCategories.map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    {cat.name}
                  </option>
                ))}
              </select>
              {errors.categoryId && (
                <p className="mt-1 text-xs text-rose-600">{errors.categoryId.message}</p>
              )}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 items-center">
            <div>
              <label htmlFor="sub-remind" className="block text-sm font-medium text-slate-700 mb-1">
                Remind Days Before
              </label>
              <input
                id="sub-remind"
                type="number"
                min="0"
                max="30"
                {...register('remindDaysBefore')}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
              {errors.remindDaysBefore && (
                <p className="mt-1 text-xs text-rose-600">{errors.remindDaysBefore.message}</p>
              )}
            </div>

            <div className="space-y-1.5 pt-5 text-xs text-slate-700">
              <label className="flex items-center gap-2 cursor-pointer">
                <input type="checkbox" {...register('reminderEnabled')} className="rounded" />
                Enable due reminders
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input type="checkbox" {...register('isVariableAmount')} className="rounded" />
                Variable bill amount
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input type="checkbox" {...register('autoPay')} className="rounded" />
                Auto-pay enabled at bank
              </label>
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="px-4 py-2 border border-slate-300 rounded-lg text-sm font-medium"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saveMutation.isPending}
              className="px-4 py-2 bg-indigo-600 text-white rounded-lg text-sm font-medium hover:bg-indigo-700 disabled:opacity-60"
            >
              {saveMutation.isPending ? 'Saving...' : 'Save Item'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Notification Settings & Delivery Audit Modal */}
      <Modal
        isOpen={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        title="Notification Channels & Reminder Settings"
      >
        <div className="space-y-4">
          <AlertBanner message={errorMsg} />

          <div>
            <label htmlFor="pref-tz" className="block text-sm font-medium text-slate-700 mb-1">
              Timezone
            </label>
            <select
              id="pref-tz"
              value={prefsForm.timezone}
              onChange={(e) => setPrefsForm((p) => ({ ...p, timezone: e.target.value }))}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            >
              {TIMEZONE_OPTIONS.map((tz) => (
                <option key={tz} value={tz}>
                  {tz}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-2 rounded-lg border border-slate-200 p-3 text-sm">
            <p className="font-medium text-slate-800">Active Channels (Free Tier)</p>
            <label className="flex items-center justify-between cursor-pointer">
              <span>In-App Bell Notifications</span>
              <input
                type="checkbox"
                checked={prefsForm.inAppEnabled}
                onChange={(e) => setPrefsForm((p) => ({ ...p, inAppEnabled: e.target.checked }))}
              />
            </label>
            <label className="flex items-center justify-between cursor-pointer">
              <span>Email Reminders ({user?.email})</span>
              <input
                type="checkbox"
                checked={prefsForm.emailEnabled}
                onChange={(e) => setPrefsForm((p) => ({ ...p, emailEnabled: e.target.checked }))}
              />
            </label>
            <label className="flex items-center justify-between cursor-pointer">
              <span>Telegram Bot (100% Free, No Meta Approval)</span>
              <input
                type="checkbox"
                checked={prefsForm.telegramEnabled}
                onChange={(e) =>
                  setPrefsForm((p) => ({ ...p, telegramEnabled: e.target.checked }))
                }
              />
            </label>
            {prefsForm.telegramEnabled && (
              <input
                type="text"
                placeholder="Telegram Chat ID (from @userinfobot)"
                value={prefsForm.telegramChatId}
                onChange={(e) => setPrefsForm((p) => ({ ...p, telegramChatId: e.target.value }))}
                className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
              />
            )}
            <label className="flex items-center justify-between cursor-pointer">
              <span>WhatsApp (Meta Cloud Free Tier)</span>
              <input
                type="checkbox"
                checked={prefsForm.whatsappEnabled}
                onChange={(e) =>
                  setPrefsForm((p) => ({ ...p, whatsappEnabled: e.target.checked }))
                }
              />
            </label>
            {prefsForm.whatsappEnabled && (
              <input
                type="text"
                placeholder="WhatsApp Phone E.164 (e.g. +919876543210)"
                value={prefsForm.phoneE164}
                onChange={(e) => setPrefsForm((p) => ({ ...p, phoneE164: e.target.value }))}
                className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
              />
            )}
          </div>

          <div className="rounded-lg border border-slate-200 p-3 text-xs space-y-2">
            <label className="flex items-center justify-between font-medium text-slate-800 cursor-pointer">
              <span>Quiet Hours (defer 12h/24h reminders overnight; 1h/6h still alert)</span>
              <input
                type="checkbox"
                checked={prefsForm.quietHoursEnabled}
                onChange={(e) =>
                  setPrefsForm((p) => ({ ...p, quietHoursEnabled: e.target.checked }))
                }
              />
            </label>
            {prefsForm.quietHoursEnabled && (
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <span className="text-slate-500">Start Hour (0-23)</span>
                  <input
                    type="number"
                    min="0"
                    max="23"
                    value={prefsForm.quietStartHour}
                    onChange={(e) =>
                      setPrefsForm((p) => ({ ...p, quietStartHour: Number(e.target.value) }))
                    }
                    className="w-full border border-slate-300 rounded px-2 py-1 mt-0.5"
                  />
                </div>
                <div>
                  <span className="text-slate-500">End Hour (0-23)</span>
                  <input
                    type="number"
                    min="0"
                    max="23"
                    value={prefsForm.quietEndHour}
                    onChange={(e) =>
                      setPrefsForm((p) => ({ ...p, quietEndHour: Number(e.target.value) }))
                    }
                    className="w-full border border-slate-300 rounded px-2 py-1 mt-0.5"
                  />
                </div>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => testChannelMutation.mutate('in_app')}
                className="px-2.5 py-1 text-xs border border-slate-300 rounded-md hover:bg-slate-50"
              >
                Test In-App
              </button>
              <button
                type="button"
                onClick={() => testChannelMutation.mutate('email')}
                className="px-2.5 py-1 text-xs border border-slate-300 rounded-md hover:bg-slate-50"
              >
                Test Email
              </button>
              <button
                type="button"
                onClick={() => sweepMutation.mutate()}
                className="px-2.5 py-1 text-xs border border-indigo-300 text-indigo-700 rounded-md hover:bg-indigo-50"
              >
                Run Check Now
              </button>
            </div>
            <button
              type="button"
              disabled={savePrefsMutation.isPending}
              onClick={handleSavePrefs}
              className="px-4 py-2 bg-indigo-600 text-white text-sm font-medium rounded-lg hover:bg-indigo-700"
            >
              {savePrefsMutation.isPending ? 'Saving...' : 'Save Settings'}
            </button>
          </div>

          {deliveriesQuery.data?.length > 0 && (
            <div className="border-t border-slate-200 pt-3">
              <p className="text-xs font-semibold text-slate-700 mb-1.5">Recent Delivery Log</p>
              <div className="max-h-36 overflow-y-auto space-y-1 text-xs">
                {deliveriesQuery.data.slice(0, 8).map((d) => (
                  <div
                    key={d.id}
                    className="flex items-center justify-between px-2 py-1 rounded bg-slate-50 border border-slate-200"
                  >
                    <span className="truncate">
                      {d.subscription?.name || 'Reminder'} · {d.offsetHours}h · {d.channel}
                    </span>
                    <Badge
                      variant={
                        d.status === 'sent'
                          ? 'success'
                          : d.status === 'failed'
                            ? 'danger'
                            : 'neutral'
                      }
                    >
                      {d.status}
                    </Badge>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </Modal>

      {/* Variable Bill Pay Confirmation Modal */}
      <Modal
        isOpen={Boolean(payTarget)}
        onClose={() => setPayTarget(null)}
        title={`Confirm Payment: ${payTarget?.name || ''}`}
      >
        <form onSubmit={submitVariablePay} noValidate className="space-y-4">
          <AlertBanner message={errorMsg} />
          <p className="text-xs text-slate-500">
            Confirm the actual billed amount to record an expense transaction and advance the next
            due date.
          </p>
          <div>
            <label htmlFor="pay-amount" className="block text-sm font-medium text-slate-700 mb-1">
              Actual Amount ({currency})
            </label>
            <input
              id="pay-amount"
              type="number"
              step="0.01"
              min="0.01"
              value={payAmountInput}
              onChange={(e) => setPayAmountInput(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label htmlFor="pay-account" className="block text-sm font-medium text-slate-700 mb-1">
              Account
            </label>
            <select
              id="pay-account"
              value={payAccountId}
              onChange={(e) => setPayAccountId(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            >
              {accounts.map((acc) => (
                <option key={acc.id} value={acc.id}>
                  {acc.name}
                </option>
              ))}
            </select>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setPayTarget(null)}
              className="px-4 py-2 border border-slate-300 rounded-lg text-sm"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={payMutation.isPending}
              className="px-4 py-2 bg-emerald-600 text-white rounded-lg text-sm font-medium hover:bg-emerald-700"
            >
              {payMutation.isPending ? 'Recording...' : 'Confirm & Pay'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
