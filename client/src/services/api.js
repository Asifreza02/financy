import { apiClient } from './apiClient.js';

export const authApi = {
  register: (payload) => apiClient.post('/auth/register', payload).then((r) => r.data.data),
  login: (payload) => apiClient.post('/auth/login', payload).then((r) => r.data.data),
  refresh: () => apiClient.post('/auth/refresh').then((r) => r.data.data),
  logout: () => apiClient.post('/auth/logout').then((r) => r.data.data),
  me: () => apiClient.get('/auth/me').then((r) => r.data.data),
  updateMe: (payload) => apiClient.patch('/auth/me', payload).then((r) => r.data.data),
};

export const accountsApi = {
  list: (includeArchived = false) =>
    apiClient
      .get('/accounts', { params: { includeArchived: String(includeArchived) } })
      .then((r) => r.data.data.accounts),
  create: (payload) => apiClient.post('/accounts', payload).then((r) => r.data.data.account),
  update: (id, payload) =>
    apiClient.patch(`/accounts/${id}`, payload).then((r) => r.data.data.account),
  remove: (id) => apiClient.delete(`/accounts/${id}`).then((r) => r.data.data),
};

export const categoriesApi = {
  list: (type) =>
    apiClient
      .get('/categories', { params: type ? { type } : undefined })
      .then((r) => r.data.data.categories),
  create: (payload) => apiClient.post('/categories', payload).then((r) => r.data.data.category),
  remove: (id) => apiClient.delete(`/categories/${id}`).then((r) => r.data.data),
};

export const transactionsApi = {
  list: (params) => apiClient.get('/transactions', { params }).then((r) => r.data),
  create: (payload) =>
    apiClient.post('/transactions', payload).then((r) => r.data.data.transaction),
  update: (id, payload) =>
    apiClient.patch(`/transactions/${id}`, payload).then((r) => r.data.data.transaction),
  remove: (id) => apiClient.delete(`/transactions/${id}`).then((r) => r.data.data),
  exportCsv: (params) =>
    apiClient.get('/transactions/export.csv', { params, responseType: 'blob' }).then((r) => r.data),
};

export const budgetsApi = {
  list: (month) => apiClient.get('/budgets', { params: { month } }).then((r) => r.data.data),
  upsert: (payload) => apiClient.put('/budgets', payload).then((r) => r.data.data.budget),
  remove: (id) => apiClient.delete(`/budgets/${id}`).then((r) => r.data.data),
};

export const analyticsApi = {
  overview: (month) =>
    apiClient.get('/analytics/overview', { params: { month } }).then((r) => r.data.data),
  trends: (months = 6) =>
    apiClient.get('/analytics/trends', { params: { months } }).then((r) => r.data.data.trends),
};

