import { useState, useEffect } from 'react';
import { useConfig, useUpdateConfig } from '../hooks/useConfig';
import type { ConfigEntry } from '../api';

interface ConfigRowState {
  value: unknown;
  dirty: boolean;
}

export default function Config() {
  const { data, isLoading, error } = useConfig();
  const updateConfig = useUpdateConfig();
  const entries = data?.config ?? [];

  const [rowStates, setRowStates] = useState<Record<string, ConfigRowState>>({});

  // Sync row states when entries load/change
  useEffect(() => {
    if (entries.length === 0) return;
    setRowStates((prev) => {
      const next: Record<string, ConfigRowState> = {};
      for (const entry of entries) {
        // Keep dirty local edits, reset clean rows to server value
        if (prev[entry.key]?.dirty) {
          next[entry.key] = prev[entry.key];
        } else {
          next[entry.key] = { value: entry.value, dirty: false };
        }
      }
      return next;
    });
  }, [entries]);

  function handleChange(key: string, newValue: unknown) {
    setRowStates((prev) => ({
      ...prev,
      [key]: { ...prev[key], value: newValue, dirty: true },
    }));
  }

  function handleSave(key: string) {
    const state = rowStates[key];
    if (!state || !state.dirty) return;

    updateConfig.mutate(
      { key, value: state.value },
      {
        onSuccess: () => {
          setRowStates((prev) => ({
            ...prev,
            [key]: { ...prev[key], dirty: false },
          }));
        },
      },
    );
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

      {error && <div className="error-msg">{error.message}</div>}
      {updateConfig.error && <div className="error-msg">{updateConfig.error.message}</div>}

      {isLoading ? (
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
                  disabled={!state?.dirty || updateConfig.isPending}
                  onClick={() => handleSave(entry.key)}
                >
                  {updateConfig.isPending ? 'Saving...' : 'Save'}
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
