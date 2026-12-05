export interface AhlUser {
  uid: string;
  name: string;
  role: 'admin' | 'leader' | 'member' | 'intern';
  department: string;
  waNumber: string;
}

export interface SimpleUser {
  uid: string;
  name: string;
  department: string;
  role: string;
  isActive?: boolean;
}

export type IssueStatus = 'open' | 'assigned' | 'solution_proposed' | 'rejected' | 'accepted';

export interface VoiceUpIssue {
  id: string;
  reporterUid: string;
  reporterName: string;
  taskId: string;
  hrManagerUid: string;
  assignedHrUid: string | null;
  assignedHrName: string | null;
  title: string;
  description: string;
  priority: 'High' | 'Medium' | 'Low';
  status: IssueStatus;
  proposedSolution: string | null;
  rejectionReason: string | null;
  proposedAt: string | null;
  rejectedAt: string | null;
  acceptedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface VoiceUpHistory {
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

export interface VoiceUpConfig {
  configured: boolean;
  hrManagerUid: string | null;
  hrManagerName: string | null;
}
