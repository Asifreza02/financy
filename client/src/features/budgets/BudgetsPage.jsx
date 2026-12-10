import { useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import {
  AlertBanner,
  Badge,
  Card,
  LoadingSpinner,
  Modal,
} from '../../components/ui/Primitives.jsx';
import { budgetsApi, categoriesApi } from '../../services/api.js';
import {
  formatCents,
  formatMonthLabel,
  getCurrentMonth,
  getErrorMessage,
  parseMajorToCents,
} from '../../utils/format.js';
import { positiveMoneySchema } from '../../utils/validation.js';
import { useAuth } from '../auth/authContext.js';

const budgetFormSchema = z.object({
  categoryId: z.string().min(1, 'Select an expense category'),
  limit: positiveMoneySchema('Monthly limit'),
});

const STATUS_BADGE = {
  HEALTHY: { variant: 'success', label: 'On track', bar: 'bg-emerald-500' },
  WARNING: { variant: 'warning', label: 'Near limit (80%+)', bar: 'bg-amber-500' },
  EXCEEDED: { variant: 'danger', label: 'Exceeded', bar: 'bg-rose-500' },
};

export function BudgetsPage() {
  const { user } = useAuth();
  const currency = user?.currency || 'USD';
  const queryClient = useQueryClient();

  const [month, setMonth] = useState(getCurrentMonth);
  const [modalOpen, setModalOpen] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const budgetsQuery = useQuery({
    queryKey: ['budgets', month],
    queryFn: () => budgetsApi.list(month),
  });

  const categoriesQuery = useQuery({
    queryKey: ['categories', 'expense'],
    queryFn: () => categoriesApi.list('expense'),
  });

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['budgets'] });
    queryClient.invalidateQueries({ queryKey: ['analytics'] });
  };

  const upsertMutation = useMutation({
    mutationFn: (payload) => budgetsApi.upsert(payload),
    onSuccess: () => {
      invalidate();
      setModalOpen(false);
      setErrorMsg('');
    },
    onError: (err) => setErrorMsg(getErrorMessage(err)),
  });

  const deleteMutation = useMutation({
    mutationFn: (id) => budgetsApi.remove(id),
    onSuccess: invalidate,
    onError: (err) => setErrorMsg(getErrorMessage(err)),
  });

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm({
    resolver: zodResolver(budgetFormSchema),
    defaultValues: { categoryId: '', limit: '' },
  });

  const expenseCategories = categoriesQuery.data || [];
  const budgets = budgetsQuery.data?.budgets || [];

  function openModal() {
    setErrorMsg('');
    reset({
      categoryId: expenseCategories[0]?.id || '',
      limit: '',
    });
    setModalOpen(true);
  }

  function onSubmit(values) {
    upsertMutation.mutate({
      categoryId: values.categoryId,
      month,
      limitCents: parseMajorToCents(values.limit),
    });
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Monthly Budget Guardrails</h1>
          <p className="text-sm text-slate-500">
            Set spending ceilings per category and catch overruns early.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <input
            type="month"
            value={month}
            onChange={(e) => setMonth(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
          />
          <button
            type="button"
            onClick={openModal}
            className="inline-flex items-center gap-2 px-4 py-2 bg-indigo-600 text-white text-sm font-medium rounded-lg hover:bg-indigo-700"
          >
            <Plus className="w-4 h-4" />
            Set Budget
          </button>
        </div>
      </div>

      <AlertBanner message={errorMsg} />

      {budgetsQuery.isLoading ? (
        <LoadingSpinner label="Loading budgets..." />
      ) : budgets.length === 0 ? (
        <Card className="p-10 text-center">
          <p className="text-slate-600 text-sm">
            No category budgets configured for {formatMonthLabel(month)} yet.
          </p>
          <button
            type="button"
            onClick={openModal}
            className="mt-4 px-4 py-2 bg-indigo-600 text-white text-sm font-medium rounded-lg hover:bg-indigo-700"
          >
            Create your first budget
          </button>
        </Card>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {budgets.map((budget) => {
            const meta = STATUS_BADGE[budget.status] || STATUS_BADGE.HEALTHY;
            const cappedPct = Math.min(100, budget.utilizationPct);

            return (
              <Card key={budget.id} className="p-5">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <span
                        className="w-3 h-3 rounded-full"
                        style={{ backgroundColor: budget.category?.color || '#6366f1' }}
                      />
                      <h2 className="font-semibold text-slate-900">
                        {budget.category?.name || 'Category'}
                      </h2>
                    </div>
                    <p className="text-xs text-slate-500 mt-1">
                      {formatCents(budget.spentCents, currency)} spent of{' '}
                      {formatCents(budget.limitCents, currency)}
                    </p>
                  </div>

                  <div className="flex items-center gap-2">
                    <Badge variant={meta.variant}>{meta.label}</Badge>
                    <button
                      type="button"
                      onClick={() => deleteMutation.mutate(budget.id)}
                      aria-label="Delete budget"
                      className="p-1 text-slate-400 hover:text-rose-600"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                <div className="mt-4 h-2.5 bg-slate-100 rounded-full overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all ${meta.bar}`}
                    style={{ width: `${cappedPct}%` }}
                  />
                </div>

                <div className="mt-2 flex items-center justify-between text-xs text-slate-600">
                  <span>{budget.utilizationPct}% utilized</span>
                  <span>
                    {budget.remainingCents >= 0
                      ? `${formatCents(budget.remainingCents, currency)} remaining`
                      : `${formatCents(Math.abs(budget.remainingCents), currency)} over budget`}
                  </span>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      <Modal
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        title={`Set Budget for ${formatMonthLabel(month)}`}
      >
        <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
          <AlertBanner message={errorMsg} />

          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">
              Expense Category
            </label>
            <select
              {...register('categoryId')}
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

          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">
              Monthly Limit ({currency})
            </label>
            <input
              type="number"
              step="0.01"
              min="0.01"
              {...register('limit')}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              placeholder="500.00"
            />
            {errors.limit && <p className="mt-1 text-xs text-rose-600">{errors.limit.message}</p>}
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
              disabled={upsertMutation.isPending}
              className="px-4 py-2 bg-indigo-600 text-white rounded-lg text-sm font-medium hover:bg-indigo-700"
            >
              {upsertMutation.isPending ? 'Saving...' : 'Save Budget'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

