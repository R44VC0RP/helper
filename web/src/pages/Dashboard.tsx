import { useState, useEffect } from 'react';
import { fetchHealth, fetchIssues, fetchUsers, fetchApprovals } from '../api';

export default function Dashboard() {
  const [health, setHealth] = useState<{ status: string; db: boolean; timestamp: string } | null>(null);
  const [issueCount, setIssueCount] = useState(0);
  const [pendingCount, setPendingCount] = useState(0);
  const [userCount, setUserCount] = useState(0);
  const [avgKarma, setAvgKarma] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    async function load() {
      try {
        const [h, issues, users, approvals] = await Promise.all([
          fetchHealth().catch(() => null),
          fetchIssues().catch(() => ({ issues: [], count: 0 })),
          fetchUsers().catch(() => ({ users: [], count: 0 })),
          fetchApprovals('pending').catch(() => ({ actions: [], count: 0 })),
        ]);

        setHealth(h);
        setIssueCount(issues.count);
        setPendingCount(approvals.count);
        setUserCount(users.count);

        if (users.users.length > 0) {
          const total = users.users.reduce((sum, u) => sum + u.karmaScore, 0);
          setAvgKarma(Math.round(total / users.users.length));
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to load dashboard');
      } finally {
        setLoading(false);
      }
    }
    load();
  }, []);

  if (loading) return <div className="loading">Loading dashboard...</div>;

  return (
    <div className="page-container">
      <div className="page-header">
        <h2>Dashboard</h2>
        <p>System overview and summary statistics</p>
      </div>

      {error && <div className="error-msg">{error}</div>}

      <div className="card mb-24" style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
        <span className={`status-dot ${health?.status || 'error'}`} />
        <span style={{ fontWeight: 600 }}>
          System Status: {health?.status === 'healthy' ? 'Healthy' : health?.status === 'degraded' ? 'Degraded' : 'Unreachable'}
        </span>
        <span className="text-muted" style={{ marginLeft: 'auto', fontSize: 12 }}>
          DB: {health?.db ? 'Connected' : 'Disconnected'}
          {health?.timestamp && ` | ${new Date(health.timestamp).toLocaleTimeString()}`}
        </span>
      </div>

      <div className="stats-grid">
        <div className="stat-card">
          <div className="stat-label">Issues Triaged</div>
          <div className="stat-value">{issueCount}</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">Pending Approvals</div>
          <div className="stat-value">{pendingCount}</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">Active Users</div>
          <div className="stat-value">{userCount}</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">Avg Karma</div>
          <div className="stat-value">{avgKarma}</div>
        </div>
      </div>
    </div>
  );
}
