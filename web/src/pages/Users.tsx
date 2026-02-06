import { useState, useEffect } from 'react';
import { fetchUsers, fetchUser, addUserNote, type User, type UserNote, type KarmaEvent } from '../api';
import Badge from '../components/Badge';

interface UserDetail {
  user: User;
  notes: UserNote[];
  karma_history: KarmaEvent[];
}

export default function Users() {
  const [users, setUsers] = useState<User[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [expandedLogin, setExpandedLogin] = useState<string | null>(null);
  const [userDetail, setUserDetail] = useState<UserDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);

  // Note form
  const [noteAuthor, setNoteAuthor] = useState('');
  const [noteContent, setNoteContent] = useState('');
  const [noteType, setNoteType] = useState('observation');
  const [noteSubmitting, setNoteSubmitting] = useState(false);

  useEffect(() => {
    loadUsers();
  }, []);

  async function loadUsers() {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchUsers();
      setUsers(data.users);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load users');
    } finally {
      setLoading(false);
    }
  }

  async function toggleExpand(login: string) {
    if (expandedLogin === login) {
      setExpandedLogin(null);
      setUserDetail(null);
      return;
    }
    setExpandedLogin(login);
    setDetailLoading(true);
    try {
      const detail = await fetchUser(login);
      setUserDetail(detail);
    } catch {
      setUserDetail(null);
    } finally {
      setDetailLoading(false);
    }
  }

  async function handleAddNote(login: string) {
    if (!noteAuthor.trim() || !noteContent.trim()) return;
    setNoteSubmitting(true);
    try {
      await addUserNote(login, {
        author: noteAuthor,
        content: noteContent,
        note_type: noteType,
      });
      // Refresh detail
      const detail = await fetchUser(login);
      setUserDetail(detail);
      setNoteAuthor('');
      setNoteContent('');
      setNoteType('observation');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to add note');
    } finally {
      setNoteSubmitting(false);
    }
  }

  function formatDate(dateStr: string | null) {
    if (!dateStr) return '--';
    return new Date(dateStr).toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
  }

  function getRepoStatField(user: User, field: string): string {
    const stats = user.repoStats as Record<string, unknown> | null;
    if (!stats) return '--';
    const val = stats[field];
    return val !== undefined && val !== null ? String(val) : '--';
  }

  function getQualityField(user: User, field: string): string {
    const signals = user.qualitySignals as Record<string, unknown> | null;
    if (!signals) return '--';
    const val = signals[field];
    return val !== undefined && val !== null ? String(Number(val).toFixed(2)) : '--';
  }

  return (
    <div className="page-container">
      <div className="page-header">
        <h2>Users</h2>
        <p>Indexed GitHub users and trust profiles</p>
      </div>

      {error && <div className="error-msg">{error}</div>}

      {loading ? (
        <div className="loading">Loading users...</div>
      ) : users.length === 0 ? (
        <div className="empty-state">No users found</div>
      ) : (
        <div className="table-container">
          <table>
            <thead>
              <tr>
                <th>Login</th>
                <th>Trust Level</th>
                <th>Karma</th>
                <th>Issues</th>
                <th>PRs</th>
                <th>AI Score</th>
                <th>Flags</th>
                <th>Last Indexed</th>
              </tr>
            </thead>
            <tbody>
              {users.map((user) => {
                const isExpanded = expandedLogin === user.githubLogin;
                return (
                  <tr key={user.id}>
                    <td colSpan={8} style={{ padding: 0 }}>
                      <table style={{ width: '100%' }}>
                        <tbody>
                          <tr
                            className="clickable-row"
                            onClick={() => toggleExpand(user.githubLogin)}
                          >
                            <td style={{ fontWeight: 600 }}>{user.githubLogin}</td>
                            <td style={{ width: 110 }}>
                              <Badge type={user.trustLevel} />
                            </td>
                            <td style={{ width: 70 }}>{user.karmaScore}</td>
                            <td style={{ width: 70 }}>{getRepoStatField(user, 'total_issues')}</td>
                            <td style={{ width: 70 }}>{getRepoStatField(user, 'total_prs')}</td>
                            <td style={{ width: 80 }}>{getQualityField(user, 'ai_likelihood_score')}</td>
                            <td style={{ width: 150 }}>
                              {user.flags.length > 0
                                ? user.flags.map((f) => (
                                    <span key={f} className="flag-pill">{f}</span>
                                  ))
                                : <span className="text-muted">--</span>
                              }
                            </td>
                            <td style={{ width: 110 }} className="text-muted">
                              {formatDate(user.lastIndexedAt)}
                            </td>
                          </tr>
                          {isExpanded && (
                            <tr>
                              <td colSpan={8} style={{ padding: 0 }}>
                                <div className="detail-panel">
                                  {detailLoading ? (
                                    <div className="loading">Loading user details...</div>
                                  ) : userDetail ? (
                                    <>
                                      {userDetail.user.profileData && (
                                        <div className="detail-section">
                                          <h4>Profile Data</h4>
                                          <pre>{JSON.stringify(userDetail.user.profileData, null, 2)}</pre>
                                        </div>
                                      )}
                                      {userDetail.user.repoStats && (
                                        <div className="detail-section">
                                          <h4>Repo Stats</h4>
                                          <pre>{JSON.stringify(userDetail.user.repoStats, null, 2)}</pre>
                                        </div>
                                      )}
                                      {userDetail.user.environment && (
                                        <div className="detail-section">
                                          <h4>Environment</h4>
                                          <pre>{JSON.stringify(userDetail.user.environment, null, 2)}</pre>
                                        </div>
                                      )}
                                      {userDetail.user.qualitySignals && (
                                        <div className="detail-section">
                                          <h4>Quality Signals</h4>
                                          <pre>{JSON.stringify(userDetail.user.qualitySignals, null, 2)}</pre>
                                        </div>
                                      )}

                                      <div className="detail-section">
                                        <h4>Notes ({userDetail.notes.length})</h4>
                                        {userDetail.notes.length > 0 ? (
                                          <div style={{ marginBottom: 12 }}>
                                            {userDetail.notes.map((note) => (
                                              <div key={note.id} className="card mb-8">
                                                <div className="flex-row mb-8">
                                                  <span style={{ fontWeight: 600, fontSize: 13 }}>{note.author}</span>
                                                  <Badge type={note.noteType} />
                                                  <span className="text-muted" style={{ fontSize: 12, marginLeft: 'auto' }}>
                                                    {formatDate(note.createdAt)}
                                                  </span>
                                                </div>
                                                <div style={{ fontSize: 13 }}>{note.content}</div>
                                              </div>
                                            ))}
                                          </div>
                                        ) : (
                                          <p className="text-muted mb-16" style={{ fontSize: 13 }}>No notes yet</p>
                                        )}

                                        <div className="card">
                                          <h4 style={{ marginBottom: 12 }}>Add Note</h4>
                                          <div className="form-inline" style={{ flexWrap: 'wrap' }}>
                                            <div className="form-group" style={{ minWidth: 120 }}>
                                              <label>Author</label>
                                              <input
                                                value={noteAuthor}
                                                onChange={(e) => setNoteAuthor(e.target.value)}
                                                placeholder="Your name"
                                              />
                                            </div>
                                            <div className="form-group" style={{ minWidth: 100 }}>
                                              <label>Type</label>
                                              <select value={noteType} onChange={(e) => setNoteType(e.target.value)}>
                                                <option value="observation">observation</option>
                                                <option value="warning">warning</option>
                                                <option value="commendation">commendation</option>
                                                <option value="system">system</option>
                                              </select>
                                            </div>
                                            <div className="form-group" style={{ flex: 1, minWidth: 200 }}>
                                              <label>Content</label>
                                              <input
                                                value={noteContent}
                                                onChange={(e) => setNoteContent(e.target.value)}
                                                placeholder="Note content"
                                              />
                                            </div>
                                            <button
                                              className="btn-primary btn-sm"
                                              disabled={noteSubmitting || !noteAuthor.trim() || !noteContent.trim()}
                                              onClick={() => handleAddNote(user.githubLogin)}
                                            >
                                              {noteSubmitting ? 'Saving...' : 'Add'}
                                            </button>
                                          </div>
                                        </div>
                                      </div>

                                      {userDetail.karma_history.length > 0 && (
                                        <div className="detail-section mt-16">
                                          <h4>Karma History (last {userDetail.karma_history.length})</h4>
                                          <pre>{JSON.stringify(userDetail.karma_history, null, 2)}</pre>
                                        </div>
                                      )}
                                    </>
                                  ) : (
                                    <div className="text-muted">Failed to load user details</div>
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
