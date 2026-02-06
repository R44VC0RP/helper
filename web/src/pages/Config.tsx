import { useState, useEffect } from 'react';
import { fetchConfig, updateConfig, type ConfigEntry } from '../api';

interface ConfigRowState {
  value: unknown;
  dirty: boolean;
  saving: boolean;
}

export default function Config() {
  const [entries, setEntries] = useState<ConfigEntry[]>([]);
  const [rowStates, setRowStates] = useState<Record<string, ConfigRowState>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    loadConfig();
  }, []);

  async function loadConfig() {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchConfig();
      setEntries(data.config);
      const states: Record<string, ConfigRowState> = {};
      for (const entry of data.config) {
        states[entry.key] = { value: entry.value, dirty: false, saving: false };
      }
      setRowStates(states);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load config');
    } finally {
      setLoading(false);
    }
  }

  function handleChange(key: string, newValue: unknown) {
    setRowStates((prev) => ({
      ...prev,
      [key]: { ...prev[key], value: newValue, dirty: true },
    }));
  }

  async function handleSave(key: string) {
    const state = rowStates[key];
    if (!state || !state.dirty) return;

    setRowStates((prev) => ({
      ...prev,
      [key]: { ...prev[key], saving: true },
    }));

    try {
      await updateConfig(key, state.value);
      setRowStates((prev) => ({
        ...prev,
        [key]: { ...prev[key], dirty: false, saving: false },
      }));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save config');
      setRowStates((prev) => ({
        ...prev,
        [key]: { ...prev[key], saving: false },
      }));
    }
  }

  function renderValueEditor(entry: ConfigEntry) {
    const state = rowStates[entry.key];
    if (!state) return null;
    const value = state.value;

    if (typeof value === 'boolean') {
      return (
        <label className="toggle-switch">
          <input
            type="checkbox"
            checked={value}
            onChange={(e) => handleChange(entry.key, e.target.checked)}
          />
          <span className="toggle-slider" />
        </label>
      );
    }

    if (typeof value === 'number') {
      return (
        <input
          type="number"
          value={value}
          onChange={(e) => handleChange(entry.key, Number(e.target.value))}
        />
      );
    }

    if (typeof value === 'string') {
      return (
        <input
          type="text"
          value={value}
          onChange={(e) => handleChange(entry.key, e.target.value)}
        />
      );
    }

    // For objects/arrays, show as JSON text
    return (
      <input
        type="text"
        value={JSON.stringify(value)}
        onChange={(e) => {
          try {
            handleChange(entry.key, JSON.parse(e.target.value));
          } catch {
            // Keep as string while user is typing invalid JSON
            handleChange(entry.key, e.target.value);
          }
        }}
      />
    );
  }

  return (
    <div className="page-container">
      <div className="page-header">
        <h2>Config</h2>
        <p>Runtime configuration values</p>
      </div>

      {error && <div className="error-msg">{error}</div>}

      {loading ? (
        <div className="loading">Loading config...</div>
      ) : entries.length === 0 ? (
        <div className="empty-state">No config entries found</div>
      ) : (
        <div className="card" style={{ padding: 0 }}>
          {entries.map((entry) => {
            const state = rowStates[entry.key];
            return (
              <div key={entry.key} className="config-row">
                <div className="config-key">{entry.key}</div>
                <div className="config-value">
                  {renderValueEditor(entry)}
                </div>
                <button
                  className={state?.dirty ? 'btn-primary btn-sm' : 'btn-secondary btn-sm'}
                  disabled={!state?.dirty || state?.saving}
                  onClick={() => handleSave(entry.key)}
                >
                  {state?.saving ? 'Saving...' : 'Save'}
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
