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
  predict: (description, type = 'expense') =>
    apiClient
      .get('/categories/predict', { params: { description, type } })
      .then((r) => r.data.data),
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

export const statementsApi = {
  parse: (accountId, file, password = '') => {
    const formData = new FormData();
    formData.append('accountId', accountId);
    formData.append('statement', file);
    if (password) {
      formData.append('password', password);
    }
    return apiClient
      .post('/statements/parse', formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
      })
      .then((r) => r.data.data);
  },
  commit: (payload) => apiClient.post('/statements/commit', payload).then((r) => r.data.data),
};

export const subscriptionsApi = {
  list: (params) => apiClient.get('/subscriptions', { params }).then((r) => r.data.data),
  reminders: () => apiClient.get('/subscriptions/reminders').then((r) => r.data.data),
  create: (payload) =>
    apiClient.post('/subscriptions', payload).then((r) => r.data.data.subscription),
  update: (id, payload) =>
    apiClient.patch(`/subscriptions/${id}`, payload).then((r) => r.data.data.subscription),
  remove: (id) => apiClient.delete(`/subscriptions/${id}`).then((r) => r.data.data),
  pay: (id, payload = {}) =>
    apiClient.post(`/subscriptions/${id}/pay`, payload).then((r) => r.data.data),
  skip: (id) =>
    apiClient.post(`/subscriptions/${id}/skip`).then((r) => r.data.data.subscription),
  snooze: (id, days = 1) =>
    apiClient.post(`/subscriptions/${id}/snooze`, { days }).then((r) => r.data.data.reminder),
  dismiss: (id) =>
    apiClient.post(`/subscriptions/${id}/dismiss`).then((r) => r.data.data.reminder),
};

export const notificationsApi = {
  list: (unreadOnly = false) =>
    apiClient
      .get('/notifications', { params: { unreadOnly: String(unreadOnly) } })
      .then((r) => r.data.data),
  markRead: (id) =>
    apiClient.patch(`/notifications/${id}/read`).then((r) => r.data.data.notification),
  markAllRead: () => apiClient.post('/notifications/read-all').then((r) => r.data.data),
  deliveries: () => apiClient.get('/notifications/deliveries').then((r) => r.data.data.deliveries),
  sendTest: (channel) => apiClient.post('/notifications/test', { channel }).then((r) => r.data.data),
  sweep: () => apiClient.post('/notifications/sweep').then((r) => r.data.data),
};

export const usersApi = {
  lookup: (q) => apiClient.get('/users/lookup', { params: { q } }).then((r) => r.data.data),
};

export const groupsApi = {
  list: () => apiClient.get('/groups').then((r) => r.data.data.groups),
  create: (payload) => apiClient.post('/groups', payload).then((r) => r.data.data.group),
  details: (id) => apiClient.get(`/groups/${id}`).then((r) => r.data.data),
  updateSettings: (id, payload) =>
    apiClient.patch(`/groups/${id}/settings`, payload).then((r) => r.data.data.group),
  rotateInviteCode: (id) =>
    apiClient.post(`/groups/${id}/invite-code/rotate`, {}).then((r) => r.data.data.group),
  addMember: (id, payload) =>
    apiClient.post(`/groups/${id}/members`, payload).then((r) => r.data.data.member),
  leave: (id) => apiClient.post(`/groups/${id}/leave`, {}).then((r) => r.data.data),
  removeMember: (id, memberKey, ban = false) =>
    apiClient
      .delete(`/groups/${id}/members/${encodeURIComponent(memberKey)}`, {
        params: { ban: String(ban) },
      })
      .then((r) => r.data.data),
  listJoinRequests: (id, status) =>
    apiClient
      .get(`/groups/${id}/join-requests`, { params: status ? { status } : undefined })
      .then((r) => r.data.data.requests),
  requestJoin: (id, payload = {}) =>
    apiClient.post(`/groups/${id}/join-requests`, payload).then((r) => r.data.data),
  reviewJoinRequest: (id, reqId, payload) =>
    apiClient.post(`/groups/${id}/join-requests/${reqId}/review`, payload).then((r) => r.data.data.request),
  withdrawJoinRequest: (id, reqId) =>
    apiClient.post(`/groups/${id}/join-requests/${reqId}/withdraw`, {}).then((r) => r.data.data.request),
  createExpense: (id, payload) =>
    apiClient.post(`/groups/${id}/expenses`, payload).then((r) => r.data.data.expense),
  removeExpense: (id, expId) =>
    apiClient.delete(`/groups/${id}/expenses/${expId}`).then((r) => r.data.data),
  createSettlement: (id, payload) =>
    apiClient.post(`/groups/${id}/settlements`, payload).then((r) => r.data.data.settlement),
  confirmSettlement: (id, sid, payload) =>
    apiClient
      .post(`/groups/${id}/settlements/${sid}/confirm`, payload)
      .then((r) => r.data.data.settlement),
  listMessages: (id, params) =>
    apiClient.get(`/groups/${id}/messages`, { params }).then((r) => r.data.data.messages),
  postMessage: (id, payload) =>
    apiClient.post(`/groups/${id}/messages`, payload).then((r) => r.data.data.message),
  createTripItem: (id, payload) =>
    apiClient.post(`/groups/${id}/trip-items`, payload).then((r) => r.data.data.item),
  updateTripItem: (id, itemId, payload) =>
    apiClient.patch(`/groups/${id}/trip-items/${itemId}`, payload).then((r) => r.data.data.item),
  removeTripItem: (id, itemId) =>
    apiClient.delete(`/groups/${id}/trip-items/${itemId}`).then((r) => r.data.data),
};

export const tripsApi = {
  discover: (params) => apiClient.get('/trips/discover', { params }).then((r) => r.data.data),
  myRequests: (status) =>
    apiClient
      .get('/trips/my-requests', { params: status ? { status } : undefined })
      .then((r) => r.data.data.requests),
  previewByCode: (code) =>
    apiClient.get(`/trips/join/${encodeURIComponent(code.trim())}`).then((r) => r.data.data.trip),
  joinByCode: (code, payload = {}) =>
    apiClient
      .post(`/trips/join/${encodeURIComponent(code.trim())}`, payload)
      .then((r) => r.data.data),
};

