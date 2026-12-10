import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Bell,
  BellRing,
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
const HELPDESK_ADMIN_UIDS = new Set(['user-vinitt', 'user-tejal', 'user-javed', 'user-rishi-vartak']);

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
  const [tab, setTab] = useState<'my' | 'raise' | 'hr' | 'notifications' | 'settings'>('my');
  const [myIssues, setMyIssues] = useState<HelpDeskIssue[]>([]);
  const [hrIssues, setHrIssues] = useState<HelpDeskIssue[]>([]);
  const [hrForbidden, setHrForbidden] = useState(false);
  const [loading, setLoading] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [notifications, setNotifications] = useState<Array<{
    id: string;
    issueId: string;
    title: string;
    body: string;
    priority: IssuePriority;
    status: IssueStatus;
    timestamp: string;
    read: boolean;
  }>>([]);
  const [popupAlert, setPopupAlert] = useState<{
    issueId: string;
    title: string;
    body: string;
  } | null>(null);
  const [desktopPerm, setDesktopPerm] = useState<string>(() =>
    typeof window !== 'undefined' && 'Notification' in window ? Notification.permission : 'unsupported'
  );
  const seenSnapshotsRef = useRef<Map<string, string>>(new Map());
  const seededNotifsRef = useRef(false);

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

  async function requestDesktopNotifications() {
    if (typeof window === 'undefined' || !('Notification' in window)) {
      showToast('Browser does not support desktop notifications');
      return;
    }
    const perm = await Notification.requestPermission();
    setDesktopPerm(perm);
    if (perm === 'granted') {
      showToast('Windows desktop notifications enabled');
      try {
        new Notification('HelpDesk Alerts Enabled', {
          body: 'You will receive Windows notifications when issues are raised or updated.',
          icon: '/helpdesk-logo.jpg',
        });
      } catch {
        // ignore
      }
    } else if (perm === 'denied') {
      showToast('Desktop notifications blocked in browser settings');
    }
  }

  function triggerPopupAndDesktop(issue: HelpDeskIssue, headline: string, body: string) {
    setPopupAlert({ issueId: issue.id, title: headline, body });
    window.setTimeout(() => {
      setPopupAlert(prev => (prev?.issueId === issue.id && prev?.title === headline ? null : prev));
    }, 8000);

    if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted') {
      try {
        const n = new Notification(headline, {
          body,
          icon: '/helpdesk-logo.jpg',
          tag: `helpdesk-${issue.id}-${issue.status}`,
        });
        n.onclick = () => {
          window.focus();
          setSelectedId(issue.id);
          n.close();
        };
      } catch {
        // ignore
      }
    }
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

      let assignedList: HelpDeskIssue[] = [];
      try {
        assignedList = await api.getAssignedIssues();
        setHrIssues(assignedList);
        setHrForbidden(false);
      } catch (err: unknown) {
        if ((err as { status?: number })?.status === 403) {
          setHrForbidden(true);
          setHrIssues([]);
        }
      }

      const combinedMap = new Map<string, HelpDeskIssue>();
      for (const item of [...assignedList, ...my]) {
        if (!combinedMap.has(item.id)) combinedMap.set(item.id, item);
      }
      const combined = Array.from(combinedMap.values()).sort(
        (a, b) => new Date(b.updatedAt || b.createdAt).getTime() - new Date(a.updatedAt || a.createdAt).getTime()
      );

      if (!seededNotifsRef.current) {
        for (const item of combined) {
          seenSnapshotsRef.current.set(item.id, `${item.status}|${item.updatedAt}`);
        }
        setNotifications(
          combined.slice(0, 30).map(item => ({
            id: `${item.id}-${item.updatedAt}`,
            issueId: item.id,
            title: `${item.title} (${item.priority})`,
            body: `${STATUS_META[item.status]?.label || item.status} · Reporter: ${item.reporterName}`,
            priority: item.priority,
            status: item.status,
            timestamp: item.updatedAt || item.createdAt,
            read: true,
          }))
        );
        seededNotifsRef.current = true;
      } else {
        const fresh: Array<{
          id: string;
          issueId: string;
          title: string;
          body: string;
          priority: IssuePriority;
          status: IssueStatus;
          timestamp: string;
          read: boolean;
        }> = [];
        for (const item of combined) {
          const sig = `${item.status}|${item.updatedAt}`;
          const prevSig = seenSnapshotsRef.current.get(item.id);
          if (!prevSig) {
            seenSnapshotsRef.current.set(item.id, sig);
            const headline = `New Issue Raised (${item.priority})`;
            const body = `${item.title} · Reporter: ${item.reporterName}`;
            fresh.push({
              id: `${item.id}-${item.updatedAt}-${Date.now()}`,
              issueId: item.id,
              title: headline,
              body,
              priority: item.priority,
              status: item.status,
              timestamp: item.updatedAt || item.createdAt,
              read: false,
            });
            triggerPopupAndDesktop(item, headline, body);
          } else if (prevSig !== sig) {
            seenSnapshotsRef.current.set(item.id, sig);
            const statusLabel = STATUS_META[item.status]?.label || item.status;
            const headline = `Issue Updated: ${statusLabel}`;
            const body = `${item.title} · Reporter: ${item.reporterName}`;
            fresh.push({
              id: `${item.id}-${item.updatedAt}-${Date.now()}`,
              issueId: item.id,
              title: headline,
              body,
              priority: item.priority,
              status: item.status,
              timestamp: item.updatedAt || item.createdAt,
              read: false,
            });
            triggerPopupAndDesktop(item, headline, body);
          }
        }
        if (fresh.length > 0) {
          setNotifications(prev => [...fresh, ...prev].slice(0, 50));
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
    if (!user || typeof window === 'undefined' || !('Notification' in window)) return;
    if (Notification.permission === 'default' && !localStorage.getItem('helpdesk_notif_prompted')) {
      localStorage.setItem('helpdesk_notif_prompted', '1');
      Notification.requestPermission()
        .then(perm => setDesktopPerm(perm))
        .catch(() => {});
    } else {
      setDesktopPerm(Notification.permission);
    }
  }, [user]);

  useEffect(() => {
    if (!user) return;
    loadData();
    const pollId = window.setInterval(() => {
      loadData();
    }, 20000);
    const onFocus = () => loadData();
    window.addEventListener('focus', onFocus);
    return () => {
      window.clearInterval(pollId);
      window.removeEventListener('focus', onFocus);
    };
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
      const isAdminOrHr = data.user.isHelpdeskAdmin === true || HELPDESK_ADMIN_UIDS.has(data.user.uid) || data.user.uid === SOLE_HR_UID;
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

  const isHelpdeskAdmin = user.isHelpdeskAdmin === true || HELPDESK_ADMIN_UIDS.has(user.uid);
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
          <button
            type="button"
            className={`sidebar-btn ${tab === 'notifications' ? 'active' : ''}`}
            onClick={() => setTab('notifications')}
          >
            <Bell size={17} /> Notifications
            {notifications.some(n => !n.read) && (
              <span
                style={{
                  marginLeft: 'auto',
                  background: '#ef4444',
                  color: '#fff',
                  borderRadius: 999,
                  fontSize: 11,
                  fontWeight: 700,
                  padding: '1px 7px',
                }}
              >
                {notifications.filter(n => !n.read).length}
              </span>
            )}
          </button>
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
                    : tab === 'notifications'
                      ? 'Notifications & Alerts'
                      : 'Account & Settings'}
            </div>
            <div style={{ fontSize: 12, color: 'var(--muted)' }}>
              Assigned HR: Amit Gade (HR)
            </div>
          </div>
          <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
            <button
              type="button"
              onClick={() => setTab('notifications')}
              className="btn btn-secondary"
              style={{ position: 'relative' }}
            >
              <Bell size={14} />
              {notifications.some(n => !n.read) ? ` (${notifications.filter(n => !n.read).length})` : ''}
            </button>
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

        {popupAlert && (
          <div
            style={{
              position: 'fixed',
              top: 20,
              right: 24,
              zIndex: 70,
              maxWidth: 360,
              background: '#0f172a',
              color: '#fff',
              border: '1px solid #3b82f6',
              borderRadius: 14,
              padding: '14px 16px',
              boxShadow: '0 14px 36px rgba(0,0,0,0.45)',
              display: 'flex',
              flexDirection: 'column',
              gap: 8,
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13, fontWeight: 700, color: '#60a5fa' }}>
                <BellRing size={15} /> {popupAlert.title}
              </span>
              <button
                type="button"
                onClick={() => setPopupAlert(null)}
                style={{ background: 'none', border: 'none', color: '#94a3b8', cursor: 'pointer', padding: 2 }}
              >
                <X size={15} />
              </button>
            </div>
            <div style={{ fontSize: 13, color: '#e2e8f0' }}>{popupAlert.body}</div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button
                type="button"
                className="btn btn-primary"
                style={{ padding: '6px 12px', fontSize: 12 }}
                onClick={() => {
                  const id = popupAlert.issueId;
                  setPopupAlert(null);
                  setNotifications(prev => prev.map(n => (n.issueId === id ? { ...n, read: true } : n)));
                  setSelectedId(id);
                }}
              >
                View Issue
              </button>
            </div>
          </div>
        )}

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

          {tab === 'notifications' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14, maxWidth: 760 }}>
              <div className="card" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
                <div>
                  <div style={{ fontWeight: 700, fontSize: 14 }}>Windows Desktop Notifications</div>
                  <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 2 }}>
                    {desktopPerm === 'granted'
                      ? 'Enabled — new raised issues and updates will appear in your Windows Notification Center.'
                      : desktopPerm === 'denied'
                        ? 'Blocked in browser settings — allow notifications for ahl-helpdesk.vercel.app in Chrome/Edge site settings.'
                        : desktopPerm === 'unsupported'
                          ? 'This browser does not support desktop notifications.'
                          : 'Click Enable to receive Windows Notification Center popups for new raised issues.'}
                  </div>
                </div>
                <div style={{ display: 'flex', gap: 8 }}>
                  {desktopPerm !== 'granted' && desktopPerm !== 'unsupported' && (
                    <button type="button" onClick={requestDesktopNotifications} className="btn btn-primary">
                      <BellRing size={14} /> Enable Windows Alerts
                    </button>
                  )}
                  {notifications.some(n => !n.read) && (
                    <button
                      type="button"
                      onClick={() => setNotifications(prev => prev.map(n => ({ ...n, read: true })))}
                      className="btn btn-secondary"
                    >
                      Mark all read
                    </button>
                  )}
                </div>
              </div>

              {notifications.length === 0 ? (
                <div className="card" style={{ textAlign: 'center', color: 'var(--muted)', padding: '36px 20px' }}>
                  No notifications yet. New raised issues and updates will appear here.
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  {notifications.map(n => {
                    const pm = PRIORITY_SLA_META[n.priority] || PRIORITY_SLA_META.Medium;
                    return (
                      <div
                        key={n.id}
                        className="card"
                        style={{
                          cursor: 'pointer',
                          borderColor: !n.read ? '#3b82f6' : undefined,
                          background: !n.read ? 'rgba(59, 130, 246, 0.08)' : undefined,
                        }}
                        onClick={() => {
                          setNotifications(prev => prev.map(item => (item.id === n.id ? { ...item, read: true } : item)));
                          setSelectedId(n.issueId);
                        }}
                      >
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginBottom: 4 }}>
                          <span style={{ fontWeight: 700, fontSize: 14, display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                            {!n.read && <span style={{ width: 8, height: 8, borderRadius: '50%', background: '#3b82f6', display: 'inline-block' }} />}
                            {n.title}
                          </span>
                          <span className="badge" style={{ background: pm.bg, color: pm.color }}>{n.priority}</span>
                        </div>
                        <div style={{ fontSize: 13, color: 'var(--muted)' }}>{n.body}</div>
                        <div style={{ fontSize: 11, color: 'var(--muted)', marginTop: 6 }}>
                          {formatDeadline(n.timestamp)}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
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
