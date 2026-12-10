import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  Check,
  MapPin,
  MessageSquare,
  Plane,
  Plus,
  Send,
  Trash2,
  UserPlus,
  Wallet,
} from 'lucide-react';
import { Link, useParams } from 'react-router-dom';
import {
  AlertBanner,
  Badge,
  Card,
  LoadingSpinner,
  Modal,
} from '../../components/ui/Primitives.jsx';
import { accountsApi, groupsApi, usersApi } from '../../services/api.js';
import { getAccessToken } from '../../services/apiClient.js';
import {
  formatCents,
  formatDateShort,
  getErrorMessage,
  parseMajorToCents,
} from '../../utils/format.js';
import {
  getFirstZodError,
  memberIdentifierSchema,
  nonNegativeMoneySchema,
  positiveMoneySchema,
  validateSplitParticipants,
} from '../../utils/validation.js';

export function GroupDetailPage() {
  const { id: groupId } = useParams();
  const queryClient = useQueryClient();

  const [tab, setTab] = useState('splits');
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  // Member invite state
  const [memberIdentifier, setMemberIdentifier] = useState('');
  const [lookupResult, setLookupResult] = useState(null);

  // Split bill modal state
  const [expenseModalOpen, setExpenseModalOpen] = useState(false);
  const [expTitle, setExpTitle] = useState('');
  const [expAmount, setExpAmount] = useState('');
  const [expPaidBy, setExpPaidBy] = useState('');
  const [expMethod, setExpMethod] = useState('equal');
  const [expSelectedKeys, setExpSelectedKeys] = useState([]);
  const [expCustomValues, setExpCustomValues] = useState({});

  // Settle modal state
  const [settleTarget, setSettleTarget] = useState(null);
  const [settleAmount, setSettleAmount] = useState('');
  const [syncLedger, setSyncLedger] = useState(false);
  const [syncAccountId, setSyncAccountId] = useState('');

  // Confirm settlement modal
  const [confirmTarget, setConfirmTarget] = useState(null);
  const [confirmSyncLedger, setConfirmSyncLedger] = useState(false);
  const [confirmAccountId, setConfirmAccountId] = useState('');

  // Expense inline comments
  const [openCommentsExpId, setOpenCommentsExpId] = useState(null);
  const [commentText, setCommentText] = useState('');

  // Group chat
  const [chatText, setChatText] = useState('');

  // Trip planner item
  const [tripDay, setTripDay] = useState(1);
  const [tripTitle, setTripTitle] = useState('');
  const [tripType, setTripType] = useState('activity');
  const [tripLocation, setTripLocation] = useState('');
  const [tripEstAmount, setTripEstAmount] = useState('');

  const detailsQuery = useQuery({
    queryKey: ['groups', groupId],
    queryFn: () => groupsApi.details(groupId),
  });

  const chatQuery = useQuery({
    queryKey: ['groups', groupId, 'messages', 'group'],
    queryFn: () => groupsApi.listMessages(groupId, { targetType: 'group', limit: 60 }),
  });

  const expenseCommentsQuery = useQuery({
    queryKey: ['groups', groupId, 'messages', 'expense', openCommentsExpId],
    queryFn: () =>
      groupsApi.listMessages(groupId, {
        targetType: 'expense',
        targetId: openCommentsExpId,
        limit: 50,
      }),
    enabled: Boolean(openCommentsExpId),
  });

  const accountsQuery = useQuery({
    queryKey: ['accounts'],
    queryFn: () => accountsApi.list(false),
  });

  // Live SSE stream via fetch with Bearer token (keeps JWT out of URLs)
  useEffect(() => {
    const token = getAccessToken();
    if (!token || !groupId) return undefined;
    const controller = new AbortController();
    const baseUrl = import.meta.env.VITE_API_BASE_URL || '/api/v1';

    (async () => {
      try {
        const res = await fetch(`${baseUrl}/groups/${groupId}/stream`, {
          headers: { Authorization: `Bearer ${token}` },
          signal: controller.signal,
        });
        if (!res.ok || !res.body) return;
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        while (!controller.signal.aborted) {
          const { done, value } = await reader.read();
          if (done) break;
          const chunk = decoder.decode(value, { stream: true });
          if (chunk.includes('event:')) {
            queryClient.invalidateQueries({ queryKey: ['groups', groupId] });
          }
        }
      } catch {
        // Silent fallback to normal query invalidation/polling
      }
    })();

    return () => controller.abort();
  }, [groupId, queryClient]);

  const invalidateGroup = () => {
    queryClient.invalidateQueries({ queryKey: ['groups', groupId] });
    queryClient.invalidateQueries({ queryKey: ['groups'] });
    queryClient.invalidateQueries({ queryKey: ['notifications'] });
    queryClient.invalidateQueries({ queryKey: ['accounts'] });
    queryClient.invalidateQueries({ queryKey: ['transactions'] });
  };

  const addMemberMutation = useMutation({
    mutationFn: (payload) => groupsApi.addMember(groupId, payload),
    onSuccess: () => {
      invalidateGroup();
      setMemberIdentifier('');
      setLookupResult(null);
      setErrorMsg('');
      setSuccessMsg('Member added to workspace.');
    },
    onError: (err) => setErrorMsg(getErrorMessage(err)),
  });

  const addExpenseMutation = useMutation({
    mutationFn: (payload) => groupsApi.createExpense(groupId, payload),
    onSuccess: () => {
      invalidateGroup();
      setExpenseModalOpen(false);
      setErrorMsg('');
    },
    onError: (err) => setErrorMsg(getErrorMessage(err)),
  });

  const deleteExpenseMutation = useMutation({
    mutationFn: (expId) => groupsApi.removeExpense(groupId, expId),
    onSuccess: invalidateGroup,
    onError: (err) => setErrorMsg(getErrorMessage(err)),
  });

  const settleMutation = useMutation({
    mutationFn: (payload) => groupsApi.createSettlement(groupId, payload),
    onSuccess: () => {
      invalidateGroup();
      setSettleTarget(null);
      setErrorMsg('');
      setSuccessMsg('Settlement recorded.');
    },
    onError: (err) => setErrorMsg(getErrorMessage(err)),
  });

  const confirmSettleMutation = useMutation({
    mutationFn: ({ sid, payload }) => groupsApi.confirmSettlement(groupId, sid, payload),
    onSuccess: () => {
      invalidateGroup();
      setConfirmTarget(null);
      setErrorMsg('');
    },
    onError: (err) => setErrorMsg(getErrorMessage(err)),
  });

  const messageMutation = useMutation({
    mutationFn: (payload) => groupsApi.postMessage(groupId, payload),
    onSuccess: (_, vars) => {
      invalidateGroup();
      if (vars.targetType === 'expense') setCommentText('');
      else setChatText('');
      setErrorMsg('');
    },
    onError: (err) => setErrorMsg(getErrorMessage(err)),
  });

  const tripItemMutation = useMutation({
    mutationFn: async ({ action, itemId, payload }) => {
      if (action === 'create') return groupsApi.createTripItem(groupId, payload);
      if (action === 'update') return groupsApi.updateTripItem(groupId, itemId, payload);
      if (action === 'delete') return groupsApi.removeTripItem(groupId, itemId);
      return null;
    },
    onSuccess: () => {
      invalidateGroup();
      setTripTitle('');
      setTripLocation('');
      setTripEstAmount('');
      setErrorMsg('');
    },
    onError: (err) => setErrorMsg(getErrorMessage(err)),
  });

  const data = detailsQuery.data;
  const members = useMemo(() => data?.members || [], [data]);
  const memberMap = useMemo(
    () => new Map(members.map((m) => [m.memberKey, m])),
    [members]
  );
  const accounts = accountsQuery.data || [];

  async function handleLookupPreview() {
    const q = memberIdentifier.trim();
    if (q.length < 2) return;
    try {
      const res = await usersApi.lookup(q);
      setLookupResult(res);
    } catch {
      setLookupResult(null);
    }
  }

  function openSplitModal() {
    setErrorMsg('');
    setExpTitle('');
    setExpAmount('');
    setExpPaidBy(data?.myMemberKey || members[0]?.memberKey || '');
    setExpMethod('equal');
    setExpSelectedKeys(members.map((m) => m.memberKey));
    setExpCustomValues({});
    setExpenseModalOpen(true);
  }

  function handleSplitSubmit(e) {
    e.preventDefault();
    const cleanTitle = expTitle.trim();
    if (!cleanTitle || cleanTitle.length > 140) {
      setErrorMsg('Description is required (max 140 characters).');
      return;
    }
    const amtCheck = positiveMoneySchema('Total amount').safeParse(expAmount);
    if (!amtCheck.success) {
      setErrorMsg(getFirstZodError(amtCheck));
      return;
    }
    if (!expPaidBy) {
      setErrorMsg('Select who paid for this bill.');
      return;
    }
    const totalAmountCents = parseMajorToCents(amtCheck.data);

    const checkList = [];
    const participants = [];
    for (const key of expSelectedKeys) {
      const rawStr = String(expCustomValues[key] ?? '').trim();
      if (expMethod === 'exact') {
        const nonNegCheck = nonNegativeMoneySchema('Exact share').safeParse(rawStr);
        if (!nonNegCheck.success || rawStr === '') {
          setErrorMsg(
            rawStr === '' ? 'Enter exact amount for each participant' : getFirstZodError(nonNegCheck)
          );
          return;
        }
        const cents = parseMajorToCents(rawStr);
        checkList.push({ exactCents: cents });
        participants.push({ memberKey: key, amountCents: cents });
      } else if (expMethod === 'percent') {
        const pct = rawStr === '' ? NaN : Number(rawStr);
        checkList.push({ percent: pct });
        participants.push({ memberKey: key, percentBps: Math.round((pct || 0) * 100) });
      } else if (expMethod === 'shares') {
        const w = rawStr === '' ? 1 : Number(rawStr);
        checkList.push({ shareWeight: w });
        participants.push({ memberKey: key, weight: w });
      } else {
        checkList.push({});
        participants.push({ memberKey: key });
      }
    }

    const splitErr = validateSplitParticipants({
      splitMode: expMethod,
      totalAmountCents,
      participants: checkList,
    });
    if (splitErr) {
      setErrorMsg(splitErr);
      return;
    }

    setErrorMsg('');
    addExpenseMutation.mutate({
      title: cleanTitle,
      totalAmountCents,
      paidByMemberKey: expPaidBy,
      splitMethod: expMethod,
      participants,
    });
  }

  if (detailsQuery.isLoading) return <LoadingSpinner label="Loading workspace..." />;
  if (detailsQuery.isError) return <AlertBanner message={getErrorMessage(detailsQuery.error)} />;

  const { group, myMemberKey, expenses, settlements, tripItems, simplifiedDebts, totalSpentCents } =
    data;
  const currency = group.currency || 'USD';
  const messages = chatQuery.data || [];
  const expenseComments = expenseCommentsQuery.data || [];

  const memberLabel = (key) => {
    const m = memberMap.get(key);
    if (!m) return key;
    return m.user?.username ? `${m.displayName} (@${m.user.username})` : m.displayName;
  };

  const pendingIncoming = settlements.filter(
    (s) => s.status === 'pending_confirmation' && s.toMemberKey === myMemberKey
  );

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <Link
            to="/groups"
            className="inline-flex items-center gap-1 text-xs font-medium text-indigo-600 hover:underline mb-1"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            All Trips & Splits
          </Link>
          <div className="flex flex-wrap items-center gap-2">
            {group.kind === 'trip' && <Plane className="w-5 h-5 text-indigo-600" />}
            <h1 className="text-2xl font-bold text-slate-900">{group.name}</h1>
            <Badge variant={group.kind === 'trip' ? 'indigo' : 'neutral'}>{group.kind}</Badge>
          </div>
          {group.destination && (
            <p className="text-xs text-slate-500 mt-0.5 flex items-center gap-1">
              <MapPin className="w-3.5 h-3.5" />
              {group.destination}
            </p>
          )}
        </div>

        <button
          type="button"
          onClick={openSplitModal}
          className="inline-flex items-center gap-2 px-4 py-2 bg-indigo-600 text-white text-sm font-medium rounded-lg hover:bg-indigo-700"
        >
          <Plus className="w-4 h-4" />
          Add Split Bill
        </button>
      </div>

      <AlertBanner message={errorMsg} />
      <AlertBanner message={successMsg} variant="success" />

      {/* Members & Add by @username / Phone */}
      <Card className="p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold text-slate-500 uppercase">Members:</span>
            {members.map((m) => (
              <Badge key={m.memberKey} variant={m.status === 'pending' ? 'warning' : 'neutral'}>
                {memberLabel(m.memberKey)}
                {m.status === 'pending' ? ' · pending' : ''}
              </Badge>
            ))}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              const parsed = memberIdentifierSchema.safeParse(memberIdentifier);
              if (!parsed.success) {
                setErrorMsg(getFirstZodError(parsed));
                return;
              }
              setErrorMsg('');
              addMemberMutation.mutate({ identifier: parsed.data });
            }}
            noValidate
            className="flex items-center gap-2"
          >
            <input
              type="text"
              value={memberIdentifier}
              onChange={(e) => {
                setMemberIdentifier(e.target.value);
                setLookupResult(null);
              }}
              onBlur={handleLookupPreview}
              placeholder="@username or +919876543210"
              className="border border-slate-300 rounded-lg px-3 py-1.5 text-xs w-52"
            />
            <button
              type="submit"
              disabled={addMemberMutation.isPending}
              className="inline-flex items-center gap-1 px-3 py-1.5 bg-slate-900 text-white text-xs font-medium rounded-lg hover:bg-slate-800"
            >
              <UserPlus className="w-3.5 h-3.5" />
              Add Member
            </button>
          </form>
        </div>

        {lookupResult && (
          <p className="text-xs text-slate-600">
            {lookupResult.found
              ? `Found registered Financy user: ${lookupResult.user.name} (@${lookupResult.user.username || 'no-handle'})`
              : 'Not registered yet — if you enter a +phone number, a pending invite will auto-link when they sign up.'}
          </p>
        )}
      </Card>

      {/* Incoming Settlements Awaiting Confirmation */}
      {pendingIncoming.length > 0 && (
        <Card className="p-4 border-amber-200 bg-amber-50/70 space-y-2">
          <p className="text-xs font-semibold text-amber-900 uppercase">
            Pending Settlement Confirmations
          </p>
          {pendingIncoming.map((s) => (
            <div
              key={s.id}
              className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-white border border-amber-200 rounded-lg px-3 py-2 text-sm"
            >
              <span>
                <strong>{memberLabel(s.fromMemberKey)}</strong> marked{' '}
                <strong className="text-emerald-600">
                  {formatCents(s.amountCents, currency)}
                </strong>{' '}
                as paid to you.
              </span>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setConfirmTarget(s);
                    setConfirmSyncLedger(false);
                    setConfirmAccountId(accounts[0]?.id || '');
                  }}
                  className="px-3 py-1 bg-emerald-600 text-white text-xs font-semibold rounded-md hover:bg-emerald-700"
                >
                  Confirm Receipt
                </button>
                <button
                  type="button"
                  onClick={() =>
                    confirmSettleMutation.mutate({ sid: s.id, payload: { action: 'reject' } })
                  }
                  className="px-3 py-1 border border-rose-300 text-rose-700 text-xs font-medium rounded-md hover:bg-rose-50"
                >
                  Reject
                </button>
              </div>
            </div>
          ))}
        </Card>
      )}

      {/* Trip Budget Progress + Simplified Balances */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card className="p-4 space-y-2">
          <h2 className="text-sm font-semibold text-slate-900">Simplified Balances</h2>
          {simplifiedDebts.length === 0 ? (
            <p className="text-xs text-emerald-700 font-medium">Everyone is settled up!</p>
          ) : (
            <div className="space-y-2">
              {simplifiedDebts.map((debt, idx) => (
                <div
                  key={`${debt.fromMemberKey}-${debt.toMemberKey}-${idx}`}
                  className="flex items-center justify-between text-xs bg-slate-50 border border-slate-200 rounded-lg px-3 py-2"
                >
                  <span>
                    <strong>{memberLabel(debt.fromMemberKey)}</strong> owes{' '}
                    <strong>{memberLabel(debt.toMemberKey)}</strong>{' '}
                    <span className="font-semibold text-rose-600">
                      {formatCents(debt.amountCents, currency)}
                    </span>
                  </span>
                  {debt.fromMemberKey === myMemberKey && (
                    <button
                      type="button"
                      onClick={() => {
                        setSettleTarget(debt);
                        setSettleAmount((debt.amountCents / 100).toFixed(2));
                        setSyncLedger(false);
                        setSyncAccountId(accounts[0]?.id || '');
                      }}
                      className="px-2.5 py-1 bg-indigo-600 text-white rounded-md font-medium hover:bg-indigo-700"
                    >
                      Settle Up
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card className="p-4 space-y-2">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900">Workspace Spend</h2>
            <span className="text-sm font-bold text-slate-900">
              {formatCents(totalSpentCents, currency)}
            </span>
          </div>
          {group.kind === 'trip' && group.budgetCents > 0 ? (
            <div>
              <div className="h-2.5 bg-slate-100 rounded-full overflow-hidden">
                <div
                  className={`h-full rounded-full ${
                    totalSpentCents > group.budgetCents ? 'bg-rose-500' : 'bg-indigo-600'
                  }`}
                  style={{
                    width: `${Math.min(100, Math.round((totalSpentCents / group.budgetCents) * 100))}%`,
                  }}
                />
              </div>
              <p className="text-xs text-slate-500 mt-1">
                {formatCents(totalSpentCents, currency)} spent of{' '}
                {formatCents(group.budgetCents, currency)} trip budget
              </p>
            </div>
          ) : (
            <p className="text-xs text-slate-500">
              {expenses.length} shared expense(s) · {settlements.length} settlement(s)
            </p>
          )}
        </Card>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-2">
        {[
          { key: 'splits', label: `Split Bills (${expenses.length})` },
          { key: 'chat', label: `In-App Chat (${messages.length})` },
          ...(group.kind === 'trip'
            ? [{ key: 'trip', label: `Trip Planner (${tripItems.length})` }]
            : []),
        ].map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => setTab(t.key)}
            className={`px-3.5 py-1.5 rounded-lg text-sm font-medium border transition ${
              tab === t.key
                ? 'bg-indigo-600 text-white border-indigo-600'
                : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Tab 1: Split Bills + Inline Comments */}
      {tab === 'splits' && (
        <div className="space-y-3">
          {expenses.length === 0 ? (
            <Card className="p-8 text-center text-sm text-slate-500">
              No split bills yet. Click &ldquo;Add Split Bill&rdquo; to share an expense.
            </Card>
          ) : (
            expenses.map((exp) => (
              <Card key={exp.id} className="p-4 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="font-semibold text-slate-900">{exp.title}</h3>
                      <Badge variant="neutral">{exp.splitMethod}</Badge>
                    </div>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Paid by <strong>{memberLabel(exp.paidByMemberKey)}</strong> on{' '}
                      {formatDateShort(exp.occurredAt)}
                    </p>
                  </div>

                  <div className="flex items-center gap-3">
                    <span className="text-base font-bold text-rose-600">
                      {formatCents(exp.totalAmountCents, currency)}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setOpenCommentsExpId((prev) => (prev === exp.id ? null : exp.id))
                      }
                      className="inline-flex items-center gap-1 px-2.5 py-1 border border-slate-300 rounded-md text-xs text-slate-700 hover:bg-slate-50"
                    >
                      <MessageSquare className="w-3.5 h-3.5" />
                      Comments ({exp.commentCount || 0})
                    </button>
                    <button
                      type="button"
                      onClick={() => deleteExpenseMutation.mutate(exp.id)}
                      aria-label={`Delete ${exp.title}`}
                      className="p-1 text-slate-400 hover:text-rose-600"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap gap-2 text-xs">
                  {exp.splits.map((s) => (
                    <span
                      key={s.memberKey}
                      className="px-2 py-0.5 rounded bg-slate-100 text-slate-700"
                    >
                      {memberLabel(s.memberKey)}: {formatCents(s.shareCents, currency)}
                    </span>
                  ))}
                </div>

                {openCommentsExpId === exp.id && (
                  <div className="pt-3 border-t border-slate-100 space-y-2">
                    {expenseComments.length === 0 ? (
                      <p className="text-xs text-slate-400">No comments yet.</p>
                    ) : (
                      <div className="space-y-1.5">
                        {expenseComments.map((c) => (
                          <div key={c.id} className="text-xs bg-slate-50 rounded-md px-3 py-1.5">
                            <span className="font-semibold text-slate-800">
                              {c.author?.name || 'Member'}:{' '}
                            </span>
                            <span className="text-slate-700">{c.body}</span>
                          </div>
                        ))}
                      </div>
                    )}
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        const clean = commentText.trim();
                        if (!clean || clean.length > 1000) {
                          setErrorMsg('Comment must be 1 to 1000 characters.');
                          return;
                        }
                        setErrorMsg('');
                        messageMutation.mutate({
                          messageType: 'comment',
                          targetType: 'expense',
                          targetId: exp.id,
                          body: clean,
                        });
                      }}
                      noValidate
                      className="flex gap-2"
                    >
                      <input
                        type="text"
                        value={commentText}
                        onChange={(e) => setCommentText(e.target.value)}
                        placeholder="Add a comment (use @username to mention)..."
                        className="flex-1 border border-slate-300 rounded-md px-2.5 py-1 text-xs"
                      />
                      <button
                        type="submit"
                        className="px-3 py-1 bg-indigo-600 text-white rounded-md text-xs font-medium hover:bg-indigo-700"
                      >
                        Comment
                      </button>
                    </form>
                  </div>
                )}
              </Card>
            ))
          )}
        </div>
      )}

      {/* Tab 2: In-App Group Chat */}
      {tab === 'chat' && (
        <Card className="p-4 space-y-4">
          <div className="space-y-2 max-h-80 overflow-y-auto">
            {messages.length === 0 ? (
              <p className="text-xs text-slate-500 py-6 text-center">
                No messages yet. Say hi or tag someone with @username!
              </p>
            ) : (
              messages.map((m) => (
                <div
                  key={m.id}
                  className={`rounded-lg px-3 py-2 text-xs ${
                    m.messageType === 'system'
                      ? 'bg-slate-100 text-slate-600 italic'
                      : m.authorUserId === myMemberKey.replace('u:', '')
                        ? 'bg-indigo-50 border border-indigo-100 text-slate-900'
                        : 'bg-white border border-slate-200 text-slate-900'
                  }`}
                >
                  {m.messageType !== 'system' && (
                    <span className="font-semibold text-indigo-700 mr-1.5">
                      {m.author?.name || 'Member'}
                      {m.author?.username ? ` (@${m.author.username})` : ''}:
                    </span>
                  )}
                  <span>{m.body}</span>
                </div>
              ))
            )}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              const clean = chatText.trim();
              if (!clean || clean.length > 1000) {
                setErrorMsg('Message must be 1 to 1000 characters.');
                return;
              }
              setErrorMsg('');
              messageMutation.mutate({
                messageType: 'chat',
                targetType: 'group',
                body: clean,
              });
            }}
            noValidate
            className="flex gap-2"
          >
            <input
              type="text"
              value={chatText}
              onChange={(e) => setChatText(e.target.value)}
              placeholder="Message group or @mention a member..."
              className="flex-1 border border-slate-300 rounded-lg px-3 py-2 text-sm"
            />
            <button
              type="submit"
              disabled={messageMutation.isPending}
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-indigo-600 text-white text-sm font-medium rounded-lg hover:bg-indigo-700"
            >
              <Send className="w-4 h-4" />
              Send
            </button>
          </form>
        </Card>
      )}

      {/* Tab 3: Trip Planner */}
      {tab === 'trip' && group.kind === 'trip' && (
        <div className="space-y-4">
          <Card className="p-4">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const dayNum = Number(tripDay);
                if (!Number.isInteger(dayNum) || dayNum < 1 || dayNum > 365) {
                  setErrorMsg('Trip day must be a whole number between 1 and 365.');
                  return;
                }
                const cleanTitle = tripTitle.trim();
                if (!cleanTitle || cleanTitle.length > 120) {
                  setErrorMsg('Itinerary item title is required (max 120 characters).');
                  return;
                }
                const cleanLocation = tripLocation.trim();
                if (cleanLocation.length > 120) {
                  setErrorMsg('Location must be 120 characters or fewer.');
                  return;
                }
                const estCheck = nonNegativeMoneySchema('Estimated cost').safeParse(tripEstAmount);
                if (!estCheck.success) {
                  setErrorMsg(getFirstZodError(estCheck));
                  return;
                }
                setErrorMsg('');
                tripItemMutation.mutate({
                  action: 'create',
                  payload: {
                    dayNumber: dayNum,
                    title: cleanTitle,
                    itemType: tripType,
                    location: cleanLocation,
                    estimatedCents: estCheck.data ? parseMajorToCents(estCheck.data) : 0,
                  },
                });
              }}
              noValidate
              className="grid grid-cols-1 sm:grid-cols-6 gap-2 items-end"
            >
              <div>
                <label className="block text-xs text-slate-600 mb-1">Day</label>
                <input
                  type="number"
                  min="1"
                  value={tripDay}
                  onChange={(e) => setTripDay(e.target.value)}
                  className="w-full border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs text-slate-600 mb-1">Itinerary Item</label>
                <input
                  type="text"
                  value={tripTitle}
                  onChange={(e) => setTripTitle(e.target.value)}
                  placeholder="Flight, Beach Resort, Scooters..."
                  className="w-full border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-600 mb-1">Type</label>
                <select
                  value={tripType}
                  onChange={(e) => setTripType(e.target.value)}
                  className="w-full border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs"
                >
                  <option value="stay">Stay</option>
                  <option value="transport">Transport</option>
                  <option value="activity">Activity</option>
                  <option value="food">Food</option>
                  <option value="other">Other</option>
                </select>
              </div>
              <div>
                <label className="block text-xs text-slate-600 mb-1">Est. ({currency})</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={tripEstAmount}
                  onChange={(e) => setTripEstAmount(e.target.value)}
                  placeholder="0.00"
                  className="w-full border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs"
                />
              </div>
              <button
                type="submit"
                className="px-3 py-1.5 bg-indigo-600 text-white text-xs font-semibold rounded-lg hover:bg-indigo-700"
              >
                Add Plan
              </button>
            </form>
          </Card>

          {tripItems.length === 0 ? (
            <Card className="p-8 text-center text-sm text-slate-500">
              No itinerary items yet. Add stays, transport, or activities above.
            </Card>
          ) : (
            <div className="space-y-2">
              {tripItems.map((item) => {
                const nextStatus =
                  item.status === 'planned'
                    ? 'booked'
                    : item.status === 'booked'
                      ? 'done'
                      : 'planned';
                return (
                  <Card key={item.id} className="p-3.5 flex items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-2 text-sm">
                      <Badge variant="indigo">Day {item.dayNumber}</Badge>
                      <span className="font-medium text-slate-900">{item.title}</span>
                      <Badge variant="neutral">{item.itemType}</Badge>
                      {item.estimatedCents > 0 && (
                        <span className="text-xs text-slate-600">
                          Est: {formatCents(item.estimatedCents, currency)}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          tripItemMutation.mutate({
                            action: 'update',
                            itemId: item.id,
                            payload: { status: nextStatus },
                          })
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1 border border-slate-300 rounded-md text-xs font-medium hover:bg-slate-50"
                      >
                        <Check className="w-3 h-3 text-emerald-600" />
                        {item.status}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          tripItemMutation.mutate({ action: 'delete', itemId: item.id })
                        }
                        className="p-1 text-slate-400 hover:text-rose-600"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </Card>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Add Split Bill Modal */}
      <Modal
        isOpen={expenseModalOpen}
        onClose={() => setExpenseModalOpen(false)}
        title="Add Split Bill"
      >
        <form onSubmit={handleSplitSubmit} noValidate className="space-y-4">
          <AlertBanner message={errorMsg} />
          <div>
            <label htmlFor="sp-title" className="block text-sm font-medium text-slate-700 mb-1">
              Description
            </label>
            <input
              id="sp-title"
              type="text"
              value={expTitle}
              onChange={(e) => setExpTitle(e.target.value)}
              placeholder="Dinner, Cab, Hotel..."
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="sp-amount" className="block text-sm font-medium text-slate-700 mb-1">
                Total Amount ({currency})
              </label>
              <input
                id="sp-amount"
                type="number"
                step="0.01"
                min="0.01"
                value={expAmount}
                onChange={(e) => setExpAmount(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label htmlFor="sp-paidby" className="block text-sm font-medium text-slate-700 mb-1">
                Paid By
              </label>
              <select
                id="sp-paidby"
                value={expPaidBy}
                onChange={(e) => setExpPaidBy(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                {members.map((m) => (
                  <option key={m.memberKey} value={m.memberKey}>
                    {memberLabel(m.memberKey)}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label htmlFor="sp-method" className="block text-sm font-medium text-slate-700 mb-1">
              Split Method
            </label>
            <select
              id="sp-method"
              value={expMethod}
              onChange={(e) => setExpMethod(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            >
              <option value="equal">Equal Split</option>
              <option value="exact">Exact Amounts ({currency})</option>
              <option value="percent">Percentages (%)</option>
              <option value="shares">Weighted Shares (1x, 2x...)</option>
            </select>
          </div>

          <div className="space-y-2 border border-slate-200 rounded-lg p-3 max-h-48 overflow-y-auto">
            <p className="text-xs font-semibold text-slate-600">Participants</p>
            {members.map((m) => {
              const checked = expSelectedKeys.includes(m.memberKey);
              return (
                <div key={m.memberKey} className="flex items-center justify-between gap-2 text-xs">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={(e) => {
                        setExpSelectedKeys((prev) =>
                          e.target.checked
                            ? [...prev, m.memberKey]
                            : prev.filter((k) => k !== m.memberKey)
                        );
                      }}
                    />
                    <span>{memberLabel(m.memberKey)}</span>
                  </label>
                  {checked && expMethod !== 'equal' && (
                    <input
                      type="number"
                      step={expMethod === 'exact' ? '0.01' : '1'}
                      placeholder={
                        expMethod === 'exact' ? '0.00' : expMethod === 'percent' ? '50' : '1'
                      }
                      value={expCustomValues[m.memberKey] || ''}
                      onChange={(e) =>
                        setExpCustomValues((prev) => ({ ...prev, [m.memberKey]: e.target.value }))
                      }
                      className="w-24 border border-slate-300 rounded px-2 py-1 text-right"
                    />
                  )}
                </div>
              );
            })}
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setExpenseModalOpen(false)}
              className="px-4 py-2 border border-slate-300 rounded-lg text-sm"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={addExpenseMutation.isPending}
              className="px-4 py-2 bg-indigo-600 text-white rounded-lg text-sm font-medium hover:bg-indigo-700"
            >
              {addExpenseMutation.isPending ? 'Saving...' : 'Save Split'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Settle Up Modal */}
      <Modal
        isOpen={Boolean(settleTarget)}
        onClose={() => setSettleTarget(null)}
        title={`Settle with ${settleTarget ? memberLabel(settleTarget.toMemberKey) : ''}`}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const amtCheck = positiveMoneySchema('Settlement amount').safeParse(settleAmount);
            if (!amtCheck.success) {
              setErrorMsg(getFirstZodError(amtCheck));
              return;
            }
            if (syncLedger && !syncAccountId) {
              setErrorMsg('Select a wallet account to sync this settlement.');
              return;
            }
            setErrorMsg('');
            settleMutation.mutate({
              toMemberKey: settleTarget.toMemberKey,
              amountCents: parseMajorToCents(amtCheck.data),
              syncPersonalLedger: syncLedger,
              accountId: syncLedger ? syncAccountId : undefined,
            });
          }}
          noValidate
          className="space-y-4"
        >
          <AlertBanner message={errorMsg} />
          <div>
            <label htmlFor="st-amt" className="block text-sm font-medium text-slate-700 mb-1">
              Amount ({currency})
            </label>
            <input
              id="st-amt"
              type="number"
              step="0.01"
              min="0.01"
              value={settleAmount}
              onChange={(e) => setSettleAmount(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>

          <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={syncLedger}
              onChange={(e) => setSyncLedger(e.target.checked)}
            />
            <Wallet className="w-3.5 h-3.5 text-indigo-600" />
            Also deduct from my personal Financy wallet ledger (ACID)
          </label>

          {syncLedger && (
            <select
              value={syncAccountId}
              onChange={(e) => setSyncAccountId(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            >
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name} ({formatCents(a.balanceCents, currency)})
                </option>
              ))}
            </select>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setSettleTarget(null)}
              className="px-4 py-2 border border-slate-300 rounded-lg text-sm"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={settleMutation.isPending}
              className="px-4 py-2 bg-indigo-600 text-white rounded-lg text-sm font-medium hover:bg-indigo-700"
            >
              Record Payment
            </button>
          </div>
        </form>
      </Modal>

      {/* Confirm Settlement Receipt Modal */}
      <Modal
        isOpen={Boolean(confirmTarget)}
        onClose={() => setConfirmTarget(null)}
        title="Confirm Settlement Receipt"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (confirmSyncLedger && !confirmAccountId) {
              setErrorMsg('Select a wallet account to credit.');
              return;
            }
            setErrorMsg('');
            confirmSettleMutation.mutate({
              sid: confirmTarget.id,
              payload: {
                action: 'confirm',
                syncPersonalLedger: confirmSyncLedger,
                accountId: confirmSyncLedger ? confirmAccountId : undefined,
              },
            });
          }}
          noValidate
          className="space-y-4"
        >
          <AlertBanner message={errorMsg} />
          <p className="text-sm text-slate-700">
            Confirm you received{' '}
            <strong>{confirmTarget ? formatCents(confirmTarget.amountCents, currency) : ''}</strong>{' '}
            from {confirmTarget ? memberLabel(confirmTarget.fromMemberKey) : ''}.
          </p>

          <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={confirmSyncLedger}
              onChange={(e) => setConfirmSyncLedger(e.target.checked)}
            />
            <Wallet className="w-3.5 h-3.5 text-emerald-600" />
            Also credit to my personal Financy wallet ledger (ACID)
          </label>

          {confirmSyncLedger && (
            <select
              value={confirmAccountId}
              onChange={(e) => setConfirmAccountId(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            >
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setConfirmTarget(null)}
              className="px-4 py-2 border border-slate-300 rounded-lg text-sm"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-4 py-2 bg-emerald-600 text-white rounded-lg text-sm font-medium hover:bg-emerald-700"
            >
              Confirm Receipt
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
