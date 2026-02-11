import React, { useState, useEffect } from 'react';
import { useQueryState, parseAsString } from 'nuqs';
import { useUsers, useUser, useAddUserNote } from '../hooks/useUsers';
import type { User } from '../api';
import Badge from '../components/Badge';

export default function Users() {
  const [trustLevel, setTrustLevel] = useQueryState('trustLevel', parseAsString.withDefault('').withOptions({ history: 'replace' }));
  const [search, setSearch] = useQueryState('search', parseAsString.withDefault('').withOptions({ history: 'replace' }));
  const [searchInput, setSearchInput] = useState(search);
  const [expandedLogin, setExpandedLogin] = useState<string | null>(null);

  // Note form
  const [noteAuthor, setNoteAuthor] = useState('');
  const [noteContent, setNoteContent] = useState('');
  const [noteType, setNoteType] = useState('observation');

  useEffect(() => {
    const t = setTimeout(() => setSearch(searchInput || null), 300);
    return () => clearTimeout(t);
  }, [searchInput]);

  const { data, isLoading, error } = useUsers(trustLevel || undefined, search || undefined);
  const users = data?.users ?? [];

  const { data: userDetail, isLoading: detailLoading } = useUser(expandedLogin ?? '');
  const addNote = useAddUserNote();

  function toggleExpand(login: string) {
    setExpandedLogin(expandedLogin === login ? null : login);
  }

  function handleAddNote(login: string) {
    if (!noteAuthor.trim() || !noteContent.trim()) return;
    addNote.mutate(
      { login, data: { author: noteAuthor, content: noteContent, note_type: noteType } },
      {
        onSuccess: () => {
          setNoteAuthor('');
          setNoteContent('');
          setNoteType('observation');
        },
      },
    );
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

      {error && <div className="error-msg">{error.message}</div>}
      {addNote.error && <div className="error-msg">{addNote.error.message}</div>}

      <div className="filter-bar">
        <label className="text-secondary" style={{ fontSize: 13 }}>Trust Level:</label>
        <select value={trustLevel} onChange={(e) => setTrustLevel(e.target.value || null)}>
          <option value="">All</option>
          <option value="high">High</option>
          <option value="medium">Medium</option>
          <option value="low">Low</option>
          <option value="unknown">Unknown</option>
        </select>
        <input
          type="text"
          placeholder="Search users..."
          value={searchInput}
          onChange={(e) => setSearchInput(e.target.value)}
          style={{ marginLeft: 12, flex: 1, maxWidth: 300 }}
        />
      </div>

      {isLoading ? (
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
                  <React.Fragment key={user.id}>
                    <tr
                      className="clickable-row"
                      onClick={() => toggleExpand(user.githubLogin)}
                    >
                      <td style={{ fontWeight: 600 }}>{user.githubLogin}</td>
                      <td>
                        <Badge type={user.trustLevel} />
                      </td>
                      <td>{user.karmaScore}</td>
                      <td>{getRepoStatField(user, 'total_issues')}</td>
                      <td>{getRepoStatField(user, 'total_prs')}</td>
                      <td>{getQualityField(user, 'ai_likelihood_score')}</td>
                      <td>
                        {user.flags.length > 0
                          ? user.flags.map((f) => (
                              <span key={f} className="flag-pill">{f}</span>
                            ))
                          : <span className="text-muted">--</span>
                        }
                      </td>
                      <td className="text-muted">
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
                                        disabled={addNote.isPending || !noteAuthor.trim() || !noteContent.trim()}
                                        onClick={() => handleAddNote(user.githubLogin)}
                                      >
                                        {addNote.isPending ? 'Saving...' : 'Add'}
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
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
