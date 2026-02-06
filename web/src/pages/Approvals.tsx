import { useState, useEffect } from 'react';
import { fetchApprovals, approveAction, rejectAction, type PendingAction } from '../api';
import Badge from '../components/Badge';

export default function Approvals() {
  const [actions, setActions] = useState<PendingAction[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState('pending');
  const [actingOn, setActingOn] = useState<number | null>(null);

  useEffect(() => {
    loadApprovals();
  }, [statusFilter]);

  async function loadApprovals() {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchApprovals(statusFilter || undefined);
      setActions(data.actions);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load approvals');
    } finally {
      setLoading(false);
    }
  }

  async function handleApprove(id: number) {
    setActingOn(id);
    try {
      await approveAction(id);
      await loadApprovals();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to approve');
    } finally {
      setActingOn(null);
    }
  }

  async function handleReject(id: number) {
    setActingOn(id);
    try {
      await rejectAction(id);
      await loadApprovals();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to reject');
    } finally {
      setActingOn(null);
    }
  }

  function formatDate(dateStr: string) {
    return new Date(dateStr).toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  }

  function summarizePayload(payload: Record<string, unknown>): string {
    if (payload.labels) {
      return `labels: ${(payload.labels as string[]).join(', ')}`;
    }
    if (payload.body) {
      const body = String(payload.body);
      return body.length > 80 ? body.slice(0, 80) + '...' : body;
    }
    return JSON.stringify(payload).slice(0, 80);
  }

  return (
    <div className="page-container">
      <div className="page-header">
        <h2>Approvals</h2>
        <p>Pending actions that require human review</p>
      </div>

      {error && <div className="error-msg">{error}</div>}

      <div className="filter-bar">
        <label className="text-secondary" style={{ fontSize: 13 }}>Status:</label>
        <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
          <option value="pending">Pending</option>
          <option value="all">All</option>
          <option value="executed">Executed</option>
          <option value="rejected">Rejected</option>
        </select>
      </div>

      {loading ? (
        <div className="loading">Loading approvals...</div>
      ) : actions.length === 0 ? (
        <div className="empty-state">No approvals found</div>
      ) : (
        <div className="table-container">
          <table>
            <thead>
              <tr>
                <th>ID</th>
                <th>Issue</th>
                <th>Action Type</th>
                <th>Payload</th>
                <th>Status</th>
                <th>Created</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {actions.map((action) => (
                <tr key={action.id}>
                  <td>{action.id}</td>
                  <td>#{action.issueId}</td>
                  <td>
                    <Badge type={action.actionType} />
                  </td>
                  <td>
                    <span className="payload-preview" title={JSON.stringify(action.payload, null, 2)}>
                      {summarizePayload(action.payload)}
                    </span>
                  </td>
                  <td>
                    <Badge type={action.status} />
                  </td>
                  <td className="text-muted">{formatDate(action.createdAt)}</td>
                  <td>
                    {action.status === 'pending' ? (
                      <div className="action-buttons">
                        <button
                          className="btn-primary btn-sm"
                          disabled={actingOn === action.id}
                          onClick={() => handleApprove(action.id)}
                        >
                          Approve
                        </button>
                        <button
                          className="btn-danger btn-sm"
                          disabled={actingOn === action.id}
                          onClick={() => handleReject(action.id)}
                        >
                          Reject
                        </button>
                      </div>
                    ) : (
                      <span className="text-muted">--</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
