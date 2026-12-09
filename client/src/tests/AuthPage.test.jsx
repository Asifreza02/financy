import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { AuthContext } from '../features/auth/authContext.js';
import { AuthPage } from '../features/auth/AuthPage.jsx';

describe('AuthPage component', () => {
  it('validates login fields and calls login on valid submit', async () => {
    const user = userEvent.setup();
    const loginMock = vi.fn().mockResolvedValue({ id: '1', name: 'Ada' });

    render(
      <MemoryRouter>
        <AuthContext.Provider
          value={{
            user: null,
            isInitializing: false,
            isAuthenticated: false,
            login: loginMock,
            register: vi.fn(),
            logout: vi.fn(),
          }}
        >
          <AuthPage />
        </AuthContext.Provider>
      </MemoryRouter>
    );

    // Submit empty form -> shows validation messages
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByText('Enter a valid email address')).toBeInTheDocument();
    expect(loginMock).not.toHaveBeenCalled();

    // Fill valid credentials -> submits
    await user.type(screen.getByLabelText('Email address'), 'ada@example.com');
    await user.type(screen.getByLabelText('Password'), 'Password123!');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));

    await waitFor(() => {
      expect(loginMock).toHaveBeenCalledWith({
        email: 'ada@example.com',
        password: 'Password123!',
      });
    });
  });
});

