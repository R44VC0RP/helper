import { useState, useEffect } from 'react';
import { fetchIssues, type Issue } from '../api';
import Badge from '../components/Badge';

export default function Issues() {
  const [issues, setIssues] = useState<Issue[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState('');
  const [expandedId, setExpandedId] = useState<number | null>(null);

  useEffect(() => {
    loadIssues();
  }, [statusFilter]);

  async function loadIssues() {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchIssues(statusFilter || undefined);
      setIssues(data.issues);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load issues');
    } finally {
      setLoading(false);
    }
  }

  function getTriageField(issue: Issue, field: string): string {
    const result = issue.triageResult as Record<string, unknown> | null;
    if (!result?.classification) return '';
    const classification = result.classification as Record<string, string>;
    return classification[field] || '';
  }

  function formatDate(dateStr: string) {
    return new Date(dateStr).toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
  }

  return (
    <div className="page-container">
      <div className="page-header">
        <h2>Issues</h2>
        <p>All triaged issues</p>
      </div>

      {error && <div className="error-msg">{error}</div>}

      <div className="filter-bar">
        <label className="text-secondary" style={{ fontSize: 13 }}>Status:</label>
        <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
          <option value="">All</option>
          <option value="pending">Pending</option>
          <option value="triaged">Triaged</option>
          <option value="escalated">Escalated</option>
          <option value="approved">Approved</option>
          <option value="acted">Acted</option>
        </select>
      </div>

      {loading ? (
        <div className="loading">Loading issues...</div>
      ) : issues.length === 0 ? (
        <div className="empty-state">No issues found</div>
      ) : (
        <div className="table-container">
          <table>
            <thead>
              <tr>
                <th>#</th>
                <th>Title</th>
                <th>Type</th>
                <th>Severity</th>
                <th>Status</th>
                <th>Labels</th>
                <th>Date</th>
              </tr>
            </thead>
            <tbody>
              {issues.map((issue) => {
                const issueType = getTriageField(issue, 'type');
                const severity = getTriageField(issue, 'severity');
                const isExpanded = expandedId === issue.id;

                return (
                  <tr key={issue.id}>
                    <td colSpan={7} style={{ padding: 0 }}>
                      <table style={{ width: '100%' }}>
                        <tbody>
                          <tr
                            className="clickable-row"
                            onClick={() => setExpandedId(isExpanded ? null : issue.id)}
                          >
                            <td style={{ width: 60 }}>{issue.githubNumber}</td>
                            <td>{issue.title}</td>
                            <td style={{ width: 110 }}>
                              {issueType && <Badge type={issueType} />}
                            </td>
                            <td style={{ width: 90 }}>
                              {severity && <Badge type={severity} />}
                            </td>
                            <td style={{ width: 100 }}>
                              <Badge type={issue.triageStatus} />
                            </td>
                            <td style={{ width: 150 }}>
                              {issue.labels.map((l) => (
                                <span key={l} className="flag-pill">{l}</span>
                              ))}
                            </td>
                            <td style={{ width: 110 }} className="text-muted">
                              {formatDate(issue.createdAt)}
                            </td>
                          </tr>
                          {isExpanded && (
                            <tr>
                              <td colSpan={7} style={{ padding: 0 }}>
                                <div className="detail-panel">
                                  <div className="detail-section">
                                    <h4>Triage Result</h4>
                                    <pre>
                                      {issue.triageResult
                                        ? JSON.stringify(issue.triageResult, null, 2)
                                        : 'No triage result available'}
                                    </pre>
                                  </div>
                                  {issue.body && (
                                    <div className="detail-section">
                                      <h4>Issue Body</h4>
                                      <pre>{issue.body}</pre>
                                    </div>
                                  )}
                                </div>
                              </td>
                            </tr>
                          )}
                        </tbody>
                      </table>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
