import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Calendar, CheckCircle2, Clock, MapPin, Plane, Users } from 'lucide-react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { AlertBanner, Badge, Card, LoadingSpinner } from '../../components/ui/Primitives.jsx';
import { groupsApi, tripsApi } from '../../services/api.js';
import { formatCents, formatDateShort, getErrorMessage } from '../../utils/format.js';
import { getFirstZodError, joinNoteSchema } from '../../utils/validation.js';

export function JoinTripPage() {
  const { code } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [note, setNote] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  const previewQuery = useQuery({
    queryKey: ['trip-invite-preview', code],
    queryFn: () => tripsApi.previewByCode(code),
    enabled: Boolean(code),
    retry: false,
  });

  const joinMutation = useMutation({
    mutationFn: (payload) => tripsApi.joinByCode(code, payload),
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ['trip-invite-preview', code] });
      queryClient.invalidateQueries({ queryKey: ['groups'] });
      queryClient.invalidateQueries({ queryKey: ['my-join-requests'] });
      setErrorMsg('');
      if (data?.joined && previewQuery.data?.id) {
        navigate(`/groups/${previewQuery.data.id}`, { replace: true });
        return;
      }
      setSuccessMsg('Join request sent! You will be notified when the trip owner responds.');
    },
    onError: (err) => setErrorMsg(getErrorMessage(err)),
  });

  const withdrawMutation = useMutation({
    mutationFn: ({ groupId, requestId }) => groupsApi.withdrawJoinRequest(groupId, requestId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['trip-invite-preview', code] });
      queryClient.invalidateQueries({ queryKey: ['my-join-requests'] });
      setErrorMsg('');
      setSuccessMsg('Join request withdrawn.');
    },
    onError: (err) => setErrorMsg(getErrorMessage(err)),
  });

  function handleJoinSubmit(e) {
    e.preventDefault();
    const parsed = joinNoteSchema.safeParse(note);
    if (!parsed.success) {
      setErrorMsg(getFirstZodError(parsed));
      return;
    }
    setErrorMsg('');
    joinMutation.mutate({ note: parsed.data });
  }

  if (previewQuery.isLoading) {
    return <LoadingSpinner label="Checking trip invite link..." />;
  }

  if (previewQuery.isError) {
    return (
      <div className="max-w-lg mx-auto py-10 space-y-4">
        <AlertBanner message={getErrorMessage(previewQuery.error, 'Invite link not found')} />
        <Link
          to="/groups"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-indigo-600 hover:underline"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to Trips & Split Bills
        </Link>
      </div>
    );
  }

  const trip = previewQuery.data;
  const isFull = trip.spotsLeft !== null && trip.spotsLeft <= 0;
  const isClosed = trip.joinPolicy === 'closed' || trip.joinPolicy === 'invite_only';

  return (
    <div className="max-w-xl mx-auto space-y-5 py-4">
      <Link
        to="/groups"
        className="inline-flex items-center gap-1 text-xs font-medium text-indigo-600 hover:underline"
      >
        <ArrowLeft className="w-3.5 h-3.5" />
        Back to Trips & Splits
      </Link>

      <AlertBanner message={errorMsg} />
      <AlertBanner message={successMsg} variant="success" />

      <Card className="p-6 space-y-5">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="h-10 w-10 rounded-lg bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0">
              <Plane className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-xl font-bold text-slate-900">{trip.name}</h1>
              {trip.organizer && (
                <p className="text-xs text-slate-500">
                  Organized by {trip.organizer.name}
                  {trip.organizer.username ? ` (@${trip.organizer.username})` : ''}
                </p>
              )}
            </div>
          </div>
          <Badge variant={trip.joinPolicy === 'auto_approve_link' ? 'success' : 'indigo'}>
            {trip.joinPolicy === 'auto_approve_link'
              ? 'Instant Link Join'
              : 'Owner Approval Required'}
          </Badge>
        </div>

        {trip.description && <p className="text-sm text-slate-600">{trip.description}</p>}

        <div className="grid grid-cols-2 gap-3 text-xs bg-slate-50 border border-slate-200 rounded-lg p-3.5">
          {trip.destination && (
            <div className="flex items-center gap-1.5 text-slate-700">
              <MapPin className="w-3.5 h-3.5 text-slate-400" />
              <span>{trip.destination}</span>
            </div>
          )}
          <div className="flex items-center gap-1.5 text-slate-700">
            <Users className="w-3.5 h-3.5 text-slate-400" />
            <span>
              {trip.activeMemberCount} member(s)
              {trip.maxMembers ? ` · ${trip.spotsLeft} spot(s) left` : ''}
            </span>
          </div>
          {(trip.startDate || trip.endDate) && (
            <div className="flex items-center gap-1.5 text-slate-700">
              <Calendar className="w-3.5 h-3.5 text-slate-400" />
              <span>
                {trip.startDate ? formatDateShort(trip.startDate) : '?'} –{' '}
                {trip.endDate ? formatDateShort(trip.endDate) : '?'}
              </span>
            </div>
          )}
          {trip.budgetCents > 0 && (
            <div className="text-slate-700 font-medium">
              Est. Trip Budget: {formatCents(trip.budgetCents, trip.currency)}
            </div>
          )}
        </div>

        {trip.myMembershipStatus === 'active' ? (
          <div className="flex items-center justify-between pt-2">
            <span className="inline-flex items-center gap-1.5 text-sm font-medium text-emerald-700">
              <CheckCircle2 className="w-4 h-4" />
              You are already a member of this trip.
            </span>
            <Link
              to={`/groups/${trip.id}`}
              className="px-4 py-2 bg-indigo-600 text-white text-sm font-medium rounded-lg hover:bg-indigo-700"
            >
              Open Workspace
            </Link>
          </div>
        ) : trip.myRequestStatus === 'pending' ? (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-amber-50 border border-amber-200 rounded-lg p-3.5">
            <div className="flex items-center gap-2 text-sm text-amber-900">
              <Clock className="w-4 h-4 shrink-0" />
              <span>Your join request is pending the trip owner&apos;s approval.</span>
            </div>
            {trip.myRequestId && (
              <button
                type="button"
                disabled={withdrawMutation.isPending}
                onClick={() =>
                  withdrawMutation.mutate({ groupId: trip.id, requestId: trip.myRequestId })
                }
                className="px-3 py-1.5 border border-amber-300 bg-white text-amber-900 text-xs font-medium rounded-lg hover:bg-amber-100 shrink-0"
              >
                Withdraw Request
              </button>
            )}
          </div>
        ) : isClosed ? (
          <AlertBanner message="This trip is currently closed to new join requests." />
        ) : isFull ? (
          <AlertBanner message="This trip has reached its maximum member capacity." />
        ) : (
          <form onSubmit={handleJoinSubmit} noValidate className="space-y-3">
            <div>
              <label htmlFor="join-note" className="block text-sm font-medium text-slate-700 mb-1">
                Note for Trip Owner (optional)
              </label>
              <textarea
                id="join-note"
                rows={2}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Hi! Joining from Bangalore on Friday evening..."
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={joinMutation.isPending}
                className="px-4 py-2 bg-indigo-600 text-white text-sm font-semibold rounded-lg hover:bg-indigo-700 disabled:opacity-60"
              >
                {joinMutation.isPending
                  ? 'Submitting...'
                  : trip.joinPolicy === 'auto_approve_link'
                    ? 'Join Trip Now'
                    : 'Send Join Request'}
              </button>
            </div>
          </form>
        )}
      </Card>
    </div>
  );
}
