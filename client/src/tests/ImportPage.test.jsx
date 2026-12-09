import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { AuthContext } from '../features/auth/authContext.js';
import { ImportPage } from '../features/statements/ImportPage.jsx';
import { accountsApi, categoriesApi, statementsApi } from '../services/api.js';

describe('ImportPage Accept/Reject workflow', () => {
  it('parses statement and commits only user-accepted entries', async () => {
    const user = userEvent.setup();

    vi.spyOn(accountsApi, 'list').mockResolvedValue([
      { id: 'acc1', name: 'Main Checking', balanceCents: 100000 },
    ]);
    vi.spyOn(categoriesApi, 'list').mockResolvedValue([
      { id: 'cat_exp', name: 'Dining', type: 'expense' },
      { id: 'cat_inc', name: 'Salary', type: 'income' },
    ]);
    vi.spyOn(statementsApi, 'parse').mockResolvedValue({
      accountId: 'acc1',
      fileName: 'bank.csv',
      fileType: 'csv',
      summary: { totalDetected: 2, duplicateCount: 0 },
      entries: [
        {
          tempId: 't1',
          occurredAt: '2026-12-05T12:00:00.000Z',
          type: 'expense',
          amountCents: 45000,
          description: 'UPI ZOMATO',
          suggestedCategoryId: 'cat_exp',
          importHash: 'hash1',
          isDuplicate: false,
        },
        {
          tempId: 't2',
          occurredAt: '2026-12-06T12:00:00.000Z',
          type: 'income',
          amountCents: 500000,
          description: 'SALARY CREDIT',
          suggestedCategoryId: 'cat_inc',
          importHash: 'hash2',
          isDuplicate: false,
        },
      ],
    });
    const commitSpy = vi.spyOn(statementsApi, 'commit').mockResolvedValue({
      accountId: 'acc1',
      insertedCount: 1,
      netDeltaCents: -45000,
    });

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter>
          <AuthContext.Provider value={{ user: { id: 'u1', currency: 'USD' } }}>
            <ImportPage />
          </AuthContext.Provider>
        </MemoryRouter>
      </QueryClientProvider>
    );

    const fileInput = await screen.findByLabelText(/Statement File/i);
    const file = new File(['Date,Description,Debit\n05/12/2026,UPI ZOMATO,450.00'], 'bank.csv', {
      type: 'text/csv',
    });
    await user.upload(fileInput, file);

    await user.click(screen.getByRole('button', { name: /Extract Statement Entries/i }));

    expect(await screen.findByDisplayValue('UPI ZOMATO')).toBeInTheDocument();
    expect(screen.getByDisplayValue('SALARY CREDIT')).toBeInTheDocument();

    // Reject the second entry (SALARY CREDIT)
    const rejectButtons = screen.getAllByRole('button', { name: /^Reject$/i });
    await user.click(rejectButtons[1]);

    // Commit -> should only submit the 1 accepted entry
    await user.click(screen.getByRole('button', { name: /Import 1 Accepted Entry/i }));

    await waitFor(() => {
      expect(commitSpy).toHaveBeenCalledTimes(1);
      expect(commitSpy.mock.calls[0][0].entries).toHaveLength(1);
      expect(commitSpy.mock.calls[0][0].entries[0].description).toBe('UPI ZOMATO');
    });

    expect(await screen.findByText(/Successfully imported 1 transaction/i)).toBeInTheDocument();
  });

  it('prompts for PDF password when backend returns PDF_PASSWORD_REQUIRED and retries with password', async () => {
    const user = userEvent.setup();

    vi.spyOn(accountsApi, 'list').mockResolvedValue([
      { id: 'acc1', name: 'Main Checking', balanceCents: 100000 },
    ]);
    vi.spyOn(categoriesApi, 'list').mockResolvedValue([
      { id: 'cat_exp', name: 'Dining', type: 'expense' },
    ]);

    const parseSpy = vi
      .spyOn(statementsApi, 'parse')
      .mockRejectedValueOnce({
        response: {
          data: {
            error: {
              code: 'PDF_PASSWORD_REQUIRED',
              message: 'This PDF is password-protected.',
            },
          },
        },
      })
      .mockResolvedValueOnce({
        accountId: 'acc1',
        fileName: 'locked.pdf',
        fileType: 'pdf',
        summary: { totalDetected: 1, duplicateCount: 0 },
        entries: [
          {
            tempId: 't1',
            occurredAt: '2026-12-05T12:00:00.000Z',
            type: 'expense',
            amountCents: 25000,
            description: 'UPI CAFE',
            suggestedCategoryId: 'cat_exp',
            importHash: 'hash_pdf_1',
            isDuplicate: false,
          },
        ],
      });

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter>
          <AuthContext.Provider value={{ user: { id: 'u1', currency: 'INR' } }}>
            <ImportPage />
          </AuthContext.Provider>
        </MemoryRouter>
      </QueryClientProvider>
    );

    const fileInput = await screen.findByLabelText(/Statement File/i);
    const pdfFile = new File(['%PDF-1.4'], 'locked.pdf', { type: 'application/pdf' });
    await user.upload(fileInput, pdfFile);
    await user.click(screen.getByRole('button', { name: /Extract Statement Entries/i }));

    expect(await screen.findByText(/PDF Password Required/i)).toBeInTheDocument();

    await user.type(screen.getByLabelText(/PDF Password Required/i), 'secret123');
    await user.click(screen.getByRole('button', { name: /Unlock & Extract Entries/i }));

    await waitFor(() => {
      expect(parseSpy).toHaveBeenLastCalledWith('acc1', pdfFile, 'secret123');
    });
    expect(await screen.findByDisplayValue('UPI CAFE')).toBeInTheDocument();
  });
});

