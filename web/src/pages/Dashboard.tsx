import { useHealth } from '../hooks/useHealth';
import { useStats } from '../hooks/useStats';
import type { StatsResponse } from '../api';
import Badge from '../components/Badge';

const SEVERITY_ORDER = ['critical', 'high', 'medium', 'low'];
const TYPE_ORDER = ['bug', 'feature', 'question', 'config-error', 'documentation', 'duplicate'];

function timeAgo(dateStr: string) {
  const diff = Date.now() - new Date(dateStr).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}

function getTriageField(triageResult: Record<string, unknown> | null, field: string): string | null {
  if (!triageResult) return null;
  // Handle both flat and nested classification shapes
  const direct = triageResult[field];
  if (typeof direct === 'string') return direct;
  const classification = triageResult.classification as Record<string, unknown> | undefined;
  if (classification && typeof classification[field] === 'string') return classification[field] as string;
  return null;
}

function BarChart({ data, order, colorMap }: {
  data: Record<string, number>;
  order?: string[];
  colorMap?: Record<string, string>;
}) {
  const entries = order
    ? order.filter((k) => data[k] != null).map((k) => [k, data[k]] as const)
    : Object.entries(data).sort(([, a], [, b]) => b - a);
  const max = Math.max(...entries.map(([, v]) => v), 1);

  return (
    <div className="dash-bar-chart">
      {entries.map(([label, value]) => (
        <div key={label} className="dash-bar-row">
          <span className="dash-bar-label">{label}</span>
          <div className="dash-bar-track">
            <div
              className="dash-bar-fill"
              style={{
                width: `${(value / max) * 100}%`,
                backgroundColor: colorMap?.[label] || '#0969da',
              }}
            />
          </div>
          <span className="dash-bar-value">{value}</span>
        </div>
      ))}
    </div>
  );
}

function SparkLine({ data }: { data: Array<{ date: string; count: number }> }) {
  if (data.length === 0) return <span className="text-muted">No data</span>;
  const max = Math.max(...data.map((d) => d.count), 1);
  const barWidth = Math.max(4, Math.floor(100 / data.length) - 1);

  return (
    <div className="dash-spark" title={`${data.length} days, max ${max}/day`}>
      {data.map((d) => (
        <div
          key={d.date}
          className="dash-spark-bar"
          style={{
            height: `${Math.max((d.count / max) * 100, 4)}%`,
            width: `${barWidth}%`,
          }}
          title={`${d.date}: ${d.count}`}
        />
      ))}
    </div>
  );
}

export default function Dashboard() {
  const { data: health } = useHealth();
  const { data: stats, isLoading, error } = useStats();

  if (isLoading) return <div className="loading">Loading dashboard...</div>;

  const s = stats as StatsResponse | undefined;

  const severityColors: Record<string, string> = {
    critical: '#cf222e', high: '#bc4c00', medium: '#9a6700', low: '#116329',
  };
  const typeColors: Record<string, string> = {
    bug: '#cf222e', feature: '#0969da', question: '#8250df',
    'config-error': '#9a6700', documentation: '#57606a', duplicate: '#8b949e',
  };
  const trustColors: Record<string, string> = {
    core: '#8250df', regular: '#116329', occasional: '#0550ae', new: '#57606a',
  };

  return (
    <div className="page-container">
      <div className="page-header">
        <h2>Dashboard</h2>
        <p>System overview for anomalyco/opencode issue triage</p>
      </div>

      {error && <div className="error-msg">{(error as Error).message}</div>}

      {/* Status bar */}
      <div className="card mb-24" style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
        <span className={`status-dot ${health?.status || 'error'}`} />
        <span style={{ fontWeight: 600 }}>
          {health?.status === 'healthy' ? 'System Healthy' : health?.status === 'degraded' ? 'Degraded' : 'Unreachable'}
        </span>
        <span className="text-muted" style={{ marginLeft: 'auto', fontSize: 12 }}>
          DB: {health?.db ? 'Connected' : 'Disconnected'}
          {health?.timestamp && ` | ${new Date(health.timestamp).toLocaleTimeString()}`}
        </span>
      </div>

      {/* Key metrics */}
      <div className="stats-grid">
        <div className="stat-card">
          <div className="stat-label">Total Issues</div>
          <div className="stat-value">{s?.totals.issues ?? '–'}</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">Pending Approvals</div>
          <div className="stat-value">{s?.totals.pendingApprovals ?? '–'}</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">Contributors</div>
          <div className="stat-value">{s?.totals.users ?? '–'}</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">AI Confidence</div>
          <div className="stat-value">{s?.avgConfidence != null ? `${s.avgConfidence}%` : '–'}</div>
        </div>
      </div>

      {/* Issue volume sparkline */}
      {s?.issuesPerDay && s.issuesPerDay.length > 0 && (
        <div className="card mb-24">
          <div className="dash-section-header">
            <span className="dash-section-title">Issue Volume (30 days)</span>
            <span className="text-muted" style={{ fontSize: 12 }}>
              {s.issuesPerDay.reduce((sum, d) => sum + d.count, 0)} issues
            </span>
          </div>
          <SparkLine data={s.issuesPerDay} />
        </div>
      )}

      {/* Two-column layout */}
      <div className="dash-grid">
        {/* Left column */}
        <div className="dash-col">
          {/* By Type */}
          <div className="card mb-16">
            <div className="dash-section-header">
              <span className="dash-section-title">Issues by Type</span>
            </div>
            {s?.issuesByType && Object.keys(s.issuesByType).length > 0 ? (
              <BarChart data={s.issuesByType} order={TYPE_ORDER} colorMap={typeColors} />
            ) : (
              <span className="text-muted">No data</span>
            )}
          </div>

          {/* By Severity */}
          <div className="card mb-16">
            <div className="dash-section-header">
              <span className="dash-section-title">Issues by Severity</span>
              {s?.regressionCount ? (
                <span className="badge badge-critical">{s.regressionCount} regression{s.regressionCount > 1 ? 's' : ''}</span>
              ) : null}
            </div>
            {s?.issuesBySeverity && Object.keys(s.issuesBySeverity).length > 0 ? (
              <BarChart data={s.issuesBySeverity} order={SEVERITY_ORDER} colorMap={severityColors} />
            ) : (
              <span className="text-muted">No data</span>
            )}
          </div>

          {/* Top Components */}
          {s?.topComponents && s.topComponents.length > 0 && (
            <div className="card mb-16">
              <div className="dash-section-header">
                <span className="dash-section-title">Top Components</span>
              </div>
              <BarChart
                data={Object.fromEntries(s.topComponents.map((c) => [c.component, c.count]))}
              />
            </div>
          )}
        </div>

        {/* Right column */}
        <div className="dash-col">
          {/* Contributor Trust */}
          <div className="card mb-16">
            <div className="dash-section-header">
              <span className="dash-section-title">Contributors</span>
            </div>
            {s?.usersByTrustLevel && Object.keys(s.usersByTrustLevel).length > 0 ? (
              <BarChart
                data={s.usersByTrustLevel}
                order={['core', 'regular', 'occasional', 'new']}
                colorMap={trustColors}
              />
            ) : (
              <span className="text-muted">No data</span>
            )}
          </div>

          {/* Approval Queue */}
          <div className="card mb-16">
            <div className="dash-section-header">
              <span className="dash-section-title">Approval Queue</span>
            </div>
            {s?.approvalRate && Object.keys(s.approvalRate).length > 0 ? (
              <div className="dash-approval-summary">
                {Object.entries(s.approvalRate).map(([status, count]) => (
                  <div key={status} className="dash-approval-row">
                    <Badge type={status} />
                    <span className="dash-approval-count">{count}</span>
                  </div>
                ))}
              </div>
            ) : (
              <span className="text-muted">No actions yet</span>
            )}
          </div>

          {/* Quick Stats */}
          <div className="card mb-16">
            <div className="dash-section-header">
              <span className="dash-section-title">Signals</span>
            </div>
            <div className="dash-quick-stats">
              <div className="dash-quick-stat">
                <span className="text-secondary">Regressions detected</span>
                <strong>{s?.regressionCount ?? 0}</strong>
              </div>
              <div className="dash-quick-stat">
                <span className="text-secondary">Avg AI confidence</span>
                <strong>{s?.avgConfidence != null ? `${s.avgConfidence}%` : '–'}</strong>
              </div>
              <div className="dash-quick-stat">
                <span className="text-secondary">Pending review</span>
                <strong>{s?.totals.pendingApprovals ?? 0}</strong>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Recent Issues */}
      <div className="page-header" style={{ marginTop: 8 }}>
        <h2>Recent Issues</h2>
        <p>Latest issues received by the triage pipeline</p>
      </div>

      {!s?.recentIssues || s.recentIssues.length === 0 ? (
        <div className="empty-state">No issues received yet</div>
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
                <th>Received</th>
              </tr>
            </thead>
            <tbody>
              {s.recentIssues.map((issue) => {
                const type = getTriageField(issue.triageResult, 'type');
                const severity = getTriageField(issue.triageResult, 'severity');
                return (
                  <tr key={issue.id}>
                    <td className="text-muted">{issue.githubNumber}</td>
                    <td>
                      <a
                        href={`https://github.com/anomalyco/opencode/issues/${issue.githubNumber}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        style={{ fontWeight: 500 }}
                      >
                        {issue.title}
                      </a>
                    </td>
                    <td>{type ? <Badge type={type} /> : <span className="text-muted">–</span>}</td>
                    <td>{severity ? <Badge type={severity} /> : <span className="text-muted">–</span>}</td>
                    <td><Badge type={issue.triageStatus} /></td>
                    <td className="text-muted" style={{ whiteSpace: 'nowrap' }}>{timeAgo(issue.createdAt)}</td>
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
