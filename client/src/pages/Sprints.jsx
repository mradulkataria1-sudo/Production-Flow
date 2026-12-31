import React, { useEffect, useState } from 'react';
import { apiFetch, withOverride } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { formatDate, getStatusBadgeClass } from '../utils/formatters';

export default function Sprints() {
  const { canManage } = useAuth();
  const [sprints, setSprints] = useState([]);
  const [backlog, setBacklog] = useState([]);
  const [selectedBacklogId, setSelectedBacklogId] = useState('');
  const [name, setName] = useState('');
  const [goal, setGoal] = useState('');
  const [capacityPoints, setCapacityPoints] = useState(25);
  const [startDate, setStartDate] = useState(() => new Date().toISOString().split('T')[0]);
  const [endDate, setEndDate] = useState(() => new Date(Date.now() + 14 * 86400000).toISOString().split('T')[0]);
  const [error, setError] = useState('');
  const [startNow, setStartNow] = useState(false);

  const loadData = async () => {
    try {
      const [spData, bgData] = await Promise.all([apiFetch('/sprints'), apiFetch('/backlog')]);
      setSprints(spData);
      const available = bgData.filter((b) => b.status === 'BACKLOG');
      setBacklog(available);
      if (available.length > 0) setSelectedBacklogId(available[0].id);
    } catch (err) {
      setError(err.message);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleCreateSprint = async (e) => {
    e.preventDefault();
    setError('');
    try {
      await apiFetch('/sprints', {
        method: 'POST',
        body: JSON.stringify({ name, goal, startDate, endDate, capacityPoints, status: startNow ? 'ACTIVE' : 'PLANNED' })
      });
      setName('');
      setGoal('');
      loadData();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleAddItemToSprint = async (sprintId) => {
    if (!selectedBacklogId) return;
    setError('');
    try {
      // Over-committing the sprint asks for explicit confirmation instead of silently allowing it.
      await withOverride((override) =>
        apiFetch(`/sprints/${sprintId}/items`, {
          method: 'POST',
          body: JSON.stringify({ backlogItemId: selectedBacklogId, ...(override ? { override: true } : {}) })
        })
      );
    } catch (err) {
      setError(err.message);
    }
    loadData();
  };

  const handleSprintStatus = async (sp, status) => {
    const verb = status === 'ACTIVE' ? 'Start' : 'Complete';
    const extra = status === 'COMPLETED' ? ' Unfinished items will return to the backlog.' : '';
    if (!window.confirm(`${verb} "${sp.name}"?${extra}`)) return;
    setError('');
    try {
      await apiFetch(`/sprints/${sp.id}/status`, { method: 'PATCH', body: JSON.stringify({ status }) });
    } catch (err) {
      setError(err.message);
    }
    loadData();
  };

  const handleRemoveItem = async (sp, it) => {
    setError('');
    try {
      await apiFetch(`/sprints/${sp.id}/items/${it.id}`, { method: 'DELETE' });
    } catch (err) {
      setError(err.message);
    }
    loadData();
  };

  const handleItemStatusChange = async (itemId, sprintStatus) => {
    setError('');
    try {
      await apiFetch(`/sprint-items/${itemId}`, {
        method: 'PATCH',
        body: JSON.stringify({ sprintStatus })
      });
    } catch (err) {
      setError(err.message);
    }
    loadData();
  };

  return (
    <div>
      <div className="page-header">
        <h1>Agile Sprint Planning & Capacity Tracking</h1>
      </div>

      {error && <div className="alert alert-error">{error}</div>}

      {canManage && (
        <div className="card">
          <div className="card-title">Create New Iteration Sprint</div>
          <form onSubmit={handleCreateSprint}>
            <div className="form-grid">
              <div className="form-group">
                <label>Sprint Name</label>
                <input required value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Sprint 15 — Deburring Automation" />
              </div>
              <div className="form-group">
                <label>Sprint Goal</label>
                <input required value={goal} onChange={(e) => setGoal(e.target.value)} />
              </div>
              <div className="form-group">
                <label>Capacity (Story Points)</label>
                <input type="number" required value={capacityPoints} onChange={(e) => setCapacityPoints(e.target.value)} />
              </div>
              <div className="form-group">
                <label>Start Date</label>
                <input type="date" required value={startDate} onChange={(e) => setStartDate(e.target.value)} />
              </div>
              <div className="form-group">
                <label>End Date</label>
                <input type="date" required value={endDate} onChange={(e) => setEndDate(e.target.value)} />
              </div>
            </div>
            <label style={{ display: 'flex', gap: 6, alignItems: 'center', margin: '8px 0', fontSize: '0.88rem' }}>
              <input type="checkbox" style={{ width: 'auto' }} checked={startNow} onChange={(e) => setStartNow(e.target.checked)} />
              Start immediately (only one sprint can be ACTIVE at a time)
            </label>
            <button type="submit" className="btn btn-primary">{startNow ? 'Create & Start Sprint' : 'Create Planned Sprint'}</button>
          </form>
        </div>
      )}

      {sprints.map((sp) => {
        const committed = sp.items.reduce((s, i) => s + i.backlogItem.storyPoints, 0);
        const completed = sp.items
          .filter((i) => i.sprintStatus === 'DONE')
          .reduce((s, i) => s + i.backlogItem.storyPoints, 0);

        return (
          <div key={sp.id} className="card">
            <div className="card-title">
              <div>
                <strong>{sp.name}</strong>{' '}
                <span className={getStatusBadgeClass(sp.status)}>{sp.status}</span>
              </div>
              <div style={{ fontSize: '0.85rem', color: '#475569', display: 'flex', gap: 10, alignItems: 'center' }}>
                {canManage && sp.status === 'PLANNED' && <button className="btn btn-primary btn-sm" onClick={() => handleSprintStatus(sp, 'ACTIVE')}>Start Sprint</button>}
                {canManage && sp.status === 'ACTIVE' && <button className="btn btn-secondary btn-sm" onClick={() => handleSprintStatus(sp, 'COMPLETED')}>Complete Sprint</button>}
                Committed: <strong>{committed} / {sp.capacityPoints} pts</strong> | Completed: <strong>{completed} pts</strong>
              </div>
            </div>
            <p style={{ fontSize: '0.88rem', color: '#64748b', marginBottom: '12px' }}>
              Goal: {sp.goal} ({formatDate(sp.startDate)} — {formatDate(sp.endDate)})
            </p>

            {canManage && sp.status !== 'COMPLETED' && backlog.length > 0 && (
              <div style={{ display: 'flex', gap: '10px', marginBottom: '14px' }}>
                <select value={selectedBacklogId} onChange={(e) => setSelectedBacklogId(e.target.value)}>
                  {backlog.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.title} ({b.storyPoints} pts — {b.priority})
                    </option>
                  ))}
                </select>
                <button className="btn btn-secondary btn-sm" onClick={() => handleAddItemToSprint(sp.id)}>
                  + Pull into Sprint
                </button>
              </div>
            )}

            <table>
              <thead>
                <tr>
                  <th>Backlog Item</th>
                  <th>Category</th>
                  <th>Acceptance Criteria</th>
                  <th>Story Points</th>
                  <th>Sprint Status</th>
                  {canManage && <th></th>}
                </tr>
              </thead>
              <tbody>
                {sp.items.map((it) => (
                  <tr key={it.id}>
                    <td style={{ fontWeight: 600 }}>{it.backlogItem.title}</td>
                    <td>{it.backlogItem.category}</td>
                    <td style={{ fontSize: '0.83rem' }}>{it.backlogItem.acceptanceCriteria}</td>
                    <td>{it.backlogItem.storyPoints} pts</td>
                    <td>
                      <select
                        value={it.sprintStatus}
                        onChange={(e) => handleItemStatusChange(it.id, e.target.value)}
                        disabled={sp.status !== 'ACTIVE'}
                        title={sp.status !== 'ACTIVE' ? 'Items can only be updated while the sprint is ACTIVE' : ''}
                        className={getStatusBadgeClass(it.sprintStatus)}
                      >
                        <option value="TO_DO">TO_DO</option>
                        <option value="IN_PROGRESS">IN_PROGRESS</option>
                        <option value="DONE">DONE</option>
                      </select>
                    </td>
                    {canManage && (
                      <td>
                        {sp.status !== 'COMPLETED' && it.sprintStatus !== 'DONE' && (
                          <button className="btn btn-secondary btn-sm" onClick={() => handleRemoveItem(sp, it)}>Return to backlog</button>
                        )}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      })}
    </div>
  );
}
