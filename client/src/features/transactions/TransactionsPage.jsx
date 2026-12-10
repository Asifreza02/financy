import { useEffect, useMemo, useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, FileUp, Pencil, Plus, Repeat, Search, Trash2 } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { Link } from 'react-router-dom';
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
  categoriesApi,
  transactionsApi,
} from '../../services/api.js';
import { predictCategoryClient } from '../../utils/categoryPredictor.js';
import {
  formatCents,
  formatDateShort,
  getErrorMessage,
  parseMajorToCents,
} from '../../utils/format.js';
import { isoDateSchema, positiveMoneySchema } from '../../utils/validation.js';
import { useAuth } from '../auth/authContext.js';

const txnFormSchema = z.object({
  type: z.enum(['expense', 'income']),
  accountId: z.string().min(1, 'Select an account'),
  categoryId: z.string().min(1, 'Select a category'),
  amount: positiveMoneySchema('Amount'),
  description: z.string().trim().min(1, 'Description is required').max(140, 'Description is max 140 characters'),
  occurredAt: isoDateSchema,
  isRecurring: z.boolean().default(false),
  recurringInterval: z.enum(['none', 'weekly', 'monthly', 'yearly']).default('none'),
  notes: z.string().max(500, 'Notes are max 500 characters').optional(),
});

export function TransactionsPage() {
  const { user } = useAuth();
  const currency = user?.currency || 'USD';
  const queryClient = useQueryClient();

  const [filters, setFilters] = useState({
    page: 1,
    limit: 15,
    type: '',
    accountId: '',
    categoryId: '',
    search: '',
  });

  const [modalOpen, setModalOpen] = useState(false);
  const [editingTxn, setEditingTxn] = useState(null);
  const [actionError, setActionError] = useState('');
  const [categoryManuallyEdited, setCategoryManuallyEdited] = useState(false);
  const [predictionReason, setPredictionReason] = useState('');

  const queryParams = useMemo(() => {
    const clean = { page: filters.page, limit: filters.limit };
    if (filters.type) clean.type = filters.type;
    if (filters.accountId) clean.accountId = filters.accountId;
    if (filters.categoryId) clean.categoryId = filters.categoryId;
    if (filters.search.trim()) clean.search = filters.search.trim();
    return clean;
  }, [filters]);

  const txnsQuery = useQuery({
    queryKey: ['transactions', queryParams],
    queryFn: () => transactionsApi.list(queryParams),
  });

  const accountsQuery = useQuery({
    queryKey: ['accounts'],
    queryFn: () => accountsApi.list(false),
  });

  const categoriesQuery = useQuery({
    queryKey: ['categories'],
    queryFn: () => categoriesApi.list(),
  });

  const invalidateAll = () => {
    queryClient.invalidateQueries({ queryKey: ['transactions'] });
    queryClient.invalidateQueries({ queryKey: ['accounts'] });
    queryClient.invalidateQueries({ queryKey: ['budgets'] });
    queryClient.invalidateQueries({ queryKey: ['analytics'] });
  };

  const saveMutation = useMutation({
    mutationFn: ({ id, payload }) =>
      id ? transactionsApi.update(id, payload) : transactionsApi.create(payload),
    onSuccess: () => {
      invalidateAll();
      setModalOpen(false);
      setEditingTxn(null);
      setActionError('');
    },
    onError: (err) => setActionError(getErrorMessage(err)),
  });

  const deleteMutation = useMutation({
    mutationFn: (id) => transactionsApi.remove(id),
    onSuccess: invalidateAll,
    onError: (err) => setActionError(getErrorMessage(err)),
  });

  const {
    register,
    handleSubmit,
    watch,
    reset,
    setValue,
    formState: { errors },
  } = useForm({
    resolver: zodResolver(txnFormSchema),
    defaultValues: {
      type: 'expense',
      accountId: '',
      categoryId: '',
      amount: '',
      description: '',
      occurredAt: new Date().toISOString().slice(0, 10),
      isRecurring: false,
      recurringInterval: 'monthly',
      notes: '',
    },
  });

  const selectedType = watch('type');
  const watchedDescription = watch('description');
  const isRecurring = watch('isRecurring');
  const accounts = accountsQuery.data || [];
  const categories = useMemo(() => categoriesQuery.data || [], [categoriesQuery.data]);
  const filteredCategories = categories.filter((c) => c.type === selectedType);

  useEffect(() => {
    if (!modalOpen || editingTxn || categoryManuallyEdited) return undefined;
    const desc = (watchedDescription || '').trim();
    if (desc.length < 2) {
      setPredictionReason('');
      return undefined;
    }

    const localPred = predictCategoryClient(desc, selectedType, categories);
    if (localPred.category?.id && localPred.confidence !== 'low') {
      setValue('categoryId', localPred.category.id, { shouldValidate: true });
      setPredictionReason(localPred.matchReason);
    }

    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const remote = await categoriesApi.predict(desc, selectedType);
        if (cancelled || !remote?.categoryId) return;
        if (remote.confidence !== 'low' || !localPred.category?.id) {
          setValue('categoryId', remote.categoryId, { shouldValidate: true });
          setPredictionReason(remote.matchReason || '');
        }
      } catch {
        // Silent fallback to client-side keyword prediction
      }
    }, 250);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [modalOpen, editingTxn, categoryManuallyEdited, watchedDescription, selectedType, categories, setValue]);

  function openCreateModal() {
    setEditingTxn(null);
    setActionError('');
    setCategoryManuallyEdited(false);
    setPredictionReason('');
    const defaultAcc = accounts[0]?.id || '';
    const defaultCat = categories.find((c) => c.type === 'expense')?.id || '';
    reset({
      type: 'expense',
      accountId: defaultAcc,
      categoryId: defaultCat,
      amount: '',
      description: '',
      occurredAt: new Date().toISOString().slice(0, 10),
      isRecurring: false,
      recurringInterval: 'monthly',
      notes: '',
    });
    setModalOpen(true);
  }

  function openEditModal(txn) {
    setEditingTxn(txn);
    setActionError('');
    setCategoryManuallyEdited(true);
    setPredictionReason('');
    reset({
      type: txn.type,
      accountId: txn.accountId,
      categoryId: txn.categoryId,
      amount: (txn.amountCents / 100).toFixed(2),
      description: txn.description,
      occurredAt: txn.occurredAt.slice(0, 10),
      isRecurring: txn.isRecurring,
      recurringInterval: txn.recurringInterval === 'none' ? 'monthly' : txn.recurringInterval,
      notes: txn.notes || '',
    });
    setModalOpen(true);
  }

  function onSubmit(values) {
    const payload = {
      type: values.type,
      accountId: values.accountId,
      categoryId: values.categoryId,
      amountCents: parseMajorToCents(values.amount),
      description: values.description,
      occurredAt: new Date(`${values.occurredAt}T12:00:00.000Z`).toISOString(),
      isRecurring: values.isRecurring,
      recurringInterval: values.isRecurring ? values.recurringInterval : 'none',
      notes: values.notes || '',
    };
    saveMutation.mutate({ id: editingTxn?.id, payload });
  }

  async function handleExportCsv() {
    try {
      const blob = await transactionsApi.exportCsv({
        type: filters.type || undefined,
        accountId: filters.accountId || undefined,
        categoryId: filters.categoryId || undefined,
        search: filters.search.trim() || undefined,
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'financy-transactions.csv';
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setActionError(getErrorMessage(err));
    }
  }

  const transactions = txnsQuery.data?.data?.transactions || [];
  const meta = txnsQuery.data?.meta || { page: 1, totalPages: 1, total: 0 };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Transaction Ledger</h1>
          <p className="text-sm text-slate-500">
            Every entry updates your wallet balance atomically.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            to="/import"
            className="inline-flex items-center gap-2 px-3.5 py-2 border border-slate-300 bg-white text-slate-700 text-sm font-medium rounded-lg hover:bg-slate-50"
          >
            <FileUp className="w-4 h-4" />
            Import CSV / PDF
          </Link>
          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-2 px-3.5 py-2 border border-slate-300 bg-white text-slate-700 text-sm font-medium rounded-lg hover:bg-slate-50"
          >
            <Download className="w-4 h-4" />
            Export CSV
          </button>
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center gap-2 px-4 py-2 bg-indigo-600 text-white text-sm font-medium rounded-lg hover:bg-indigo-700"
          >
            <Plus className="w-4 h-4" />
            New Transaction
          </button>
        </div>
      </div>

      <AlertBanner message={actionError} />

      {/* Filters */}
      <Card className="p-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
            <input
              type="text"
              placeholder="Search description..."
              value={filters.search}
              onChange={(e) => setFilters((f) => ({ ...f, search: e.target.value, page: 1 }))}
              className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          <select
            value={filters.type}
            onChange={(e) => setFilters((f) => ({ ...f, type: e.target.value, page: 1 }))}
            className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
          >
            <option value="">All types</option>
            <option value="expense">Expenses</option>
            <option value="income">Income</option>
          </select>

          <select
            value={filters.accountId}
            onChange={(e) => setFilters((f) => ({ ...f, accountId: e.target.value, page: 1 }))}
            className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
          >
            <option value="">All accounts</option>
            {accounts.map((acc) => (
              <option key={acc.id} value={acc.id}>
                {acc.name}
              </option>
            ))}
          </select>

          <select
            value={filters.categoryId}
            onChange={(e) => setFilters((f) => ({ ...f, categoryId: e.target.value, page: 1 }))}
            className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
          >
            <option value="">All categories</option>
            {categories.map((cat) => (
              <option key={cat.id} value={cat.id}>
                {cat.name} ({cat.type})
              </option>
            ))}
          </select>
        </div>
      </Card>

      {/* Ledger Table */}
      <Card className="overflow-hidden">
        {txnsQuery.isLoading ? (
          <LoadingSpinner label="Loading transactions..." />
        ) : transactions.length === 0 ? (
          <div className="py-12 text-center text-slate-500 text-sm">
            No transactions match your current filters.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3 font-medium">Date</th>
                  <th className="px-4 py-3 font-medium">Description</th>
                  <th className="px-4 py-3 font-medium">Category</th>
                  <th className="px-4 py-3 font-medium">Account</th>
                  <th className="px-4 py-3 font-medium text-right">Amount</th>
                  <th className="px-4 py-3 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {transactions.map((txn) => (
                  <tr key={txn.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3 text-slate-600 whitespace-nowrap">
                      {formatDateShort(txn.occurredAt)}
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-medium text-slate-900 flex items-center gap-2">
                        <span>{txn.description}</span>
                        {txn.isRecurring && (
                          <Badge variant="indigo">
                            <Repeat className="w-3 h-3 mr-1" />
                            {txn.recurringInterval}
                          </Badge>
                        )}
                      </div>
                      {txn.notes && <p className="text-xs text-slate-500">{txn.notes}</p>}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <span className="inline-flex items-center gap-1.5 text-slate-700">
                        <span
                          className="w-2.5 h-2.5 rounded-full"
                          style={{ backgroundColor: txn.category?.color || '#64748b' }}
                        />
                        {txn.category?.name || '—'}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-slate-600 whitespace-nowrap">
                      {txn.account?.name || '—'}
                    </td>
                    <td
                      className={`px-4 py-3 text-right font-semibold whitespace-nowrap ${
                        txn.type === 'income' ? 'text-emerald-600' : 'text-rose-600'
                      }`}
                    >
                      {txn.type === 'income' ? '+' : '-'}
                      {formatCents(txn.amountCents, currency)}
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => openEditModal(txn)}
                          aria-label={`Edit ${txn.description}`}
                          className="p-1.5 text-slate-500 hover:text-indigo-600 rounded"
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => deleteMutation.mutate(txn.id)}
                          aria-label={`Delete ${txn.description}`}
                          className="p-1.5 text-slate-500 hover:text-rose-600 rounded"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Pagination */}
        <div className="px-4 py-3 border-t border-slate-200 flex items-center justify-between text-xs text-slate-600">
          <span>
            Showing page {meta.page} of {meta.totalPages} ({meta.total} total)
          </span>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={meta.page <= 1}
              onClick={() => setFilters((f) => ({ ...f, page: f.page - 1 }))}
              className="px-3 py-1.5 border border-slate-300 rounded-md disabled:opacity-40"
            >
              Previous
            </button>
            <button
              type="button"
              disabled={meta.page >= meta.totalPages}
              onClick={() => setFilters((f) => ({ ...f, page: f.page + 1 }))}
              className="px-3 py-1.5 border border-slate-300 rounded-md disabled:opacity-40"
            >
              Next
            </button>
          </div>
        </div>
      </Card>

      {/* Add / Edit Modal */}
      <Modal
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editingTxn ? 'Edit Transaction' : 'New Transaction'}
      >
        <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
          <AlertBanner message={actionError} />

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Type</label>
              <select
                {...register('type', {
                  onChange: (e) => {
                    setCategoryManuallyEdited(false);
                    const nextType = e.target.value;
                    const pred = predictCategoryClient(
                      watchedDescription || '',
                      nextType,
                      categories
                    );
                    const fallbackCat = categories.find((c) => c.type === nextType);
                    setValue('categoryId', pred.category?.id || fallbackCat?.id || '');
                    setPredictionReason(pred.confidence !== 'low' ? pred.matchReason : '');
                  },
                })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                <option value="expense">Expense</option>
                <option value="income">Income</option>
              </select>
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">
                Amount ({currency})
              </label>
              <input
                type="number"
                step="0.01"
                min="0.01"
                {...register('amount')}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                placeholder="45.00"
              />
              {errors.amount && (
                <p className="mt-1 text-xs text-rose-600">{errors.amount.message}</p>
              )}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Account</label>
              <select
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
              <label className="block text-sm font-medium text-slate-700 mb-1">Category</label>
              <select
                {...register('categoryId', {
                  onChange: () => {
                    setCategoryManuallyEdited(true);
                    setPredictionReason('');
                  },
                })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                {filteredCategories.map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    {cat.name}
                  </option>
                ))}
              </select>
              {predictionReason && !categoryManuallyEdited && (
                <p className="mt-1 text-[11px] font-medium text-indigo-600">
                  {predictionReason === 'history'
                    ? 'Auto-predicted from your history'
                    : 'Auto-predicted from description'}
                </p>
              )}
              {errors.categoryId && (
                <p className="mt-1 text-xs text-rose-600">{errors.categoryId.message}</p>
              )}
            </div>
          </div>

          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">Description</label>
            <input
              type="text"
              {...register('description')}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              placeholder="Grocery run, Client invoice..."
            />
            {errors.description && (
              <p className="mt-1 text-xs text-rose-600">{errors.description.message}</p>
            )}
          </div>

          <div className="grid grid-cols-2 gap-3 items-end">
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Date</label>
              <input
                type="date"
                {...register('occurredAt')}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
              {errors.occurredAt && (
                <p className="mt-1 text-xs text-rose-600">{errors.occurredAt.message}</p>
              )}
            </div>

            <label className="flex items-center gap-2 py-2 text-sm text-slate-700 cursor-pointer">
              <input type="checkbox" {...register('isRecurring')} className="rounded" />
              Recurring entry
            </label>
          </div>

          {isRecurring && (
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">
                Recurring interval
              </label>
              <select
                {...register('recurringInterval')}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                <option value="weekly">Weekly</option>
                <option value="monthly">Monthly</option>
                <option value="yearly">Yearly</option>
              </select>
            </div>
          )}

          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">Notes (optional)</label>
            <textarea
              rows={2}
              {...register('notes')}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            {errors.notes && (
              <p className="mt-1 text-xs text-rose-600">{errors.notes.message}</p>
            )}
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
              {saveMutation.isPending ? 'Saving...' : 'Save Transaction'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

