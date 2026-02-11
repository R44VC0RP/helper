import { useState, useEffect } from 'react';
import { useQueryState, parseAsString } from 'nuqs';
import { useIssues } from '../hooks/useIssues';
import type { Issue } from '../api';
import Badge from '../components/Badge';

export default function Issues() {
  const [status, setStatus] = useQueryState('status', parseAsString.withDefault('').withOptions({ history: 'replace' }));
  const [search, setSearch] = useQueryState('search', parseAsString.withDefault('').withOptions({ history: 'replace' }));
  const [searchInput, setSearchInput] = useState(search);
  const [expandedId, setExpandedId] = useState<number | null>(null);

  useEffect(() => {
    const t = setTimeout(() => setSearch(searchInput || null), 300);
    return () => clearTimeout(t);
  }, [searchInput]);

  const { data, isLoading, error } = useIssues(status || undefined, search || undefined);
  const issues = data?.issues ?? [];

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

      {error && <div className="error-msg">{error.message}</div>}

      <div className="filter-bar">
        <label className="text-secondary" style={{ fontSize: 13 }}>Status:</label>
        <select value={status} onChange={(e) => setStatus(e.target.value || null)}>
          <option value="">All</option>
          <option value="pending">Pending</option>
          <option value="triaged">Triaged</option>
          <option value="escalated">Escalated</option>
          <option value="approved">Approved</option>
          <option value="acted">Acted</option>
        </select>
        <input
          type="text"
          placeholder="Search issues..."
          value={searchInput}
          onChange={(e) => setSearchInput(e.target.value)}
          style={{ marginLeft: 12, flex: 1, maxWidth: 300 }}
        />
      </div>

      {isLoading ? (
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
