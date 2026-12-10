import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Check,
  CheckCircle2,
  Eye,
  EyeOff,
  FileSpreadsheet,
  FileText,
  Lock,
  Upload,
  X,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import {
  AlertBanner,
  Badge,
  Card,
  LoadingSpinner,
} from '../../components/ui/Primitives.jsx';
import { accountsApi, categoriesApi, statementsApi } from '../../services/api.js';
import { predictCategoryClient } from '../../utils/categoryPredictor.js';
import { formatCents, getErrorMessage, parseMajorToCents } from '../../utils/format.js';
import { isValidIsoDate, MONEY_DECIMAL_REGEX } from '../../utils/validation.js';
import { useAuth } from '../auth/authContext.js';

export function ImportPage() {
  const { user } = useAuth();
  const currency = user?.currency || 'USD';
  const queryClient = useQueryClient();

  const [selectedAccountId, setSelectedAccountId] = useState('');
  const [selectedFile, setSelectedFile] = useState(null);
  const [pdfPassword, setPdfPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [needsPassword, setNeedsPassword] = useState(false);
  const [parsedMeta, setParsedMeta] = useState(null);
  const [rows, setRows] = useState([]);
  const [errorMsg, setErrorMsg] = useState('');
  const [commitResult, setCommitResult] = useState(null);

  const accountsQuery = useQuery({
    queryKey: ['accounts'],
    queryFn: () => accountsApi.list(false),
  });

  const categoriesQuery = useQuery({
    queryKey: ['categories'],
    queryFn: () => categoriesApi.list(),
  });

  const accounts = useMemo(() => accountsQuery.data || [], [accountsQuery.data]);
  const categories = useMemo(() => categoriesQuery.data || [], [categoriesQuery.data]);
  const activeAccountId = selectedAccountId || accounts[0]?.id || '';

  const parseMutation = useMutation({
    mutationFn: ({ accountId, file, password }) => statementsApi.parse(accountId, file, password),
    onSuccess: (data) => {
      setErrorMsg('');
      setCommitResult(null);
      setNeedsPassword(false);
      setPdfPassword('');
      setParsedMeta({
        accountId: data.accountId,
        fileName: data.fileName,
        fileType: data.fileType,
        summary: data.summary,
      });
      setRows(
        data.entries.map((entry) => ({
          ...entry,
          dateInput: entry.occurredAt.slice(0, 10),
          amountInput: (entry.amountCents / 100).toFixed(2),
          categoryId: entry.suggestedCategoryId,
          categoryTouched: false,
          // Default non-duplicates to accepted, potential duplicates to rejected so user reviews explicitly
          decision: entry.isDuplicate ? 'rejected' : 'accepted',
        }))
      );
    },
    onError: (err) => {
      const code = err?.response?.data?.error?.code;
      if (code === 'PDF_PASSWORD_REQUIRED' || code === 'PDF_PASSWORD_INCORRECT') {
        setNeedsPassword(true);
      }
      setErrorMsg(getErrorMessage(err));
    },
  });

  const commitMutation = useMutation({
    mutationFn: (payload) => statementsApi.commit(payload),
    onSuccess: (data) => {
      setErrorMsg('');
      setCommitResult(data);
      setRows([]);
      setParsedMeta(null);
      setSelectedFile(null);
      queryClient.invalidateQueries({ queryKey: ['transactions'] });
      queryClient.invalidateQueries({ queryKey: ['accounts'] });
      queryClient.invalidateQueries({ queryKey: ['budgets'] });
      queryClient.invalidateQueries({ queryKey: ['analytics'] });
    },
    onError: (err) => setErrorMsg(getErrorMessage(err)),
  });

  const stats = useMemo(() => {
    let accepted = 0;
    let rejected = 0;
    let netCents = 0;

    for (const row of rows) {
      if (row.decision === 'accepted') {
        accepted += 1;
        const cents = Math.max(0, parseMajorToCents(row.amountInput));
        netCents += row.type === 'income' ? cents : -cents;
      } else {
        rejected += 1;
      }
    }

    return { accepted, rejected, netCents };
  }, [rows]);

  function handleParseSubmit(e) {
    e.preventDefault();
    setErrorMsg('');
    if (!activeAccountId) {
      setErrorMsg('Create or select an active account first.');
      return;
    }
    if (!selectedFile) {
      setErrorMsg('Please select a .csv or .pdf bank statement file.');
      return;
    }
    if (needsPassword && !pdfPassword) {
      setErrorMsg('Enter the PDF password to unlock this statement.');
      return;
    }
    parseMutation.mutate({
      accountId: activeAccountId,
      file: selectedFile,
      password: pdfPassword,
    });
  }

  function updateRow(tempId, patch) {
    setRows((prev) =>
      prev.map((row) => {
        if (row.tempId !== tempId) return row;
        const next = { ...row, ...patch };
        if (patch.categoryId !== undefined) {
          next.categoryTouched = true;
        }
        const typeChanged = patch.type && patch.type !== row.type;
        const descChanged = patch.description !== undefined && patch.description !== row.description;
        if (typeChanged || (descChanged && !next.categoryTouched)) {
          if (typeChanged) {
            next.categoryTouched = false;
          }
          const prediction = predictCategoryClient(next.description, next.type, categories);
          next.categoryId = prediction.category?.id || '';
          next.confidence = prediction.confidence;
          next.matchReason = prediction.matchReason;
        }
        return next;
      })
    );
  }

  function bulkDecision(mode) {
    setRows((prev) =>
      prev.map((row) => {
        if (mode === 'accept_all') return { ...row, decision: 'accepted' };
        if (mode === 'reject_all') return { ...row, decision: 'rejected' };
        if (mode === 'accept_new') {
          return { ...row, decision: row.isDuplicate ? 'rejected' : 'accepted' };
        }
        return row;
      })
    );
  }

  function handleCommitAccepted() {
    const acceptedRows = rows.filter((r) => r.decision === 'accepted');
    if (acceptedRows.length === 0) {
      setErrorMsg('Accept at least one entry before importing.');
      return;
    }
    if (acceptedRows.length > 500) {
      setErrorMsg('You can import at most 500 entries at once.');
      return;
    }

    const entries = [];
    for (const row of acceptedRows) {
      const trimmedDesc = (row.description || '').trim() || 'Bank Statement Entry';
      if (trimmedDesc.length > 140) {
        setErrorMsg(`Description for "${trimmedDesc.slice(0, 30)}..." must be 140 characters or fewer.`);
        return;
      }
      if (!isValidIsoDate(row.dateInput || '')) {
        setErrorMsg(`Invalid date for "${trimmedDesc}". Use YYYY-MM-DD.`);
        return;
      }
      const parsedDate = new Date(`${row.dateInput}T12:00:00.000Z`);
      const amountStr = String(row.amountInput ?? '').trim();
      const amountCents = parseMajorToCents(amountStr);
      if (!MONEY_DECIMAL_REGEX.test(amountStr) || amountCents <= 0) {
        setErrorMsg(`Invalid amount for "${trimmedDesc}". Must be > 0 with max 2 decimals.`);
        return;
      }
      if (!row.categoryId) {
        setErrorMsg(`Select a category for "${trimmedDesc}".`);
        return;
      }
      entries.push({
        occurredAt: parsedDate.toISOString(),
        type: row.type,
        amountCents,
        description: trimmedDesc,
        categoryId: row.categoryId,
        notes: 'Imported from bank statement',
        importHash: row.importHash,
      });
    }

    setErrorMsg('');
    commitMutation.mutate({
      accountId: parsedMeta.accountId,
      entries,
    });
  }

  if (accountsQuery.isLoading || categoriesQuery.isLoading) {
    return <LoadingSpinner label="Loading accounts and categories..." />;
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Import Bank Statement</h1>
        <p className="text-sm text-slate-500">
          Upload a CSV or digital PDF statement, review extracted entries, and accept or reject each
          transaction before committing.
        </p>
      </div>

      <AlertBanner message={errorMsg} />

      {commitResult && (
        <Card className="p-5 border-emerald-200 bg-emerald-50">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-3 text-emerald-900">
              <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
              <div>
                <p className="font-semibold text-sm">
                  Successfully imported {commitResult.insertedCount} transaction(s)!
                </p>
                <p className="text-xs text-emerald-700">
                  Net wallet balance adjustment: {commitResult.netDeltaCents >= 0 ? '+' : ''}
                  {formatCents(commitResult.netDeltaCents, currency)}
                </p>
              </div>
            </div>
            <Link
              to="/transactions"
              className="px-4 py-2 bg-emerald-600 text-white text-xs font-semibold rounded-lg hover:bg-emerald-700 text-center"
            >
              View in Ledger
            </Link>
          </div>
        </Card>
      )}

      {/* Step 1: Upload Form */}
      {!parsedMeta && (
        <Card className="p-6">
          <form onSubmit={handleParseSubmit} className="space-y-5">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label
                  htmlFor="import-account"
                  className="block text-sm font-medium text-slate-700 mb-1"
                >
                  Target Account / Wallet
                </label>
                <select
                  id="import-account"
                  value={activeAccountId}
                  onChange={(e) => setSelectedAccountId(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                >
                  {accounts.map((acc) => (
                    <option key={acc.id} value={acc.id}>
                      {acc.name} ({formatCents(acc.balanceCents, currency)})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="statement-file"
                  className="block text-sm font-medium text-slate-700 mb-1"
                >
                  Statement File (.csv or .pdf, max 5MB)
                </label>
                <input
                  id="statement-file"
                  type="file"
                  accept=".csv,.pdf,text/csv,application/pdf"
                  onChange={(e) => {
                    setSelectedFile(e.target.files?.[0] || null);
                    setNeedsPassword(false);
                    setPdfPassword('');
                    setErrorMsg('');
                  }}
                  className="w-full text-sm text-slate-600 file:mr-4 file:py-2 file:px-4 file:rounded-lg file:border-0 file:text-sm file:font-medium file:bg-indigo-50 file:text-indigo-700 hover:file:bg-indigo-100"
                />
              </div>
            </div>

            {(needsPassword || selectedFile?.name?.toLowerCase().endsWith('.pdf')) && (
              <div
                className={`rounded-lg border p-4 ${
                  needsPassword ? 'border-amber-300 bg-amber-50/70' : 'border-slate-200 bg-slate-50'
                }`}
              >
                <label
                  htmlFor="pdf-password"
                  className="flex items-center gap-1.5 text-sm font-medium text-slate-800 mb-1.5"
                >
                  <Lock className="w-4 h-4 text-slate-600" />
                  {needsPassword
                    ? 'PDF Password Required'
                    : 'PDF Password (optional — if statement is encrypted)'}
                </label>
                <div className="relative max-w-sm">
                  <input
                    id="pdf-password"
                    type={showPassword ? 'text' : 'password'}
                    value={pdfPassword}
                    onChange={(e) => setPdfPassword(e.target.value)}
                    placeholder="e.g. DOB / PAN / customer ID"
                    className="w-full rounded-lg border border-slate-300 bg-white pl-3 pr-10 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Hide PDF password' : 'Show PDF password'}
                    className="absolute right-2.5 top-2 text-slate-400 hover:text-slate-600"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
                <p className="mt-1 text-xs text-slate-500">
                  Used only in memory to decrypt your PDF during parsing and never stored.
                </p>
              </div>
            )}

            {selectedFile && (
              <div className="flex items-center gap-2 text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2">
                {selectedFile.name.toLowerCase().endsWith('.pdf') ? (
                  <FileText className="w-4 h-4 text-rose-500" />
                ) : (
                  <FileSpreadsheet className="w-4 h-4 text-emerald-600" />
                )}
                <span className="font-medium">{selectedFile.name}</span>
                <span>({Math.ceil(selectedFile.size / 1024)} KB)</span>
              </div>
            )}

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={parseMutation.isPending}
                className="inline-flex items-center gap-2 px-5 py-2.5 bg-indigo-600 text-white text-sm font-semibold rounded-lg hover:bg-indigo-700 disabled:opacity-60"
              >
                <Upload className="w-4 h-4" />
                {parseMutation.isPending
                  ? 'Extracting entries...'
                  : needsPassword
                    ? 'Unlock & Extract Entries'
                    : 'Extract Statement Entries'}
              </button>
            </div>
          </form>
        </Card>
      )}

      {/* Step 2: Review & Accept / Reject Table */}
      {parsedMeta && (
        <div className="space-y-4">
          <Card className="p-4">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <Badge variant="indigo">
                  {parsedMeta.fileType.toUpperCase()}: {parsedMeta.fileName}
                </Badge>
                <Badge variant="neutral">{rows.length} detected</Badge>
                <Badge variant="success">{stats.accepted} accepted</Badge>
                <Badge variant="danger">{stats.rejected} rejected</Badge>
                {parsedMeta.summary.duplicateCount > 0 && (
                  <Badge variant="warning">
                    {parsedMeta.summary.duplicateCount} possible duplicate(s)
                  </Badge>
                )}
                <span
                  className={`text-xs font-semibold ml-1 ${
                    stats.netCents >= 0 ? 'text-emerald-700' : 'text-rose-700'
                  }`}
                >
                  Accepted Net: {stats.netCents >= 0 ? '+' : ''}
                  {formatCents(stats.netCents, currency)}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => bulkDecision('accept_new')}
                  className="px-3 py-1.5 text-xs font-medium border border-slate-300 rounded-lg hover:bg-slate-50"
                >
                  Accept Non-Duplicates
                </button>
                <button
                  type="button"
                  onClick={() => bulkDecision('accept_all')}
                  className="px-3 py-1.5 text-xs font-medium border border-emerald-300 text-emerald-700 rounded-lg hover:bg-emerald-50"
                >
                  Accept All
                </button>
                <button
                  type="button"
                  onClick={() => bulkDecision('reject_all')}
                  className="px-3 py-1.5 text-xs font-medium border border-rose-300 text-rose-700 rounded-lg hover:bg-rose-50"
                >
                  Reject All
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setParsedMeta(null);
                    setRows([]);
                    setSelectedFile(null);
                    setNeedsPassword(false);
                    setPdfPassword('');
                    setErrorMsg('');
                  }}
                  className="px-3 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900"
                >
                  Change File
                </button>
              </div>
            </div>
          </Card>

          <Card className="overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="px-3 py-3 font-medium">Decision</th>
                    <th className="px-3 py-3 font-medium">Date</th>
                    <th className="px-3 py-3 font-medium">Description</th>
                    <th className="px-3 py-3 font-medium">Type</th>
                    <th className="px-3 py-3 font-medium">Category</th>
                    <th className="px-3 py-3 font-medium text-right">Amount ({currency})</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {rows.map((row) => {
                    const isAccepted = row.decision === 'accepted';
                    const typeCats = categories.filter((c) => c.type === row.type);

                    return (
                      <tr
                        key={row.tempId}
                        className={isAccepted ? 'bg-white' : 'bg-slate-50/80 opacity-65'}
                      >
                        <td className="px-3 py-2.5 whitespace-nowrap">
                          <div className="inline-flex rounded-lg border border-slate-200 p-0.5 bg-slate-100">
                            <button
                              type="button"
                              onClick={() => updateRow(row.tempId, { decision: 'accepted' })}
                              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium transition ${
                                isAccepted
                                  ? 'bg-emerald-600 text-white shadow-sm'
                                  : 'text-slate-600 hover:text-slate-900'
                              }`}
                            >
                              <Check className="w-3.5 h-3.5" />
                              Accept
                            </button>
                            <button
                              type="button"
                              onClick={() => updateRow(row.tempId, { decision: 'rejected' })}
                              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium transition ${
                                !isAccepted
                                  ? 'bg-rose-600 text-white shadow-sm'
                                  : 'text-slate-600 hover:text-slate-900'
                              }`}
                            >
                              <X className="w-3.5 h-3.5" />
                              Reject
                            </button>
                          </div>
                        </td>

                        <td className="px-3 py-2.5">
                          <input
                            type="date"
                            value={row.dateInput}
                            onChange={(e) => updateRow(row.tempId, { dateInput: e.target.value })}
                            className="border border-slate-300 rounded-md px-2 py-1 text-xs"
                          />
                        </td>

                        <td className="px-3 py-2.5 min-w-[220px]">
                          <input
                            type="text"
                            value={row.description}
                            onChange={(e) => updateRow(row.tempId, { description: e.target.value })}
                            className="w-full border border-slate-300 rounded-md px-2 py-1 text-xs"
                          />
                          {row.isDuplicate && (
                            <span className="inline-block mt-1 text-[11px] font-medium text-amber-700">
                              Possible duplicate already in ledger
                            </span>
                          )}
                        </td>

                        <td className="px-3 py-2.5">
                          <select
                            value={row.type}
                            onChange={(e) => updateRow(row.tempId, { type: e.target.value })}
                            className={`border rounded-md px-2 py-1 text-xs font-medium ${
                              row.type === 'income'
                                ? 'border-emerald-300 bg-emerald-50 text-emerald-700'
                                : 'border-rose-300 bg-rose-50 text-rose-700'
                            }`}
                          >
                            <option value="expense" className="text-rose-700 bg-white">
                              Expense
                            </option>
                            <option value="income" className="text-emerald-700 bg-white">
                              Income
                            </option>
                          </select>
                        </td>

                        <td className="px-3 py-2.5">
                          <select
                            value={row.categoryId}
                            onChange={(e) => updateRow(row.tempId, { categoryId: e.target.value })}
                            className={`border rounded-md px-2 py-1 text-xs ${
                              !row.categoryId
                                ? 'border-amber-400 bg-amber-50 text-amber-900'
                                : 'border-slate-300'
                            }`}
                          >
                            <option value="">Select category...</option>
                            {typeCats.map((cat) => (
                              <option key={cat.id} value={cat.id}>
                                {cat.name}
                              </option>
                            ))}
                          </select>
                          {row.matchReason === 'history' && (
                            <span className="block mt-0.5 text-[10px] font-medium text-emerald-700">
                              Learned from history
                            </span>
                          )}
                          {row.confidence === 'low' && (
                            <span className="block mt-0.5 text-[10px] font-medium text-amber-700">
                              {row.categoryId ? 'Fallback — verify' : 'Needs category'}
                            </span>
                          )}
                        </td>

                        <td className="px-3 py-2.5 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            <span
                              className={`text-xs font-semibold ${
                                row.type === 'income' ? 'text-emerald-600' : 'text-rose-600'
                              }`}
                            >
                              {row.type === 'income' ? '+' : '-'}
                            </span>
                            <input
                              type="number"
                              step="0.01"
                              min="0.01"
                              value={row.amountInput}
                              onChange={(e) => updateRow(row.tempId, { amountInput: e.target.value })}
                              className={`w-28 text-right border rounded-md px-2 py-1 text-xs font-semibold ${
                                row.type === 'income'
                                  ? 'border-emerald-300 bg-emerald-50/40 text-emerald-700'
                                  : 'border-rose-300 bg-rose-50/40 text-rose-700'
                              }`}
                            />
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="px-4 py-3 border-t border-slate-200 bg-slate-50 flex items-center justify-between">
              <span className="text-xs text-slate-600">
                Only <strong>{stats.accepted} accepted</strong> row(s) will be saved;{' '}
                {stats.rejected} rejected row(s) will be discarded.
              </span>
              <button
                type="button"
                disabled={stats.accepted === 0 || commitMutation.isPending}
                onClick={handleCommitAccepted}
                className="px-5 py-2 bg-indigo-600 text-white text-sm font-semibold rounded-lg hover:bg-indigo-700 disabled:opacity-50"
              >
                {commitMutation.isPending
                  ? 'Importing...'
                  : `Import ${stats.accepted} Accepted Entry(s)`}
              </button>
            </div>
          </Card>
        </div>
      )}
    </div>
  );
}

