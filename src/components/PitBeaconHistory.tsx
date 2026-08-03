import {
  usePitContext,
} from './PitBeaconPanel';

export default function PitBeaconHistory() {
  const { workflow, clearHistory, historyError } = usePitContext();
  const history = [...workflow.history].sort(
    (left, right) =>
      new Date(right.timestamp).getTime() - new Date(left.timestamp).getTime(),
  );

  return (
    <main className="history-page">
      <div className="history-heading">
        <div>
          <span className="eyebrow">PitBeacon audit trail</span>
          <h1>Match history</h1>
          <p>Submitted checklists are synchronized with the pit backend and saved on this device.</p>
        </div>
        <div className="history-actions">
          <span className="tool-count">{history.length} records</span>
          <button
            className="history-clear-button"
            type="button"
            onClick={() => void clearHistory()}
            disabled={history.length === 0}
          >
            Clear History
          </button>
        </div>
      </div>

      {historyError && (
        <p className="history-error" role="alert">{historyError}</p>
      )}

      <section className="history-card" aria-label="Match checklist history">
        {history.length === 0 ? (
          <div className="history-empty">
            <strong>No match records yet</strong>
            <span>Completed and skipped checklists will appear here automatically.</span>
          </div>
        ) : (
          <div className="history-table-wrap">
            <table className="history-table">
              <thead>
                <tr>
                  <th>Match</th>
                  <th>Timestamp</th>
                  <th>Reviewer</th>
                  <th>Completion</th>
                  <th>Battery</th>
                </tr>
              </thead>
              <tbody>
                {history.map((entry) => (
                  <tr key={entry.id}>
                    <td><strong>{entry.matchLabel}</strong></td>
                    <td>{new Date(entry.timestamp).toLocaleString()}</td>
                    <td>{entry.reviewer}</td>
                    <td>
                      <span
                        className={
                          entry.status === 'Completed'
                            ? 'history-status history-status--complete'
                            : 'history-status history-status--skipped'
                        }
                      >
                        {entry.status}
                      </span>
                      <small>{entry.completedTasks}/{entry.totalTasks} tasks</small>
                    </td>
                    <td>{entry.battery}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </main>
  );
}
