import type { AhlUser, IssuePriority, SimpleUser, HelpDeskConfig, HelpDeskHistory, HelpDeskIssue } from './types';

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(path, {
    credentials: 'include',
    ...init,
    headers: {
      ...(init.body ? { 'content-type': 'application/json' } : {}),
      ...(init.headers || {}),
    },
  });
  const payload = await res.json().catch(() => ({ success: false, error: `HTTP ${res.status}` }));
  if (!res.ok || !payload.success) {
    const err = new Error(payload.error || payload.message || `Request failed (${res.status})`) as Error & { status?: number };
    err.status = res.status;
    throw err;
  }
  return payload.data as T;
}

export const api = {
  login(waNumber: string) {
    return request<{ sessionId: string; expiresAt: string }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ waNumber }),
    });
  },
  verifyOtp(sessionId: string, otp: string) {
    return request<{ user: AhlUser }>('/api/auth/verify-otp', {
      method: 'POST',
      body: JSON.stringify({ sessionId, otp }),
    });
  },
  me() {
    return request<{ user: AhlUser }>('/api/auth/me');
  },
  logout() {
    return fetch('/api/auth/session', { method: 'DELETE', credentials: 'include' });
  },
  getConfig() {
    return request<HelpDeskConfig>('/api/helpdesk/config');
  },
  setHrManager(hrManagerUid: string) {
    return request<HelpDeskConfig>('/api/helpdesk/config', {
      method: 'PUT',
      body: JSON.stringify({ hrManagerUid }),
    });
  },
  getUsers() {
    return request<SimpleUser[]>('/api/users?activeOnly=true');
  },
  getMyIssues() {
    return request<HelpDeskIssue[]>('/api/helpdesk/issues/my');
  },
  getAssignedIssues() {
    return request<HelpDeskIssue[]>('/api/helpdesk/issues/assigned');
  },
  getIssueDetail(id: string) {
    return request<{ issue: HelpDeskIssue; history: HelpDeskHistory[] }>(`/api/helpdesk/issues/${encodeURIComponent(id)}`);
  },
  createIssue(title: string, description: string, priority: IssuePriority, idempotencyKey?: string) {
    return request<{ issue: HelpDeskIssue; task: { taskId: string } }>('/api/helpdesk/issues', {
      method: 'POST',
      headers: idempotencyKey ? { 'x-idempotency-key': idempotencyKey } : undefined,
      body: JSON.stringify({ title, description, priority, idempotencyKey }),
    });
  },
  assignIssue(id: string, assigneeUid: string) {
    return request<{ issue: HelpDeskIssue }>(`/api/helpdesk/issues/${encodeURIComponent(id)}/assign`, {
      method: 'POST',
      body: JSON.stringify({ assigneeUid }),
    });
  },
  proposeSolution(id: string, solution: string) {
    return request<{ issue: HelpDeskIssue }>(`/api/helpdesk/issues/${encodeURIComponent(id)}/solution`, {
      method: 'POST',
      body: JSON.stringify({ solution }),
    });
  },
  rejectSolution(id: string, reason: string) {
    return request<{ issue: HelpDeskIssue }>(`/api/helpdesk/issues/${encodeURIComponent(id)}/reject`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    });
  },
  acceptSolution(id: string, note: string) {
    return request<{ issue: HelpDeskIssue }>(`/api/helpdesk/issues/${encodeURIComponent(id)}/accept`, {
      method: 'POST',
      body: JSON.stringify({ note }),
    });
  },
  deleteIssue(id: string) {
    return request<{ deleted: boolean; issue: HelpDeskIssue }>(`/api/helpdesk/issues/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  },
};
