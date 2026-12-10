import { useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Archive, Plus, Trash2, Wallet } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import {
  AlertBanner,
  Badge,
  Card,
  LoadingSpinner,
  Modal,
} from '../../components/ui/Primitives.jsx';
import { accountsApi, categoriesApi } from '../../services/api.js';
import { formatCents, getErrorMessage, parseMajorToCents } from '../../utils/format.js';
import { hexColorSchema, signedMoneySchema } from '../../utils/validation.js';
import { useAuth } from '../auth/authContext.js';

const accountFormSchema = z.object({
  name: z.string().trim().min(1, 'Account name is required').max(50, 'Account name is max 50 characters'),
  type: z.enum(['checking', 'savings', 'cash', 'credit']),
  initialBalance: signedMoneySchema('Opening balance').default('0'),
});

const categoryFormSchema = z.object({
  name: z.string().trim().min(1, 'Category name is required').max(40, 'Category name is max 40 characters'),
  type: z.enum(['expense', 'income']),
  color: hexColorSchema,
});

export function AccountsPage() {
  const { user } = useAuth();
  const currency = user?.currency || 'USD';
  const queryClient = useQueryClient();

  const [accModalOpen, setAccModalOpen] = useState(false);
  const [catModalOpen, setCatModalOpen] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const accountsQuery = useQuery({
    queryKey: ['accounts', 'all'],
    queryFn: () => accountsApi.list(true),
  });

  const categoriesQuery = useQuery({
    queryKey: ['categories'],
    queryFn: () => categoriesApi.list(),
  });

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['accounts'] });
    queryClient.invalidateQueries({ queryKey: ['categories'] });
    queryClient.invalidateQueries({ queryKey: ['analytics'] });
  };

  const createAccMutation = useMutation({
    mutationFn: (payload) => accountsApi.create(payload),
    onSuccess: () => {
      invalidate();
      setAccModalOpen(false);
      setErrorMsg('');
    },
    onError: (err) => setErrorMsg(getErrorMessage(err)),
  });

  const toggleArchiveMutation = useMutation({
    mutationFn: ({ id, isArchived }) => accountsApi.update(id, { isArchived }),
    onSuccess: invalidate,
    onError: (err) => setErrorMsg(getErrorMessage(err)),
  });

  const deleteAccMutation = useMutation({
    mutationFn: (id) => accountsApi.remove(id),
    onSuccess: invalidate,
    onError: (err) => setErrorMsg(getErrorMessage(err)),
  });

  const createCatMutation = useMutation({
    mutationFn: (payload) => categoriesApi.create(payload),
    onSuccess: () => {
      invalidate();
      setCatModalOpen(false);
      setErrorMsg('');
    },
    onError: (err) => setErrorMsg(getErrorMessage(err)),
  });

  const deleteCatMutation = useMutation({
    mutationFn: (id) => categoriesApi.remove(id),
    onSuccess: invalidate,
    onError: (err) => setErrorMsg(getErrorMessage(err)),
  });

  const accForm = useForm({
    resolver: zodResolver(accountFormSchema),
    defaultValues: { name: '', type: 'checking', initialBalance: '0' },
  });

  const catForm = useForm({
    resolver: zodResolver(categoryFormSchema),
    defaultValues: { name: '', type: 'expense', color: '#6366f1' },
  });

  const accounts = accountsQuery.data || [];
  const categories = categoriesQuery.data || [];

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Accounts & Categories</h1>
          <p className="text-sm text-slate-500">
            Manage wallets and custom cashflow categories.
          </p>
        </div>

        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => {
              setErrorMsg('');
              catForm.reset({ name: '', type: 'expense', color: '#6366f1' });
              setCatModalOpen(true);
            }}
            className="inline-flex items-center gap-2 px-3.5 py-2 border border-slate-300 bg-white text-slate-700 text-sm font-medium rounded-lg hover:bg-slate-50"
          >
            <Plus className="w-4 h-4" />
            New Category
          </button>
          <button
            type="button"
            onClick={() => {
              setErrorMsg('');
              accForm.reset({ name: '', type: 'checking', initialBalance: '0' });
              setAccModalOpen(true);
            }}
            className="inline-flex items-center gap-2 px-4 py-2 bg-indigo-600 text-white text-sm font-medium rounded-lg hover:bg-indigo-700"
          >
            <Plus className="w-4 h-4" />
            New Account
          </button>
        </div>
      </div>

      <AlertBanner message={errorMsg} />

      {accountsQuery.isLoading ? (
        <LoadingSpinner label="Loading accounts..." />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {accounts.map((acc) => (
            <Card key={acc.id} className={`p-5 ${acc.isArchived ? 'opacity-60' : ''}`}>
              <div className="flex items-start justify-between">
                <div className="flex items-center gap-2">
                  <Wallet className="w-4 h-4 text-indigo-600" />
                  <h2 className="font-semibold text-slate-900">{acc.name}</h2>
                </div>
                <Badge variant={acc.isArchived ? 'neutral' : 'indigo'}>
                  {acc.isArchived ? 'Archived' : acc.type}
                </Badge>
              </div>

              <p className="mt-4 text-2xl font-bold text-slate-900">
                {formatCents(acc.balanceCents, currency)}
              </p>

              <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() =>
                    toggleArchiveMutation.mutate({ id: acc.id, isArchived: !acc.isArchived })
                  }
                  className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-indigo-600 px-2 py-1"
                >
                  <Archive className="w-3.5 h-3.5" />
                  {acc.isArchived ? 'Restore' : 'Archive'}
                </button>
                <button
                  type="button"
                  onClick={() => deleteAccMutation.mutate(acc.id)}
                  className="inline-flex items-center gap-1 text-xs font-medium text-rose-600 hover:text-rose-700 px-2 py-1"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Delete
                </button>
              </div>
            </Card>
          ))}
        </div>
      )}

      {/* Categories List */}
      <Card className="p-6">
        <h2 className="text-base font-semibold text-slate-900 mb-4">Categories</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {categories.map((cat) => (
            <div
              key={cat.id}
              className="flex items-center justify-between border border-slate-200 rounded-lg px-3.5 py-2.5"
            >
              <div className="flex items-center gap-2.5">
                <span className="w-3 h-3 rounded-full" style={{ backgroundColor: cat.color }} />
                <span className="text-sm font-medium text-slate-800">{cat.name}</span>
                <Badge variant={cat.type === 'income' ? 'success' : 'neutral'}>{cat.type}</Badge>
              </div>
              {!cat.isDefault && (
                <button
                  type="button"
                  onClick={() => deleteCatMutation.mutate(cat.id)}
                  aria-label={`Delete ${cat.name}`}
                  className="text-slate-400 hover:text-rose-600 p-1"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              )}
            </div>
          ))}
        </div>
      </Card>

      {/* Account Modal */}
      <Modal
        isOpen={accModalOpen}
        onClose={() => setAccModalOpen(false)}
        title="Create Account"
      >
        <form
          onSubmit={accForm.handleSubmit((v) =>
            createAccMutation.mutate({
              name: v.name,
              type: v.type,
              balanceCents: parseMajorToCents(v.initialBalance),
            })
          )}
          noValidate
          className="space-y-4"
        >
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">Account Name</label>
            <input
              type="text"
              {...accForm.register('name')}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              placeholder="High-Yield Savings"
            />
            {accForm.formState.errors.name && (
              <p className="mt-1 text-xs text-rose-600">{accForm.formState.errors.name.message}</p>
            )}
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">Account Type</label>
            <select
              {...accForm.register('type')}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            >
              <option value="checking">Checking</option>
              <option value="savings">Savings</option>
              <option value="cash">Cash</option>
              <option value="credit">Credit</option>
            </select>
            {accForm.formState.errors.type && (
              <p className="mt-1 text-xs text-rose-600">{accForm.formState.errors.type.message}</p>
            )}
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">
              Opening Balance ({currency})
            </label>
            <input
              type="number"
              step="0.01"
              {...accForm.register('initialBalance')}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            {accForm.formState.errors.initialBalance && (
              <p className="mt-1 text-xs text-rose-600">
                {accForm.formState.errors.initialBalance.message}
              </p>
            )}
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setAccModalOpen(false)}
              className="px-4 py-2 border border-slate-300 rounded-lg text-sm"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-4 py-2 bg-indigo-600 text-white rounded-lg text-sm font-medium"
            >
              Create
            </button>
          </div>
        </form>
      </Modal>

      {/* Category Modal */}
      <Modal
        isOpen={catModalOpen}
        onClose={() => setCatModalOpen(false)}
        title="Create Custom Category"
      >
        <form
          onSubmit={catForm.handleSubmit((v) => createCatMutation.mutate(v))}
          noValidate
          className="space-y-4"
        >
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">Name</label>
            <input
              type="text"
              {...catForm.register('name')}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              placeholder="Travel"
            />
            {catForm.formState.errors.name && (
              <p className="mt-1 text-xs text-rose-600">{catForm.formState.errors.name.message}</p>
            )}
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Type</label>
              <select
                {...catForm.register('type')}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                <option value="expense">Expense</option>
                <option value="income">Income</option>
              </select>
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Color</label>
              <input
                type="color"
                {...catForm.register('color')}
                className="w-full h-10 rounded-lg border border-slate-300 p-1"
              />
              {catForm.formState.errors.color && (
                <p className="mt-1 text-xs text-rose-600">
                  {catForm.formState.errors.color.message}
                </p>
              )}
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setCatModalOpen(false)}
              className="px-4 py-2 border border-slate-300 rounded-lg text-sm"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-4 py-2 bg-indigo-600 text-white rounded-lg text-sm font-medium"
            >
              Create
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

