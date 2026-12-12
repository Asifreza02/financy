import { useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowRight,
  AtSign,
  Compass,
  Link2,
  MapPin,
  Plane,
  Plus,
  Search,
  Users,
} from 'lucide-react';
import { useForm } from 'react-hook-form';
import { Link, useNavigate } from 'react-router-dom';
import { z } from 'zod';
import {
  AlertBanner,
  Badge,
  Card,
  LoadingSpinner,
  Modal,
} from '../../components/ui/Primitives.jsx';
import { authApi, groupsApi, tripsApi } from '../../services/api.js';
import { formatCents, getErrorMessage, parseMajorToCents } from '../../utils/format.js';
import {
  getFirstZodError,
  inviteCodeSchema,
  joinNoteSchema,
  nonNegativeMoneySchema,
  optionalMaxMembersSchema,
  optionalPhoneE164Schema,
  optionalUsernameSchema,
} from '../../utils/validation.js';
import { useAuth } from '../auth/authContext.js';

const groupFormSchema = z.object({
  kind: z.enum(['split_group', 'trip', 'household']),
  name: z.string().trim().min(1, 'Name is required').max(80, 'Name is max 80 characters'),
  description: z.string().trim().max(400, 'Description is max 400 characters').optional(),
  destination: z.string().trim().max(100, 'Destination is max 100 characters').optional(),
  budget: nonNegativeMoneySchema('Trip budget').optional(),
  visibility: z.enum(['private', 'link_only', 'public']).default('private'),
  joinPolicy: z.enum(['invite_only', 'approval_required', 'auto_approve_link']).default('invite_only'),
  maxMembers: optionalMaxMembersSchema.optional(),
});

export function GroupsPage() {
  const { user, setUser } = useAuth();
  const currency = user?.currency || 'USD';
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [activeTab, setActiveTab] = useState('mine');
  const [discoverSearch, setDiscoverSearch] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [identityOpen, setIdentityOpen] = useState(false);
  const [codeModalOpen, setCodeModalOpen] = useState(false);
  const [inviteCodeInput, setInviteCodeInput] = useState('');
  const [joinTarget, setJoinTarget] = useState(null);
  const [joinNoteInput, setJoinNoteInput] = useState('');
  const [usernameInput, setUsernameInput] = useState(user?.username || '');
  const [phoneInput, setPhoneInput] = useState(user?.phoneE164 || '');
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  const groupsQuery = useQuery({
    queryKey: ['groups'],
    queryFn: () => groupsApi.list(),
  });

  const discoverQuery = useQuery({
    queryKey: ['trips-discover', discoverSearch],
    queryFn: () => tripsApi.discover(discoverSearch.trim() ? { q: discoverSearch.trim() } : {}),
    enabled: activeTab === 'discover',
  });

  const myRequestsQuery = useQuery({
    queryKey: ['my-join-requests'],
    queryFn: () => tripsApi.myRequests(),
    enabled: activeTab === 'requests',
  });

  const requestJoinMutation = useMutation({
    mutationFn: ({ groupId, note }) => groupsApi.requestJoin(groupId, { note }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['trips-discover'] });
      queryClient.invalidateQueries({ queryKey: ['my-join-requests'] });
      setJoinTarget(null);
      setJoinNoteInput('');
      setErrorMsg('');
      setSuccessMsg('Join request sent to the trip owner.');
    },
    onError: (err) => setErrorMsg(getErrorMessage(err)),
  });

  const withdrawMutation = useMutation({
    mutationFn: ({ groupId, requestId }) => groupsApi.withdrawJoinRequest(groupId, requestId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['my-join-requests'] });
      queryClient.invalidateQueries({ queryKey: ['trips-discover'] });
      setErrorMsg('');
      setSuccessMsg('Join request withdrawn.');
    },
    onError: (err) => setErrorMsg(getErrorMessage(err)),
  });

  const createMutation = useMutation({
    mutationFn: (payload) => groupsApi.create(payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['groups'] });
      setCreateOpen(false);
      setErrorMsg('');
    },
    onError: (err) => setErrorMsg(getErrorMessage(err)),
  });

  const identityMutation = useMutation({
    mutationFn: (payload) => authApi.updateMe(payload),
    onSuccess: (data) => {
      if (data?.user && setUser) setUser(data.user);
      queryClient.invalidateQueries({ queryKey: ['groups'] });
      setIdentityOpen(false);
      setErrorMsg('');
      setSuccessMsg('Updated your @username and phone handle.');
    },
    onError: (err) => setErrorMsg(getErrorMessage(err)),
  });

  const {
    register,
    handleSubmit,
    watch,
    reset,
    setValue,
    formState: { errors },
  } = useForm({
    resolver: zodResolver(groupFormSchema),
    defaultValues: {
      kind: 'split_group',
      name: '',
      description: '',
      destination: '',
      budget: '',
      visibility: 'private',
      joinPolicy: 'invite_only',
      maxMembers: '',
    },
  });

  const selectedKind = watch('kind');
  const selectedVisibility = watch('visibility');
  const groups = groupsQuery.data || [];

  function openCreateModal() {
    setErrorMsg('');
    reset({
      kind: 'split_group',
      name: '',
      description: '',
      destination: '',
      budget: '',
      visibility: 'private',
      joinPolicy: 'invite_only',
      maxMembers: '',
    });
    setCreateOpen(true);
  }

  function openIdentityModal() {
    setErrorMsg('');
    setUsernameInput(user?.username || '');
    setPhoneInput(user?.phoneE164 || '');
    setIdentityOpen(true);
  }

  function onCreateSubmit(values) {
    const budgetCents = values.budget ? Math.max(0, parseMajorToCents(values.budget)) : 0;
    const maxMembers = values.maxMembers?.trim() ? Number(values.maxMembers.trim()) : null;
    createMutation.mutate({
      kind: values.kind,
      name: values.name,
      description: values.description || '',
      destination: values.kind === 'trip' ? values.destination || '' : '',
      budgetCents: values.kind === 'trip' ? budgetCents : 0,
      visibility: values.visibility,
      joinPolicy:
        values.visibility === 'private'
          ? 'invite_only'
          : values.joinPolicy === 'invite_only'
            ? 'approval_required'
            : values.joinPolicy,
      maxMembers,
      currency,
    });
  }

  function handleCodeLookupSubmit(e) {
    e.preventDefault();
    const parsed = inviteCodeSchema.safeParse(inviteCodeInput);
    if (!parsed.success) {
      setErrorMsg(getFirstZodError(parsed));
      return;
    }
    setErrorMsg('');
    setCodeModalOpen(false);
    navigate(`/trips/join/${encodeURIComponent(parsed.data)}`);
  }

  function handleDiscoverJoinSubmit(e) {
    e.preventDefault();
    if (!joinTarget) return;
    const parsed = joinNoteSchema.safeParse(joinNoteInput);
    if (!parsed.success) {
      setErrorMsg(getFirstZodError(parsed));
      return;
    }
    setErrorMsg('');
    requestJoinMutation.mutate({ groupId: joinTarget.id, note: parsed.data });
  }

  function onIdentitySubmit(e) {
    e.preventDefault();
    const rawU = usernameInput.trim().replace(/^@/, '');
    const parsedU = optionalUsernameSchema.safeParse(rawU);
    if (!parsedU.success) {
      setErrorMsg(getFirstZodError(parsedU));
      return;
    }
    const parsedP = optionalPhoneE164Schema.safeParse(phoneInput);
    if (!parsedP.success) {
      setErrorMsg(getFirstZodError(parsedP));
      return;
    }
    setErrorMsg('');
    const payload = { phoneE164: parsedP.data };
    if (parsedU.data) payload.username = parsedU.data;
    identityMutation.mutate(payload);
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Trips & Split Bills</h1>
          <p className="text-sm text-slate-500">
            Collaborate with friends using @username or phone number to split bills, chat, and plan
            trips.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setErrorMsg('');
              setInviteCodeInput('');
              setCodeModalOpen(true);
            }}
            className="inline-flex items-center gap-2 px-3.5 py-2 border border-slate-300 bg-white text-slate-700 text-sm font-medium rounded-lg hover:bg-slate-50"
          >
            <Link2 className="w-4 h-4" />
            Join by Code
          </button>
          <button
            type="button"
            onClick={openIdentityModal}
            className="inline-flex items-center gap-2 px-3.5 py-2 border border-slate-300 bg-white text-slate-700 text-sm font-medium rounded-lg hover:bg-slate-50"
          >
            <AtSign className="w-4 h-4" />
            {user?.username ? `@${user.username}` : 'Set Handle / Phone'}
          </button>
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center gap-2 px-4 py-2 bg-indigo-600 text-white text-sm font-medium rounded-lg hover:bg-indigo-700"
          >
            <Plus className="w-4 h-4" />
            New Group / Trip
          </button>
        </div>
      </div>

      {/* Sub-tabs */}
      <div className="flex flex-wrap gap-2">
        {[
          { key: 'mine', label: 'My Trips & Splits' },
          { key: 'discover', label: 'Discover Public Trips', icon: Compass },
          { key: 'requests', label: 'My Join Requests' },
        ].map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => {
              setErrorMsg('');
              setActiveTab(t.key);
            }}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-sm font-medium border transition ${
              activeTab === t.key
                ? 'bg-indigo-600 text-white border-indigo-600'
                : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
            }`}
          >
            {t.icon && <t.icon className="w-3.5 h-3.5" />}
            {t.label}
          </button>
        ))}
      </div>

      <AlertBanner message={errorMsg} />
      <AlertBanner message={successMsg} variant="success" />

      {!user?.username && !user?.phoneE164 && (
        <Card className="p-4 border-indigo-200 bg-indigo-50/70 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <p className="text-sm text-indigo-950">
            Claim a unique <strong>@username</strong> or add your <strong>phone number</strong> so
            friends can add you to trips and split bills.
          </p>
          <button
            type="button"
            onClick={openIdentityModal}
            className="px-3.5 py-1.5 bg-indigo-600 text-white text-xs font-semibold rounded-lg hover:bg-indigo-700 shrink-0"
          >
            Claim @username / Phone
          </button>
        </Card>
      )}

      {activeTab === 'mine' && (
        <>
          {groupsQuery.isLoading ? (
            <LoadingSpinner label="Loading groups and trips..." />
          ) : groups.length === 0 ? (
            <Card className="p-10 text-center">
              <p className="text-slate-600 text-sm">
                No shared groups or trips yet. Start one, join with a code, or discover open trips!
              </p>
              <button
                type="button"
                onClick={openCreateModal}
                className="mt-4 px-4 py-2 bg-indigo-600 text-white text-sm font-medium rounded-lg hover:bg-indigo-700"
              >
                Create your first group or trip
              </button>
            </Card>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {groups.map((group) => (
                <Card key={group.id} className="p-5 flex flex-col justify-between gap-4">
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2">
                        {group.kind === 'trip' ? (
                          <Plane className="w-4 h-4 text-indigo-600 shrink-0" />
                        ) : (
                          <Users className="w-4 h-4 text-indigo-600 shrink-0" />
                        )}
                        <h2 className="font-semibold text-slate-900">{group.name}</h2>
                      </div>
                      <Badge variant={group.kind === 'trip' ? 'indigo' : 'neutral'}>
                        {group.kind === 'trip'
                          ? 'Trip'
                          : group.kind === 'household'
                            ? 'Household'
                            : 'Split'}
                      </Badge>
                    </div>

                    {group.destination && (
                      <p className="text-xs text-slate-500 mt-1">Destination: {group.destination}</p>
                    )}
                    {group.description && (
                      <p className="text-xs text-slate-600 mt-1 line-clamp-2">{group.description}</p>
                    )}
                  </div>

                  <div className="space-y-3">
                    <div className="flex items-center justify-between text-xs text-slate-600">
                      <span>
                        {group.memberCount} member(s) · {group.expenseCount} split(s)
                      </span>
                      <span className="font-medium">
                        Total: {formatCents(group.totalSpentCents, group.currency)}
                      </span>
                    </div>

                    <div className="pt-3 border-t border-slate-100 flex items-center justify-between">
                      <span
                        className={`text-sm font-semibold ${
                          group.myNetCents > 0
                            ? 'text-emerald-600'
                            : group.myNetCents < 0
                              ? 'text-rose-600'
                              : 'text-slate-600'
                        }`}
                      >
                        {group.myNetCents > 0
                          ? `Owed to you: +${formatCents(group.myNetCents, group.currency)}`
                          : group.myNetCents < 0
                            ? `You owe: -${formatCents(Math.abs(group.myNetCents), group.currency)}`
                            : 'Settled up'}
                      </span>

                      <Link
                        to={`/groups/${group.id}`}
                        className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 hover:text-indigo-700"
                      >
                        Open
                        <ArrowRight className="w-3.5 h-3.5" />
                      </Link>
                    </div>
                  </div>
                </Card>
              ))}
            </div>
          )}
        </>
      )}

      {activeTab === 'discover' && (
        <div className="space-y-4">
          <div className="relative max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={discoverSearch}
              onChange={(e) => setDiscoverSearch(e.target.value)}
              placeholder="Search public trips by name or destination..."
              className="w-full pl-9 pr-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
            />
          </div>

          {discoverQuery.isLoading ? (
            <LoadingSpinner label="Finding open trips..." />
          ) : (discoverQuery.data?.trips || []).length === 0 ? (
            <Card className="p-8 text-center text-sm text-slate-500">
              No public trips match your search right now. Ask a friend for an invite code or create one!
            </Card>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {discoverQuery.data.trips.map((trip) => {
                const isFull = trip.spotsLeft !== null && trip.spotsLeft <= 0;
                return (
                  <Card key={trip.id} className="p-5 flex flex-col justify-between gap-4">
                    <div className="space-y-1.5">
                      <div className="flex items-start justify-between gap-2">
                        <h2 className="font-semibold text-slate-900">{trip.name}</h2>
                        <Badge variant="indigo">Public Trip</Badge>
                      </div>
                      {trip.destination && (
                        <p className="text-xs text-slate-500 flex items-center gap-1">
                          <MapPin className="w-3.5 h-3.5" />
                          {trip.destination}
                        </p>
                      )}
                      {trip.organizer && (
                        <p className="text-xs text-slate-500">
                          Host: {trip.organizer.name}
                          {trip.organizer.username ? ` (@${trip.organizer.username})` : ''}
                        </p>
                      )}
                      {trip.description && (
                        <p className="text-xs text-slate-600 line-clamp-2">{trip.description}</p>
                      )}
                    </div>

                    <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-2">
                      <span className="text-xs text-slate-600">
                        {trip.activeMemberCount} member(s)
                        {trip.maxMembers ? ` · ${trip.spotsLeft} left` : ''}
                      </span>

                      {trip.myMembershipStatus === 'active' ? (
                        <Link
                          to={`/groups/${trip.id}`}
                          className="text-xs font-semibold text-indigo-600 hover:underline"
                        >
                          Open Workspace
                        </Link>
                      ) : trip.myRequestStatus === 'pending' ? (
                        <Badge variant="warning">Pending Approval</Badge>
                      ) : isFull ? (
                        <Badge variant="neutral">Full</Badge>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            setErrorMsg('');
                            setJoinNoteInput('');
                            setJoinTarget(trip);
                          }}
                          className="px-3 py-1.5 bg-indigo-600 text-white text-xs font-semibold rounded-lg hover:bg-indigo-700"
                        >
                          Request to Join
                        </button>
                      )}
                    </div>
                  </Card>
                );
              })}
            </div>
          )}
        </div>
      )}

      {activeTab === 'requests' && (
        <div className="space-y-3">
          {myRequestsQuery.isLoading ? (
            <LoadingSpinner label="Loading your join requests..." />
          ) : (myRequestsQuery.data || []).length === 0 ? (
            <Card className="p-8 text-center text-sm text-slate-500">
              You have not sent any trip join requests yet.
            </Card>
          ) : (
            myRequestsQuery.data.map((req) => (
              <Card key={req.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-slate-900">
                      {req.trip?.name || 'Trip'}
                    </span>
                    <Badge
                      variant={
                        req.status === 'approved'
                          ? 'success'
                          : req.status === 'pending'
                            ? 'warning'
                            : 'neutral'
                      }
                    >
                      {req.status}
                    </Badge>
                  </div>
                  {req.trip?.destination && (
                    <p className="text-xs text-slate-500">Destination: {req.trip.destination}</p>
                  )}
                  {req.note && <p className="text-xs text-slate-600">Your note: &ldquo;{req.note}&rdquo;</p>}
                  {req.decisionReason && (
                    <p className="text-xs text-rose-600">Organizer note: {req.decisionReason}</p>
                  )}
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {req.status === 'pending' && (
                    <button
                      type="button"
                      disabled={withdrawMutation.isPending}
                      onClick={() =>
                        withdrawMutation.mutate({ groupId: req.groupId, requestId: req.id })
                      }
                      className="px-3 py-1.5 border border-slate-300 text-slate-700 text-xs font-medium rounded-lg hover:bg-slate-50"
                    >
                      Withdraw
                    </button>
                  )}
                  {req.status === 'approved' && (
                    <Link
                      to={`/groups/${req.groupId}`}
                      className="px-3 py-1.5 bg-indigo-600 text-white text-xs font-semibold rounded-lg hover:bg-indigo-700"
                    >
                      Open Trip
                    </Link>
                  )}
                </div>
              </Card>
            ))
          )}
        </div>
      )}

      {/* Create Group / Trip Modal */}
      <Modal
        isOpen={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Create Group or Trip"
      >
        <form onSubmit={handleSubmit(onCreateSubmit)} noValidate className="space-y-4">
          <AlertBanner message={errorMsg} />

          <div>
            <label htmlFor="grp-kind" className="block text-sm font-medium text-slate-700 mb-1">
              Workspace Type
            </label>
            <select
              id="grp-kind"
              {...register('kind')}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            >
              <option value="split_group">Split Bill Group</option>
              <option value="trip">Trip Planner + Split Bills</option>
              <option value="household">Household / Shared Bills</option>
            </select>
          </div>

          <div>
            <label htmlFor="grp-name" className="block text-sm font-medium text-slate-700 mb-1">
              Name
            </label>
            <input
              id="grp-name"
              type="text"
              {...register('name')}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              placeholder="Goa Weekend Trip, Flat 4B Bills..."
            />
            {errors.name && <p className="mt-1 text-xs text-rose-600">{errors.name.message}</p>}
          </div>

          {selectedKind === 'trip' && (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="grp-dest"
                  className="block text-sm font-medium text-slate-700 mb-1"
                >
                  Destination
                </label>
                <input
                  id="grp-dest"
                  type="text"
                  {...register('destination')}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  placeholder="Goa, Manali..."
                />
                {errors.destination && (
                  <p className="mt-1 text-xs text-rose-600">{errors.destination.message}</p>
                )}
              </div>
              <div>
                <label
                  htmlFor="grp-budget"
                  className="block text-sm font-medium text-slate-700 mb-1"
                >
                  Trip Budget ({currency})
                </label>
                <input
                  id="grp-budget"
                  type="number"
                  step="0.01"
                  min="0"
                  {...register('budget')}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  placeholder="15000.00"
                />
                {errors.budget && (
                  <p className="mt-1 text-xs text-rose-600">{errors.budget.message}</p>
                )}
              </div>
            </div>
          )}

          <div>
            <label htmlFor="grp-desc" className="block text-sm font-medium text-slate-700 mb-1">
              Description (optional)
            </label>
            <textarea
              id="grp-desc"
              rows={2}
              {...register('description')}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            {errors.description && (
              <p className="mt-1 text-xs text-rose-600">{errors.description.message}</p>
            )}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="grp-vis" className="block text-sm font-medium text-slate-700 mb-1">
                Visibility & Joining
              </label>
              <select
                id="grp-vis"
                {...register('visibility', {
                  onChange: (e) => {
                    if (e.target.value === 'private') {
                      setValue('joinPolicy', 'invite_only');
                    } else {
                      setValue('joinPolicy', 'approval_required');
                    }
                  },
                })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                <option value="private">Private (Direct Invites Only)</option>
                <option value="link_only">Shareable Invite Link / Code</option>
                <option value="public">Public Discovery + Request</option>
              </select>
            </div>

            <div>
              <label htmlFor="grp-max" className="block text-sm font-medium text-slate-700 mb-1">
                Max Members (optional)
              </label>
              <input
                id="grp-max"
                type="number"
                min="2"
                max="100"
                {...register('maxMembers')}
                placeholder="Unlimited"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
              {errors.maxMembers && (
                <p className="mt-1 text-xs text-rose-600">{errors.maxMembers.message}</p>
              )}
            </div>
          </div>

          {selectedVisibility !== 'private' && (
            <div>
              <label htmlFor="grp-policy" className="block text-sm font-medium text-slate-700 mb-1">
                Join Request Mode
              </label>
              <select
                id="grp-policy"
                {...register('joinPolicy')}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                <option value="approval_required">Trip Owner Approval Required (Recommended)</option>
                {selectedVisibility === 'link_only' && (
                  <option value="auto_approve_link">Instant Join via Valid Invite Link</option>
                )}
              </select>
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setCreateOpen(false)}
              className="px-4 py-2 border border-slate-300 rounded-lg text-sm"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={createMutation.isPending}
              className="px-4 py-2 bg-indigo-600 text-white rounded-lg text-sm font-medium hover:bg-indigo-700"
            >
              {createMutation.isPending ? 'Creating...' : 'Create'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Handle & Phone Setup Modal */}
      <Modal
        isOpen={identityOpen}
        onClose={() => setIdentityOpen(false)}
        title="Your Handle & Phone Number"
      >
        <form onSubmit={onIdentitySubmit} noValidate className="space-y-4">
          <AlertBanner message={errorMsg} />
          <div>
            <label htmlFor="id-username" className="block text-sm font-medium text-slate-700 mb-1">
              Unique Username
            </label>
            <input
              id="id-username"
              type="text"
              value={usernameInput}
              onChange={(e) => setUsernameInput(e.target.value)}
              placeholder="e.g. asif_96 (3-30 lowercase chars)"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label htmlFor="id-phone" className="block text-sm font-medium text-slate-700 mb-1">
              Phone Number (E.164 format)
            </label>
            <input
              id="id-phone"
              type="text"
              value={phoneInput}
              onChange={(e) => setPhoneInput(e.target.value)}
              placeholder="+919876543210"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <p className="mt-1 text-xs text-slate-500">
              Pending phone invites from friends auto-link when you save your phone number.
            </p>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setIdentityOpen(false)}
              className="px-4 py-2 border border-slate-300 rounded-lg text-sm"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={identityMutation.isPending}
              className="px-4 py-2 bg-indigo-600 text-white rounded-lg text-sm font-medium hover:bg-indigo-700"
            >
              {identityMutation.isPending ? 'Saving...' : 'Save'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Join by Code Modal */}
      <Modal
        isOpen={codeModalOpen}
        onClose={() => setCodeModalOpen(false)}
        title="Join Trip via Invite Code"
      >
        <form onSubmit={handleCodeLookupSubmit} noValidate className="space-y-4">
          <AlertBanner message={errorMsg} />
          <div>
            <label htmlFor="join-code-input" className="block text-sm font-medium text-slate-700 mb-1">
              Invite Code
            </label>
            <input
              id="join-code-input"
              type="text"
              value={inviteCodeInput}
              onChange={(e) => setInviteCodeInput(e.target.value)}
              placeholder="e.g. TRP-7K9M2X4P"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm uppercase"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setCodeModalOpen(false)}
              className="px-4 py-2 border border-slate-300 rounded-lg text-sm"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-4 py-2 bg-indigo-600 text-white rounded-lg text-sm font-medium hover:bg-indigo-700"
            >
              Preview Trip
            </button>
          </div>
        </form>
      </Modal>

      {/* Request to Join Public Trip Modal */}
      <Modal
        isOpen={Boolean(joinTarget)}
        onClose={() => setJoinTarget(null)}
        title={`Request to Join: ${joinTarget?.name || ''}`}
      >
        <form onSubmit={handleDiscoverJoinSubmit} noValidate className="space-y-4">
          <AlertBanner message={errorMsg} />
          <div>
            <label htmlFor="disc-join-note" className="block text-sm font-medium text-slate-700 mb-1">
              Message to Trip Owner (optional)
            </label>
            <textarea
              id="disc-join-note"
              rows={3}
              value={joinNoteInput}
              onChange={(e) => setJoinNoteInput(e.target.value)}
              placeholder="Introduce yourself or share your travel dates..."
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setJoinTarget(null)}
              className="px-4 py-2 border border-slate-300 rounded-lg text-sm"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={requestJoinMutation.isPending}
              className="px-4 py-2 bg-indigo-600 text-white rounded-lg text-sm font-medium hover:bg-indigo-700"
            >
              {requestJoinMutation.isPending ? 'Sending...' : 'Send Join Request'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
