import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { AuthContext } from '../features/auth/authContext.js';
import { SubscriptionsPage } from '../features/subscriptions/SubscriptionsPage.jsx';
import { accountsApi, categoriesApi, subscriptionsApi } from '../services/api.js';

describe('SubscriptionsPage', () => {
  it('displays reminders, supports snoozing, and opens confirm modal for variable bill payment', async () => {
    const user = userEvent.setup();

    vi.spyOn(accountsApi, 'list').mockResolvedValue([
      { id: 'acc1', name: 'Main Checking', balanceCents: 100000 },
    ]);
    vi.spyOn(categoriesApi, 'list').mockResolvedValue([
      { id: 'cat_sub', name: 'Subscriptions', type: 'expense', color: '#ec4899' },
      { id: 'cat_util', name: 'Utilities', type: 'expense', color: '#8b5cf6' },
    ]);

    const billItem = {
      id: 'sub1',
      kind: 'bill',
      name: 'Fiber Internet',
      accountId: 'acc1',
      account: { id: 'acc1', name: 'Main Checking' },
      categoryId: 'cat_util',
      category: { id: 'cat_util', name: 'Utilities', color: '#8b5cf6' },
      amountCents: 4999,
      monthlyEquivalentCents: 4999,
      isVariableAmount: true,
      cadence: 'monthly',
      nextDueDate: '2026-12-09T12:00:00.000Z',
      remindDaysBefore: 3,
      reminderEnabled: true,
      autoPay: false,
      status: 'active',
      daysUntilDue: 0,
      dueStatus: 'DUE_TODAY',
      isReminderActive: true,
    };

    vi.spyOn(subscriptionsApi, 'list').mockResolvedValue({
      subscriptions: [billItem],
      summary: {
        activeCount: 1,
        monthlyCommitmentCents: 4999,
        yearlyProjectedCents: 59988,
        dueNext7DaysCents: 4999,
        overdueCount: 0,
        dueSoonCount: 1,
      },
    });
    vi.spyOn(subscriptionsApi, 'reminders').mockResolvedValue({
      reminders: [billItem],
      counts: { total: 1, overdue: 0, dueToday: 1, dueSoon: 0 },
    });
    const snoozeSpy = vi.spyOn(subscriptionsApi, 'snooze').mockResolvedValue({ id: 'r1' });
    const paySpy = vi.spyOn(subscriptionsApi, 'pay').mockResolvedValue({
      subscription: { ...billItem, nextDueDate: '2027-01-09T12:00:00.000Z' },
      transaction: { id: 't1', description: 'Fiber Internet', amountCents: 5500 },
    });

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter>
          <AuthContext.Provider value={{ user: { id: 'u1', currency: 'USD' } }}>
            <SubscriptionsPage />
          </AuthContext.Provider>
        </MemoryRouter>
      </QueryClientProvider>
    );

    expect(await screen.findByText('Upcoming & Due Reminders (1)')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Snooze 1d/i }));
    await waitFor(() => {
      expect(snoozeSpy).toHaveBeenCalledWith('sub1', 1);
    });

    const markPaidButtons = screen.getAllByRole('button', { name: /Mark Paid/i });
    await user.click(markPaidButtons[0]);

    const actualInput = await screen.findByLabelText(/Actual Amount/i);
    await user.clear(actualInput);
    await user.type(actualInput, '55.00');
    await user.click(screen.getByRole('button', { name: /Confirm & Pay/i }));

    await waitFor(() => {
      expect(paySpy).toHaveBeenCalledWith('sub1', {
        amountCents: 5500,
        accountId: 'acc1',
      });
    });

    expect(await screen.findByText(/Paid "Fiber Internet"/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Notification Settings/i })).toBeInTheDocument();
  });
});
