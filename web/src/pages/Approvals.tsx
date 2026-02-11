import { useState } from 'react';
import { useQueryState, parseAsString } from 'nuqs';
import { useApprovals, useApproveAction, useRejectAction } from '../hooks/useApprovals';
import type { PendingAction } from '../api';
import Badge from '../components/Badge';

interface TriageData {
  tldr?: string;
  type?: string;
  severity?: string;
  confidence?: number;
  explanation?: string;
  related_issues?: Array<{ number: number; title: string; state: string; relationship: string; note: string }>;
  related_prs?: Array<{ number: number; title: string; state: string; relevance: string }>;
  code_references?: Array<{ file: string; line?: number; description: string }>;
  recommended_action?: string;
  recommendation_reason?: string;
  draft_comment?: string;
  possibly_recent_regression?: boolean;
  is_user_specific?: boolean;
  component?: string;
  suggested_labels?: string[];
  // Legacy compat
  classification?: { type?: string; severity?: string; component?: string; suggested_labels?: string[] };
  summary?: string;
}

function getTriageData(action: PendingAction): TriageData | null {
  if (!action.triageResult) return null;
  return action.triageResult as unknown as TriageData;
}

// Handle both old and new schema
function getType(t: TriageData) { return t.type || t.classification?.type; }
function getSeverity(t: TriageData) { return t.severity || t.classification?.severity; }
function getComponent(t: TriageData) { return t.component || t.classification?.component; }
function getTldr(t: TriageData) { return t.tldr || t.summary || t.explanation; }
function getLabels(t: TriageData) { return t.suggested_labels || t.classification?.suggested_labels || []; }

export default function Approvals() {
  const [status, setStatus] = useQueryState('status', parseAsString.withDefault('pending').withOptions({ history: 'replace' }));
  const [expandedId, setExpandedId] = useState<number | null>(null);

  const { data, isLoading, error } = useApprovals(status || undefined);
  const actions = data?.actions ?? [];

  const approve = useApproveAction();
  const reject = useRejectAction();

  function formatDate(dateStr: string) {
    return new Date(dateStr).toLocaleDateString('en-US', {
      month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit',
    });
  }

  function renderActionCard(action: PendingAction) {
    const triage = getTriageData(action);
    const issueNumber = action.issueGithubNumber ?? (action.payload.issue_number as number | undefined);
    const isExpanded = expandedId === action.id;
    const isMutating = approve.isPending || reject.isPending;

    return (
      <div key={action.id} className="approval-card">
        <div className="approval-card-main">
          <div className="approval-card-left">
            {/* Header */}
            <div className="approval-card-header">
              <a
                href={`https://github.com/anomalyco/opencode/issues/${issueNumber}`}
                target="_blank"
                rel="noopener noreferrer"
                className="approval-issue-number"
              >
                #{issueNumber}
              </a>
              <span className="approval-issue-title">
                {action.issueTitle || 'Unknown issue'}
              </span>
            </div>

            {/* Badges row */}
            <div className="approval-meta-row">
              {triage && getType(triage) && <Badge type={getType(triage)!} />}
              {triage && getSeverity(triage) && <Badge type={getSeverity(triage)!} />}
              {triage && getComponent(triage) && (
                <span className="approval-component">{getComponent(triage)}</span>
              )}
              {triage?.confidence != null && (
                <span className="approval-confidence">
                  {Math.round(triage.confidence * 100)}% confidence
                </span>
              )}
              {triage?.possibly_recent_regression && (
                <Badge type="regression" />
              )}
              <Badge type={action.status} />
            </div>

            {/* TL;DR */}
            {triage && getTldr(triage) && (
              <p className="approval-tldr">{getTldr(triage)}</p>
            )}

            {/* Recommendation */}
            {triage?.recommended_action && (
              <div className="approval-recommendation">
                <Badge type={triage.recommended_action} />
                {triage.recommendation_reason && (
                  <span className="text-secondary">{triage.recommendation_reason}</span>
                )}
              </div>
            )}

            {/* Related Issues */}
            {triage?.related_issues && triage.related_issues.length > 0 && (
              <div className="approval-section">
                <span className="approval-section-label">Related Issues</span>
                <div>
                  {triage.related_issues.map((ri) => (
                    <a
                      key={ri.number}
                      href={`https://github.com/anomalyco/opencode/issues/${ri.number}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="approval-related-link"
                    >
                      #{ri.number} <span className="text-muted">({ri.relationship}{ri.state === 'closed' ? ', closed' : ''})</span>
                    </a>
                  ))}
                </div>
              </div>
            )}

            {/* Code References */}
            {triage?.code_references && triage.code_references.length > 0 && (
              <div className="approval-section">
                <span className="approval-section-label">Code References</span>
                {triage.code_references.map((ref, i) => (
                  <code key={i} className="approval-code-ref">
                    {ref.file}{ref.line ? `:${ref.line}` : ''} — {ref.description}
                  </code>
                ))}
              </div>
            )}

            {/* Proposed action */}
            {action.actionType === 'label' && getLabels(triage || {}).length > 0 && (
              <div className="approval-section">
                <span className="approval-section-label">Suggested Labels</span>
                <div className="approval-labels">
                  {getLabels(triage || {}).map((label) => (
                    <span key={label} className="approval-label-pill">{label}</span>
                  ))}
                </div>
              </div>
            )}

            {action.actionType === 'comment' && (
              <div className="approval-section">
                <span className="approval-section-label">Draft Comment Preview</span>
                <div className="approval-draft-comment">
                  {String(action.payload.body || '').slice(0, 200)}
                  {String(action.payload.body || '').length > 200 ? '...' : ''}
                </div>
              </div>
            )}

            <button
              className="approval-expand-btn"
              onClick={() => setExpandedId(isExpanded ? null : action.id)}
            >
              {isExpanded ? 'Hide details' : 'Show details'}
            </button>

            {isExpanded && (
              <div className="detail-panel" style={{ marginTop: 12 }}>
                {triage?.explanation && (
                  <div className="approval-detail-section">
                    <h4>Explanation</h4>
                    <p>{triage.explanation}</p>
                  </div>
                )}
                {triage?.draft_comment && (
                  <div className="approval-detail-section">
                    <h4>Draft Comment (ready to post)</h4>
                    <div className="approval-draft-block">{triage.draft_comment}</div>
                  </div>
                )}
                <details style={{ marginTop: 12 }}>
                  <summary style={{ cursor: 'pointer', fontSize: 12, color: '#8b949e' }}>Raw triage JSON</summary>
                  <pre style={{ marginTop: 8, fontSize: 11, background: '#f6f8fa', padding: 12, borderRadius: 6, overflow: 'auto' }}>
                    {JSON.stringify(action.triageResult, null, 2)}
                  </pre>
                </details>
              </div>
            )}
          </div>

          <div className="approval-card-right">
            <span className="text-muted" style={{ fontSize: 12 }}>{formatDate(action.createdAt)}</span>
            {action.status === 'pending' ? (
              <div className="action-buttons" style={{ flexDirection: 'column' }}>
                <button
                  className="btn-primary btn-sm"
                  disabled={isMutating}
                  onClick={() => approve.mutate(action.id)}
                >
                  Approve
                </button>
                <button
                  className="btn-danger btn-sm"
                  disabled={isMutating}
                  onClick={() => reject.mutate(action.id)}
                >
                  Reject
                </button>
              </div>
            ) : (
              <Badge type={action.status} />
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="page-container">
      <div className="page-header">
        <h2>Approvals</h2>
        <p>Pending actions that require human review</p>
      </div>

      {error && <div className="error-msg">{error.message}</div>}
      {approve.error && <div className="error-msg">{approve.error.message}</div>}
      {reject.error && <div className="error-msg">{reject.error.message}</div>}

      <div className="filter-bar">
        <label className="text-secondary" style={{ fontSize: 13 }}>Status:</label>
        <select value={status} onChange={(e) => setStatus(e.target.value || null)}>
          <option value="pending">Pending</option>
          <option value="all">All</option>
          <option value="executed">Executed</option>
          <option value="rejected">Rejected</option>
        </select>
      </div>

      {isLoading ? (
        <div className="loading">Loading approvals...</div>
      ) : actions.length === 0 ? (
        <div className="empty-state">No approvals found</div>
      ) : (
        <div className="approval-list">
          {actions.map((action) => renderActionCard(action))}
        </div>
      )}
    </div>
  );
}
