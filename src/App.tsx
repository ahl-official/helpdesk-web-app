import { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Inbox,
  LogOut,
  PlusCircle,
  RefreshCw,
  Settings,
  ShieldCheck,
  Trash2,
  UserCheck,
  X,
  XCircle,
} from 'lucide-react';
import { api } from './api';
import type { AhlUser, IssuePriority, IssueStatus, HelpDeskHistory, HelpDeskIssue } from './types';

const STORAGE_KEY = 'helpdesk_web_user';
const SOLE_HR_UID = 'user-amit';

const PRIORITY_SLA_META: Record<IssuePriority, { hours: number; bg: string; color: string }> = {
  'Very High': { hours: 2, bg: 'rgba(239, 68, 68, 0.2)', color: '#f87171' },
  High: { hours: 9, bg: 'rgba(249, 115, 22, 0.18)', color: '#fb923c' },
  Medium: { hours: 24, bg: 'rgba(59, 130, 246, 0.16)', color: '#60a5fa' },
  Low: { hours: 48, bg: 'rgba(148, 163, 184, 0.18)', color: '#94a3b8' },
};

function formatDeadline(iso?: string | null): string {
  if (!iso) return 'Not set';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Not set';
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  });
}

function formatHhMmSs(totalSeconds: number): string {
  const abs = Math.max(0, Math.floor(Math.abs(totalSeconds)));
  const hours = Math.floor(abs / 3600);
  const mins = Math.floor((abs % 3600) / 60);
  const secs = abs % 60;
  return `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function getSlaDisplay(issue: HelpDeskIssue, nowMs: number) {
  const deadlineIso = issue.effectiveDeadline || issue.resolutionDeadline || null;
  if (issue.status === 'resolved' || issue.status === 'accepted' || issue.slaTimerState === 'resolved') {
    return {
      stateLabel: 'Resolved',
      stateBg: 'rgba(16, 185, 129, 0.16)',
      stateColor: '#34d399',
      countdownText: 'Resolved',
      overdue: false,
      deadlineIso,
    };
  }
  if (issue.status === 'deleted' || issue.slaTimerState === 'deleted') {
    return {
      stateLabel: 'Deleted',
      stateBg: 'rgba(148, 163, 184, 0.16)',
      stateColor: '#94a3b8',
      countdownText: 'Deleted',
      overdue: false,
      deadlineIso,
    };
  }
  if (issue.slaTimerState === 'paused' || issue.status === 'solution_proposed') {
    const remSec = issue.slaRemainingSeconds != null
      ? issue.slaRemainingSeconds
      : (deadlineIso ? Math.floor((new Date(deadlineIso).getTime() - nowMs) / 1000) : 0);
    const overdue = remSec < 0;
    return {
      stateLabel: 'Paused',
      stateBg: 'rgba(168, 85, 247, 0.16)',
      stateColor: '#c084fc',
      countdownText: overdue ? `Overdue by ${formatHhMmSs(remSec)} (Paused)` : `${formatHhMmSs(remSec)} left (Paused)`,
      overdue,
      deadlineIso,
    };
  }
  if (!deadlineIso) {
    return {
      stateLabel: 'Running',
      stateBg: 'rgba(59, 130, 246, 0.16)',
      stateColor: '#60a5fa',
      countdownText: '—',
      overdue: false,
      deadlineIso: null,
    };
  }
  const targetMs = new Date(deadlineIso).getTime();
  const remSec = Number.isNaN(targetMs) ? 0 : Math.floor((targetMs - nowMs) / 1000);
  const overdue = remSec < 0;
  return {
    stateLabel: overdue ? 'Overdue' : 'Running',
    stateBg: overdue ? 'rgba(239, 68, 68, 0.16)' : 'rgba(59, 130, 246, 0.16)',
    stateColor: overdue ? '#f87171' : '#60a5fa',
    countdownText: overdue ? `Overdue by ${formatHhMmSs(remSec)}` : `${formatHhMmSs(remSec)} left`,
    overdue,
    deadlineIso,
  };
}

const STATUS_META: Record<IssueStatus, { label: string; bg: string; color: string }> = {
  open: { label: 'Open', bg: 'rgba(245, 158, 11, 0.16)', color: '#fbbf24' },
  assigned: { label: 'Assigned', bg: 'rgba(59, 130, 246, 0.16)', color: '#60a5fa' },
  solution_proposed: { label: 'Solution Proposed', bg: 'rgba(168, 85, 247, 0.16)', color: '#c084fc' },
  rejected: { label: 'Rejected', bg: 'rgba(239, 68, 68, 0.16)', color: '#f87171' },
  accepted: { label: 'Resolved', bg: 'rgba(16, 185, 129, 0.16)', color: '#34d399' },
  resolved: { label: 'Resolved', bg: 'rgba(16, 185, 129, 0.16)', color: '#34d399' },
  deleted: { label: 'Deleted', bg: 'rgba(148, 163, 184, 0.16)', color: '#94a3b8' },
};

export default function App() {
  const [user, setUser] = useState<AhlUser | null>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      return raw ? (JSON.parse(raw) as AhlUser) : null;
    } catch {
      return null;
    }
  });

  // Auth screen state
  const [waNumber, setWaNumber] = useState('');
  const [otpSessionId, setOtpSessionId] = useState('');
  const [otp, setOtp] = useState('');
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  // Main app state
  const [tab, setTab] = useState<'my' | 'raise' | 'hr' | 'settings'>('my');
  const [myIssues, setMyIssues] = useState<HelpDeskIssue[]>([]);
  const [hrIssues, setHrIssues] = useState<HelpDeskIssue[]>([]);
  const [hrForbidden, setHrForbidden] = useState(false);
  const [loading, setLoading] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  // Raise form
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [priority, setPriority] = useState<IssuePriority>('Medium');
  const [submitting, setSubmitting] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  // Detail modal state
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailIssue, setDetailIssue] = useState<HelpDeskIssue | null>(null);
  const [detailHistory, setDetailHistory] = useState<HelpDeskHistory[]>([]);
  const [solutionText, setSolutionText] = useState('');
  const [rejectReason, setRejectReason] = useState('');
  const [acceptNote, setAcceptNote] = useState('');
  const [actionBusy, setActionBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  function showToast(msg: string) {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(prev => (prev === msg ? null : prev)), 3000);
  }

  const clearSession = useCallback(() => {
    localStorage.removeItem(STORAGE_KEY);
    setUser(null);
    setOtpSessionId('');
    setOtp('');
    setSelectedId(null);
  }, []);

  const loadData = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    try {
      const my = await api.getMyIssues();
      setMyIssues(my);

      try {
        const assigned = await api.getAssignedIssues();
        setHrIssues(assigned);
        setHrForbidden(false);
      } catch (err: unknown) {
        if ((err as { status?: number })?.status === 403) {
          setHrForbidden(true);
          setHrIssues([]);
        }
      }
    } catch (err: unknown) {
      if ((err as { status?: number })?.status === 401) {
        clearSession();
      }
    } finally {
      setLoading(false);
    }
  }, [user, clearSession]);

  useEffect(() => {
    let cancelled = false;
    api.me()
      .then(res => {
        if (cancelled) return;
        localStorage.setItem(STORAGE_KEY, JSON.stringify(res.user));
        setUser(res.user);
      })
      .catch(err => {
        if (!cancelled && (err as { status?: number })?.status === 401) {
          clearSession();
        }
      });
    return () => { cancelled = true; };
  }, [clearSession]);

  useEffect(() => {
    if (user) loadData();
  }, [user, loadData]);

  async function handleSendOtp(e: React.FormEvent) {
    e.preventDefault();
    setAuthError(null);
    const digits = waNumber.replace(/\D/g, '').slice(-10);
    if (digits.length !== 10) {
      setAuthError('Enter a valid 10-digit WhatsApp number');
      return;
    }
    setAuthBusy(true);
    try {
      const data = await api.login(`91${digits}`);
      setOtpSessionId(data.sessionId);
      setOtp('');
    } catch (err: unknown) {
      setAuthError(err instanceof Error ? err.message : 'Failed to send OTP');
    } finally {
      setAuthBusy(false);
    }
  }

  async function handleVerifyOtp(e: React.FormEvent) {
    e.preventDefault();
    setAuthError(null);
    const cleanOtp = otp.replace(/\D/g, '');
    if (!otpSessionId || cleanOtp.length !== 6) {
      setAuthError('Enter the 6-digit OTP');
      return;
    }
    setAuthBusy(true);
    try {
      const data = await api.verifyOtp(otpSessionId, cleanOtp);
      localStorage.setItem(STORAGE_KEY, JSON.stringify(data.user));
      setUser(data.user);
      const isAdminOrHr = data.user.isHelpdeskAdmin === true || (data.user.role === 'admin' && data.user.uid !== 'user-vinitt') || data.user.uid === SOLE_HR_UID;
      setTab(isAdminOrHr ? 'hr' : 'my');
    } catch (err: unknown) {
      setAuthError(err instanceof Error ? err.message : 'OTP Verification failed');
    } finally {
      setAuthBusy(false);
    }
  }

  async function handleLogout() {
    await api.logout().catch(() => { });
    clearSession();
  }

  async function openDetail(id: string) {
    setSelectedId(id);
    setDetailLoading(true);
    setActionError(null);
    setSolutionText('');
    setRejectReason('');
    setAcceptNote('');
    try {
      const data = await api.getIssueDetail(id);
      setDetailIssue(data.issue);
      setDetailHistory(data.history || []);
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : 'Failed to load issue');
      setSelectedId(null);
    } finally {
      setDetailLoading(false);
    }
  }

  async function handleRaiseIssue(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    try {
      const idemKey = typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `vuweb-${Date.now()}`;
      const res = await api.createIssue(title.trim(), description.trim(), priority, idemKey);
      setTitle('');
      setDescription('');
      setPriority('Medium');
      setTab('my');
      showToast(`Issue assigned to Amit Gade (${res.task?.taskId || res.issue.id})`);
      await loadData();
      openDetail(res.issue.id);
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : 'Failed to submit issue');
    } finally {
      setSubmitting(false);
    }
  }

  async function runAction(kind: 'solution' | 'accept' | 'reject' | 'delete') {
    if (!detailIssue) return;
    if (kind === 'delete' && !window.confirm('Delete this open issue? This will cancel the linked HR task.')) {
      return;
    }
    setActionBusy(true);
    setActionError(null);
    try {
      if (kind === 'solution') await api.proposeSolution(detailIssue.id, solutionText.trim());
      if (kind === 'accept') await api.acceptSolution(detailIssue.id, acceptNote.trim());
      if (kind === 'reject') await api.rejectSolution(detailIssue.id, rejectReason.trim());
      if (kind === 'delete') {
        await api.deleteIssue(detailIssue.id);
        setSelectedId(null);
        setDetailIssue(null);
        await loadData();
        showToast('Issue deleted');
        return;
      }
      showToast(
        kind === 'solution' ? 'Resolution proposed'
          : kind === 'accept' ? 'Resolution accepted'
            : 'Resolution rejected',
      );
      await loadData();
      await openDetail(detailIssue.id);
    } catch (err: unknown) {
      setActionError(err instanceof Error ? err.message : 'Action failed');
    } finally {
      setActionBusy(false);
    }
  }

  if (!user) {
    const cleanWa = waNumber.replace(/\D/g, '').slice(-10);
    return (
      <div className="login-page">
        <div className="login-card">
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 6 }}>
            <img
              src="/helpdesk-logo.jpg"
              alt="HelpDesk"
              style={{ width: 52, height: 52, borderRadius: 12, objectFit: 'cover', flexShrink: 0 }}
            />
            <div>
              <h1 className="brand-title" style={{ margin: 0 }}>HelpDesk</h1>
              <p className="brand-subtitle" style={{ margin: '2px 0 0' }}>AHL Task Manager Integration</p>
            </div>
          </div>

          <h2 className="screen-title">{otpSessionId ? 'Verify OTP' : 'WhatsApp Login'}</h2>
          {authError && <p className="error-banner">{authError}</p>}

          {!otpSessionId ? (
            <form onSubmit={handleSendOtp}>
              <label className="field-label">WhatsApp Number</label>
              <input
                className="input"
                type="tel"
                placeholder="9876543210"
                value={waNumber}
                onChange={e => setWaNumber(e.target.value.replace(/\D/g, '').slice(0, 10))}
                disabled={authBusy}
              />
              <div style={{ height: 18 }} />
              <button className="btn btn-primary btn-full" type="submit" disabled={authBusy || cleanWa.length !== 10}>
                {authBusy ? 'Sending...' : 'Send OTP'}
              </button>
            </form>
          ) : (
            <form onSubmit={handleVerifyOtp}>
              <p style={{ textAlign: 'center', fontSize: 13, color: 'var(--muted)', margin: '0 0 18px' }}>
                OTP sent to +91{cleanWa}
              </p>
              <label className="field-label">6-Digit OTP</label>
              <input
                className="input"
                type="text"
                inputMode="numeric"
                placeholder="123456"
                value={otp}
                onChange={e => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                disabled={authBusy}
              />
              <div style={{ height: 18 }} />
              <button className="btn btn-primary btn-full" type="submit" disabled={authBusy || otp.length !== 6}>
                {authBusy ? 'Verifying...' : 'Verify OTP'}
              </button>
              <div style={{ height: 10 }} />
              <div style={{ display: 'flex', gap: 10 }}>
                <button
                  className="btn btn-secondary"
                  style={{ flex: 1 }}
                  type="button"
                  disabled={authBusy}
                  onClick={handleSendOtp}
                >
                  Resend OTP
                </button>
                <button
                  className="btn btn-secondary"
                  style={{ flex: 1 }}
                  type="button"
                  disabled={authBusy}
                  onClick={() => {
                    setOtpSessionId('');
                    setOtp('');
                    setAuthError(null);
                  }}
                >
                  Change Number
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    );
  }

  const isHelpdeskAdmin = user.isHelpdeskAdmin === true || (user.role === 'admin' && user.uid !== 'user-vinitt');
  const showHrTab = (isHelpdeskAdmin || user.uid === SOLE_HR_UID) && !hrForbidden;
  const activeList = tab === 'hr' ? hrIssues : myIssues;

  const statsSource = tab === 'hr' ? hrIssues : myIssues;
  const openCount = statsSource.filter(i => i.status === 'open').length;
  const assignedCount = statsSource.filter(i => i.status === 'assigned' || i.status === 'rejected').length;
  const proposedCount = statsSource.filter(i => i.status === 'solution_proposed').length;
  const acceptedCount = statsSource.filter(i => i.status === 'accepted' || i.status === 'resolved').length;

  return (
    <div className="app-layout">
      <aside className="sidebar">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <img
            src="/helpdesk-logo.jpg"
            alt="HelpDesk"
            style={{ width: 38, height: 38, borderRadius: 10, objectFit: 'cover', flexShrink: 0 }}
          />
          <div>
            <div style={{ fontSize: 20, fontWeight: 700, color: 'var(--blue-text)', lineHeight: 1.15 }}>HelpDesk</div>
            <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 2 }}>AHL Task Manager</div>
          </div>
        </div>

        <nav className="sidebar-nav">
          <button type="button" className={`sidebar-btn ${tab === 'my' ? 'active' : ''}`} onClick={() => setTab('my')}>
            <Inbox size={17} /> My Issues ({myIssues.length})
          </button>
          <button type="button" className={`sidebar-btn ${tab === 'raise' ? 'active' : ''}`} onClick={() => setTab('raise')}>
            <PlusCircle size={17} /> Raise Issue
          </button>
          {showHrTab && (
            <button type="button" className={`sidebar-btn ${tab === 'hr' ? 'active' : ''}`} onClick={() => setTab('hr')}>
              <UserCheck size={17} /> {isHelpdeskAdmin ? 'Admin · All Issues' : 'HR Queue'} ({hrIssues.length})
            </button>
          )}
          <button type="button" className={`sidebar-btn ${tab === 'settings' ? 'active' : ''}`} onClick={() => setTab('settings')}>
            <Settings size={17} /> Account & Settings
          </button>
        </nav>

        <div className="sidebar-footer" style={{ borderTop: '1px solid var(--border)', paddingTop: 14 }}>
          <div style={{ fontSize: 13, fontWeight: 600 }}>{user.name}</div>
          <div style={{ fontSize: 12, color: 'var(--muted)', marginBottom: 12 }}>
            {user.department || user.role}{isHelpdeskAdmin ? ' · HelpDesk Admin' : ''}
          </div>
          <button type="button" onClick={handleLogout} className="btn btn-secondary btn-full" style={{ padding: '9px 12px', fontSize: 13 }}>
            <LogOut size={15} /> Sign Out
          </button>
        </div>
      </aside>

      <div className="main-area">
        <header className="topbar">
          <div>
            <div style={{ fontSize: 18, fontWeight: 700 }}>
              {tab === 'my'
                ? 'My Raised Issues'
                : tab === 'hr'
                  ? (isHelpdeskAdmin ? 'HelpDesk Admin · All Issues' : 'HR Issue Queue')
                  : tab === 'raise'
                    ? 'Raise Workplace Issue'
                    : 'Account & Settings'}
            </div>
            <div style={{ fontSize: 12, color: 'var(--muted)' }}>
              Assigned HR: Amit Gade (HR)
            </div>
          </div>
          <div style={{ display: 'flex', gap: 10 }}>
            <button type="button" onClick={loadData} disabled={loading} className="btn btn-secondary">
              <RefreshCw size={14} /> Refresh
            </button>
            {tab !== 'raise' && (
              <button type="button" onClick={() => setTab('raise')} className="btn btn-primary">
                <PlusCircle size={15} /> Raise Issue
              </button>
            )}
          </div>
        </header>

        {toastMsg && (
          <div
            style={{
              position: 'fixed',
              top: 20,
              right: 24,
              zIndex: 60,
              background: '#1e293b',
              color: '#fff',
              border: '1px solid #334155',
              borderRadius: 12,
              padding: '10px 16px',
              fontSize: 13,
              fontWeight: 500,
            }}
          >
            {toastMsg}
          </div>
        )}

        <main className="page-body">
          {(tab === 'my' || tab === 'hr') && (
            <>
              <div className="stats-grid">
                <div className="card">
                  <div style={{ fontSize: 12, color: 'var(--muted)' }}>Open</div>
                  <div style={{ fontSize: 24, fontWeight: 700, color: '#fbbf24', marginTop: 4 }}>{openCount}</div>
                </div>
                <div className="card">
                  <div style={{ fontSize: 12, color: 'var(--muted)' }}>Assigned / Reopened</div>
                  <div style={{ fontSize: 24, fontWeight: 700, color: '#60a5fa', marginTop: 4 }}>{assignedCount}</div>
                </div>
                <div className="card">
                  <div style={{ fontSize: 12, color: 'var(--muted)' }}>Solution Proposed</div>
                  <div style={{ fontSize: 24, fontWeight: 700, color: '#c084fc', marginTop: 4 }}>{proposedCount}</div>
                </div>
                <div className="card">
                  <div style={{ fontSize: 12, color: 'var(--muted)' }}>Accepted & Closed</div>
                  <div style={{ fontSize: 24, fontWeight: 700, color: '#34d399', marginTop: 4 }}>{acceptedCount}</div>
                </div>
              </div>

              {loading && activeList.length === 0 ? (
                <div className="card" style={{ textAlign: 'center', color: 'var(--muted)' }}>Loading issues...</div>
              ) : activeList.length === 0 ? (
                <div className="card" style={{ textAlign: 'center', color: 'var(--muted)' }}>
                  {tab === 'hr' ? 'No issues in HR queue.' : 'No issues raised yet. Click "Raise Issue" to submit one.'}
                </div>
              ) : (
                <div className="issues-grid">
                  {activeList.map(issue => {
                    const st = STATUS_META[issue.status] || STATUS_META.open;
                    const pm = PRIORITY_SLA_META[issue.priority] || PRIORITY_SLA_META.Medium;
                    const sla = getSlaDisplay(issue, nowMs);
                    return (
                      <button key={issue.id} type="button" onClick={() => openDetail(issue.id)} className="issue-card">
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 }}>
                          <div style={{ fontWeight: 700, fontSize: 15 }}>{issue.title}</div>
                          <span className="badge" style={{ background: st.bg, color: st.color, flexShrink: 0 }}>
                            {st.label}
                          </span>
                        </div>
                        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                          <span className="badge" style={{ background: pm.bg, color: pm.color }}>
                            {issue.priority} ({issue.slaHours || pm.hours}h SLA)
                          </span>
                          <span className="badge" style={{ background: sla.stateBg, color: sla.stateColor }}>
                            {sla.stateLabel} · {sla.countdownText}
                          </span>
                        </div>
                        <div style={{ fontSize: 12, color: 'var(--muted)' }}>
                          {issue.id} · Task {issue.taskId} · Due {formatDeadline(sla.deadlineIso)}
                        </div>
                        <div style={{ fontSize: 12, color: 'var(--muted)' }}>
                          Reporter: {issue.reporterName} · Assigned HR: {issue.assignedHrName || 'Amit Gade'}
                        </div>
                        <div
                          style={{
                            fontSize: 13,
                            color: '#cbd5e1',
                            display: '-webkit-box',
                            WebkitLineClamp: 2,
                            WebkitBoxOrient: 'vertical',
                            overflow: 'hidden',
                          }}
                        >
                          {issue.description}
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </>
          )}

          {tab === 'raise' && (
            <form onSubmit={handleRaiseIssue} className="card" style={{ maxWidth: 680, display: 'flex', flexDirection: 'column', gap: 16 }}>
              <div style={{ fontSize: 13, color: '#60a5fa', background: 'rgba(59,130,246,0.1)', border: '1px solid rgba(59,130,246,0.25)', borderRadius: 10, padding: '10px 12px' }}>
                Every raised issue is automatically assigned to <strong>Amit Gade (HR)</strong> and creates a linked AHL task.
              </div>
              <div>
                <label className="field-label">Issue Title</label>
                <input
                  className="input"
                  required
                  minLength={3}
                  maxLength={200}
                  placeholder="Short summary of the workplace issue"
                  value={title}
                  onChange={e => setTitle(e.target.value)}
                />
              </div>
              <div>
                <label className="field-label">Description</label>
                <textarea
                  className="input"
                  required
                  minLength={3}
                  maxLength={2000}
                  rows={5}
                  placeholder="Describe the issue and what resolution is needed..."
                  value={description}
                  onChange={e => setDescription(e.target.value)}
                />
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div style={{ maxWidth: 280 }}>
                  <label className="field-label">Priority (Resolution SLA)</label>
                  <select
                    className="input"
                    value={priority}
                    onChange={e => setPriority(e.target.value as IssuePriority)}
                  >
                    <option value="Very High">Very High (2 hours)</option>
                    <option value="High">High (9 hours)</option>
                    <option value="Medium">Medium (24 hours)</option>
                    <option value="Low">Low (48 hours)</option>
                  </select>
                </div>
                <div
                  style={{
                    fontSize: 13,
                    color: PRIORITY_SLA_META[priority].color,
                    background: PRIORITY_SLA_META[priority].bg,
                    borderRadius: 10,
                    padding: '8px 12px',
                    maxWidth: 420,
                  }}
                >
                  Resolution SLA for <strong>{priority}</strong>: <strong>{PRIORITY_SLA_META[priority].hours} hours</strong> from submission.
                </div>
              </div>
              <div>
                <button className="btn btn-primary" type="submit" disabled={submitting}>
                  {submitting ? 'Submitting...' : 'Submit Issue'}
                </button>
              </div>
            </form>
          )}

          {tab === 'settings' && (
            <div style={{ maxWidth: 680, display: 'flex', flexDirection: 'column', gap: 16 }}>
              <div className="card">
                <div style={{ fontSize: 16, fontWeight: 700, marginBottom: 8 }}>{user.name}</div>
                <div style={{ fontSize: 13, color: 'var(--muted)' }}>UID: {user.uid}</div>
                <div style={{ fontSize: 13, color: 'var(--muted)', marginTop: 4 }}>
                  Role: {user.role} · Department: {user.department || 'General'}
                </div>
                <div style={{ fontSize: 13, color: 'var(--muted)', marginTop: 4 }}>WhatsApp: +{user.waNumber}</div>
              </div>

              <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 15, fontWeight: 700 }}>
                  <ShieldCheck size={17} color="#3b82f6" /> HR Issue Routing
                </div>
                <div style={{ fontSize: 13, color: 'var(--muted)' }}>
                  Sole Assigned HR: <strong style={{ color: 'var(--text)' }}>Amit Gade</strong> ({SOLE_HR_UID} · HR)
                </div>
              </div>

              <div>
                <button type="button" onClick={handleLogout} className="btn btn-danger">
                  <LogOut size={16} /> Sign Out
                </button>
              </div>
            </div>
          )}
        </main>
      </div>

      {selectedId && (
        <div className="modal-backdrop" onClick={() => setSelectedId(null)}>
          <div className="modal-dialog" onClick={e => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div style={{ fontSize: 12, color: 'var(--muted)' }}>
                {detailIssue ? `Issue ${detailIssue.id} · Linked Task ${detailIssue.taskId}` : 'Loading...'}
              </div>
              <button
                type="button"
                onClick={() => setSelectedId(null)}
                style={{ background: 'none', border: 'none', color: 'var(--muted)', cursor: 'pointer', padding: 4 }}
              >
                <X size={20} />
              </button>
            </div>

            {detailLoading || !detailIssue ? (
              <div style={{ textAlign: 'center', color: 'var(--muted)', padding: '32px 0' }}>Loading issue details...</div>
            ) : (
              <>
                <div>
                  <div style={{ fontSize: 20, fontWeight: 700 }}>{detailIssue.title}</div>
                  <div style={{ display: 'flex', gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
                    <span
                      className="badge"
                      style={{
                        background: STATUS_META[detailIssue.status].bg,
                        color: STATUS_META[detailIssue.status].color,
                      }}
                    >
                      {STATUS_META[detailIssue.status].label}
                    </span>
                    <span
                      className="badge"
                      style={{
                        background: (PRIORITY_SLA_META[detailIssue.priority] || PRIORITY_SLA_META.Medium).bg,
                        color: (PRIORITY_SLA_META[detailIssue.priority] || PRIORITY_SLA_META.Medium).color,
                      }}
                    >
                      Priority: {detailIssue.priority} ({detailIssue.slaHours || (PRIORITY_SLA_META[detailIssue.priority] || PRIORITY_SLA_META.Medium).hours}h SLA)
                    </span>
                    {(() => {
                      const sla = getSlaDisplay(detailIssue, nowMs);
                      return (
                        <>
                          <span className="badge" style={{ background: sla.stateBg, color: sla.stateColor }}>
                            Timer: {sla.stateLabel} · {sla.countdownText}
                          </span>
                          {sla.deadlineIso && (
                            <span className="badge" style={{ background: 'var(--surface-2)', color: 'var(--muted)' }}>
                              Deadline: {formatDeadline(sla.deadlineIso)}
                            </span>
                          )}
                        </>
                      );
                    })()}
                    <span className="badge" style={{ background: 'var(--surface-2)', color: 'var(--muted)' }}>
                      Reporter: {detailIssue.reporterName}
                    </span>
                    <span className="badge" style={{ background: 'rgba(59,130,246,0.16)', color: '#60a5fa' }}>
                      Assigned HR: {detailIssue.assignedHrName || 'Amit Gade'}
                    </span>
                  </div>
                </div>

                <div style={{ background: '#0f131b', borderRadius: 12, padding: 14, fontSize: 14, color: '#e2e8f0', whiteSpace: 'pre-wrap' }}>
                  {detailIssue.description}
                </div>

                {detailIssue.proposedSolution && (
                  <div style={{ background: 'rgba(168,85,247,0.12)', border: '1px solid rgba(168,85,247,0.3)', borderRadius: 12, padding: 14 }}>
                    <div style={{ fontSize: 12, fontWeight: 700, color: '#c084fc', marginBottom: 4 }}>Proposed Resolution</div>
                    <div style={{ fontSize: 14, whiteSpace: 'pre-wrap' }}>{detailIssue.proposedSolution}</div>
                  </div>
                )}

                {detailIssue.rejectionReason && (
                  <div style={{ background: 'rgba(239,68,68,0.12)', border: '1px solid rgba(239,68,68,0.3)', borderRadius: 12, padding: 14 }}>
                    <div style={{ fontSize: 12, fontWeight: 700, color: '#f87171', marginBottom: 4 }}>Rejection Reason</div>
                    <div style={{ fontSize: 14, whiteSpace: 'pre-wrap' }}>{detailIssue.rejectionReason}</div>
                  </div>
                )}

                {actionError && <p className="error-banner">{actionError}</p>}

                {detailIssue.reporterUid === user.uid &&
                  ['open', 'assigned'].includes(detailIssue.status) && (
                    <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                      <button
                        type="button"
                        className="btn btn-danger"
                        disabled={actionBusy}
                        onClick={() => runAction('delete')}
                      >
                        <Trash2 size={15} /> Delete Issue
                      </button>
                    </div>
                  )}

                {(isHelpdeskAdmin || (user.uid === SOLE_HR_UID && detailIssue.assignedHrUid === SOLE_HR_UID)) &&
                  ['assigned', 'rejected'].includes(detailIssue.status) && (
                    <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                      <div style={{ fontSize: 13, fontWeight: 700 }}>
                        Propose Resolution ({isHelpdeskAdmin && user.uid !== SOLE_HR_UID ? 'HelpDesk Admin' : 'Amit Gade'})
                      </div>
                      <textarea
                        className="input"
                        rows={3}
                        placeholder="Describe how this issue was resolved..."
                        value={solutionText}
                        onChange={e => setSolutionText(e.target.value)}
                      />
                      <div>
                        <button
                          type="button"
                          className="btn btn-primary"
                          disabled={actionBusy || solutionText.trim().length < 3}
                          onClick={() => runAction('solution')}
                        >
                          Submit Resolution
                        </button>
                      </div>
                    </div>
                  )}

                {detailIssue.reporterUid === user.uid && detailIssue.status === 'solution_proposed' && (
                  <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                    <div style={{ fontSize: 13, fontWeight: 700 }}>Accept or Reject Resolution</div>
                    <div style={{ display: 'flex', gap: 10 }}>
                      <input
                        className="input"
                        style={{ flex: 1 }}
                        placeholder="Optional acceptance note"
                        value={acceptNote}
                        onChange={e => setAcceptNote(e.target.value)}
                      />
                      <button type="button" className="btn btn-success" disabled={actionBusy} onClick={() => runAction('accept')}>
                        <CheckCircle2 size={16} /> Accept & Close
                      </button>
                    </div>
                    <div style={{ display: 'flex', gap: 10 }}>
                      <input
                        className="input"
                        style={{ flex: 1 }}
                        placeholder="Rejection reason (required)"
                        value={rejectReason}
                        onChange={e => setRejectReason(e.target.value)}
                      />
                      <button
                        type="button"
                        className="btn btn-danger"
                        disabled={actionBusy || rejectReason.trim().length < 3}
                        onClick={() => runAction('reject')}
                      >
                        <XCircle size={16} /> Reject & Reopen
                      </button>
                    </div>
                  </div>
                )}

                <div>
                  <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--muted)', marginBottom: 8 }}>Resolution History</div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {detailHistory.map(h => (
                      <div key={h.id} style={{ background: '#0f131b', borderRadius: 10, padding: '10px 12px', fontSize: 12 }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                          <span style={{ fontWeight: 700 }}>{h.action} · {h.actorName}</span>
                          <span style={{ color: 'var(--muted)', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                            <Clock size={11} /> {new Date(h.createdAt).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true })}
                          </span>
                        </div>
                        {h.note && <div style={{ color: '#cbd5e1', marginTop: 4 }}>{h.note}</div>}
                      </div>
                    ))}
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
