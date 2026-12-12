import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { AuthContext } from '../features/auth/authContext.js';
import { GroupDetailPage } from '../features/groups/GroupDetailPage.jsx';
import { GroupsPage } from '../features/groups/GroupsPage.jsx';
import { JoinTripPage } from '../features/groups/JoinTripPage.jsx';
import { accountsApi, groupsApi, tripsApi, usersApi } from '../services/api.js';

describe('Groups & Trips collaboration workflow', () => {
  it('renders user trips/splits and creates a new Trip group', async () => {
    const user = userEvent.setup();
    vi.spyOn(groupsApi, 'list').mockResolvedValue([
      {
        id: 'g1',
        kind: 'trip',
        name: 'Goa Trip',
        destination: 'Goa',
        currency: 'INR',
        memberCount: 3,
        expenseCount: 2,
        totalSpentCents: 300000,
        myNetCents: 100000,
      },
    ]);
    const createSpy = vi.spyOn(groupsApi, 'create').mockResolvedValue({ id: 'g2', name: 'Manali' });

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <AuthContext.Provider value={{ user: { id: 'u1', username: 'asif_96', currency: 'INR' } }}>
            <GroupsPage />
          </AuthContext.Provider>
        </MemoryRouter>
      </QueryClientProvider>
    );

    expect(await screen.findByText('Goa Trip')).toBeInTheDocument();
    expect(screen.getByText(/Owed to you/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /New Group \/ Trip/i }));
    await user.type(screen.getByLabelText(/^Name$/i), 'Manali');
    await user.click(screen.getByRole('button', { name: /^Create$/i }));

    await waitFor(() => {
      expect(createSpy).toHaveBeenCalled();
    });
  });

  it('adds member by @username and posts an inline comment on a split bill', async () => {
    const user = userEvent.setup();

    vi.spyOn(accountsApi, 'list').mockResolvedValue([
      { id: 'acc1', name: 'Main Checking', balanceCents: 100000 },
    ]);
    vi.spyOn(groupsApi, 'details').mockResolvedValue({
      group: { id: 'g1', kind: 'trip', name: 'Goa Trip', currency: 'INR', budgetCents: 500000 },
      myMemberKey: 'u:u1',
      members: [
        { memberKey: 'u:u1', displayName: 'Asif', status: 'active', user: { username: 'asif' } },
      ],
      expenses: [
        {
          id: 'e1',
          title: 'Hotel Stay',
          totalAmountCents: 200000,
          paidByMemberKey: 'u:u1',
          splitMethod: 'equal',
          occurredAt: '2026-12-09T12:00:00.000Z',
          splits: [{ memberKey: 'u:u1', shareCents: 200000 }],
          commentCount: 0,
        },
      ],
      settlements: [],
      tripItems: [],
      balances: [],
      simplifiedDebts: [],
      totalSpentCents: 200000,
    });
    vi.spyOn(groupsApi, 'listMessages').mockResolvedValue([]);
    vi.spyOn(usersApi, 'lookup').mockResolvedValue({
      found: true,
      user: { id: 'u2', name: 'Bob', username: 'bob_dev' },
    });
    const addMemberSpy = vi.spyOn(groupsApi, 'addMember').mockResolvedValue({ id: 'm2' });
    const commentSpy = vi.spyOn(groupsApi, 'postMessage').mockResolvedValue({ id: 'msg1' });

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/groups/g1']}>
          <AuthContext.Provider value={{ user: { id: 'u1', currency: 'INR' } }}>
            <Routes>
              <Route path="/groups/:id" element={<GroupDetailPage />} />
            </Routes>
          </AuthContext.Provider>
        </MemoryRouter>
      </QueryClientProvider>
    );

    const memberInput = await screen.findByPlaceholderText(/@username or \+919876543210/i);
    await user.type(memberInput, '@bob_dev');
    await user.click(screen.getByRole('button', { name: /Add Member/i }));

    await waitFor(() => {
      expect(addMemberSpy).toHaveBeenCalledWith('g1', { identifier: '@bob_dev' });
    });

    await user.click(screen.getByRole('button', { name: /Comments \(0\)/i }));
    const commentInput = await screen.findByPlaceholderText(/Add a comment/i);
    await user.type(commentInput, 'Looks good @bob_dev');
    await user.click(screen.getByRole('button', { name: /^Comment$/i }));

    await waitFor(() => {
      expect(commentSpy).toHaveBeenCalledWith('g1', {
        messageType: 'comment',
        targetType: 'expense',
        targetId: 'e1',
        body: 'Looks good @bob_dev',
      });
    });
  });

  it('supports discovering public trips, requesting to join via invite code, and owner approval', async () => {
    const user = userEvent.setup();

    vi.spyOn(groupsApi, 'list').mockResolvedValue([]);
    vi.spyOn(tripsApi, 'discover').mockResolvedValue({
      trips: [
        {
          id: 't9',
          kind: 'trip',
          name: 'Kochi Backwaters',
          destination: 'Kochi',
          currency: 'INR',
          activeMemberCount: 2,
          maxMembers: 5,
          spotsLeft: 3,
          organizer: { name: 'Ravi', username: 'ravi_host' },
          myMembershipStatus: null,
          myRequestStatus: null,
        },
      ],
      meta: { page: 1, limit: 12, total: 1, totalPages: 1 },
    });
    const reqJoinSpy = vi.spyOn(groupsApi, 'requestJoin').mockResolvedValue({
      joined: false,
      request: { id: 'r1', status: 'pending' },
    });

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <AuthContext.Provider value={{ user: { id: 'u2', username: 'bob_dev', currency: 'INR' } }}>
            <GroupsPage />
          </AuthContext.Provider>
        </MemoryRouter>
      </QueryClientProvider>
    );

    await user.click(screen.getByRole('button', { name: /Discover Public Trips/i }));
    expect(await screen.findByText('Kochi Backwaters')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Request to Join/i }));
    await user.type(screen.getByLabelText(/Message to Trip Owner/i), 'Count me in!');
    await user.click(screen.getByRole('button', { name: /Send Join Request/i }));

    await waitFor(() => {
      expect(reqJoinSpy).toHaveBeenCalledWith('t9', { note: 'Count me in!' });
    });

    // Invite link deep-link preview & request submission
    vi.spyOn(tripsApi, 'previewByCode').mockResolvedValue({
      id: 't9',
      kind: 'trip',
      name: 'Kochi Backwaters',
      destination: 'Kochi',
      currency: 'INR',
      joinPolicy: 'approval_required',
      activeMemberCount: 2,
      maxMembers: 5,
      spotsLeft: 3,
      organizer: { name: 'Ravi', username: 'ravi_host' },
      myMembershipStatus: null,
      myRequestStatus: null,
    });
    const joinCodeSpy = vi.spyOn(tripsApi, 'joinByCode').mockResolvedValue({
      joined: false,
      request: { id: 'r2', status: 'pending' },
    });

    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={['/trips/join/TRP-ABCD1234']}>
          <Routes>
            <Route path="/trips/join/:code" element={<JoinTripPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    );

    expect(await screen.findByText(/Owner Approval Required/i)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Send Join Request/i }));

    await waitFor(() => {
      expect(joinCodeSpy).toHaveBeenCalledWith('TRP-ABCD1234', { note: '' });
    });

    // Owner request review queue on GroupDetailPage
    vi.spyOn(accountsApi, 'list').mockResolvedValue([]);
    vi.spyOn(groupsApi, 'details').mockResolvedValue({
      group: { id: 't9', kind: 'trip', name: 'Kochi Backwaters', currency: 'INR', budgetCents: 0 },
      myMemberKey: 'u:u1',
      myRole: 'owner',
      pendingJoinRequestCount: 1,
      members: [{ memberKey: 'u:u1', displayName: 'Ravi', role: 'owner', status: 'active' }],
      expenses: [],
      settlements: [],
      tripItems: [],
      balances: [],
      simplifiedDebts: [],
      totalSpentCents: 0,
    });
    vi.spyOn(groupsApi, 'listMessages').mockResolvedValue([]);
    vi.spyOn(groupsApi, 'listJoinRequests').mockResolvedValue([
      {
        id: 'r1',
        status: 'pending',
        source: 'discover',
        note: 'Count me in!',
        applicant: { id: 'u2', name: 'Bob Dev', username: 'bob_dev' },
      },
    ]);
    const reviewSpy = vi.spyOn(groupsApi, 'reviewJoinRequest').mockResolvedValue({ id: 'r1', status: 'approved' });

    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={['/groups/t9']}>
          <Routes>
            <Route path="/groups/:id" element={<GroupDetailPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    );

    await user.click(await screen.findByRole('button', { name: /Join Requests \(1\)/i }));
    expect(await screen.findByText(/Bob Dev \(@bob_dev\)/i)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Approve/i }));

    await waitFor(() => {
      expect(reviewSpy).toHaveBeenCalledWith('t9', 'r1', {
        decision: 'approve',
        reason: undefined,
      });
    });
  });
});
