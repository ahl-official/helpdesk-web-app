export interface AhlUser {
  uid: string;
  name: string;
  role: 'admin' | 'leader' | 'member' | 'intern';
  department: string;
  waNumber: string;
  isHelpdeskAdmin?: boolean;
}

export interface SimpleUser {
  uid: string;
  name: string;
  department: string;
  role: string;
  isActive?: boolean;
}

export type IssueStatus = 'open' | 'assigned' | 'solution_proposed' | 'rejected' | 'accepted' | 'resolved' | 'deleted';

export type IssuePriority = 'Very High' | 'High' | 'Medium' | 'Low';

export interface HelpDeskIssue {
  id: string;
  reporterUid: string;
  reporterName: string;
  taskId: string;
  hrManagerUid: string;
  assignedHrUid: string | null;
  assignedHrName: string | null;
  title: string;
  description: string;
  priority: IssuePriority;
  slaHours?: number;
  resolutionDeadline?: string | null;
  effectiveDeadline?: string | null;
  slaRemainingSeconds?: number | null;
  slaPausedSeconds?: number;
  slaTimerState?: 'running' | 'paused' | 'overdue' | 'resolved' | 'deleted';
  slaPausedAt?: string | null;
  slaResumedAt?: string | null;
  status: IssueStatus;
  proposedSolution: string | null;
  rejectionReason: string | null;
  proposedAt: string | null;
  rejectedAt: string | null;
  acceptedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface HelpDeskHistory {
  id: string;
  issueId: string;
  action: string;
  actorUid: string;
  actorName: string;
  fromStatus: string | null;
  toStatus: string | null;
  note: string | null;
  createdAt: string;
}

export interface HelpDeskConfig {
  configured: boolean;
  hrManagerUid: string | null;
  hrManagerName: string | null;
}
