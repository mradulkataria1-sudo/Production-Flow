import React, { useEffect, useState } from 'react';
import { apiFetch } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { getStatusBadgeClass } from '../utils/formatters';

export default function Retrospectives() {
  const { canManage } = useAuth();
  const [eligibleSprints, setEligibleSprints] = useState([]);
  const [form, setForm] = useState({ sprintId: '', sprintResults: '', wentWell: '', needsImprovement: '' });
  const [retros, setRetros] = useState([]);
  const [actionTitle, setActionTitle] = useState({});
  const [actionOwner, setActionOwner] = useState({});
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const loadRetros = async () => {
    try {
      const [data, sprints] = await Promise.all([apiFetch('/retrospectives'), apiFetch('/sprints')]);
      setRetros(data);
      // A retrospective is held for a COMPLETED sprint that does not have one yet.
      const open = sprints.filter((s) => s.status === 'COMPLETED' && !s.retrospective);
      setEligibleSprints(open);
      setForm((f) => (open.some((s) => String(s.id) === String(f.sprintId)) ? f : { ...f, sprintId: open[0]?.id || '' }));
    } catch (err) {
      setError(err.message);
    }
  };

  useEffect(() => {
    loadRetros();
  }, []);

  const handleCreateRetro = async (e) => {
    e.preventDefault();
    setError('');
    setMessage('');
    try {
      await apiFetch('/retrospectives', { method: 'POST', body: JSON.stringify(form) });
      setForm({ sprintId: '', sprintResults: '', wentWell: '', needsImprovement: '' });
      setMessage('Retrospective recorded.');
    } catch (err) {
      setError(err.message);
    }
    loadRetros();
  };

  const handleAddAction = async (retroId) => {
    const title = actionTitle[retroId];
    if (!title) return;
    try {
      await apiFetch(`/retrospectives/${retroId}/actions`, {
        method: 'POST',
        body: JSON.stringify({
          title,
          owner: actionOwner[retroId] || 'Production Lead',
          priority: 'HIGH',
          storyPoints: 3
        })
      });
      setActionTitle({ ...actionTitle, [retroId]: '' });
      loadRetros();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleConvert = async (actionId) => {
    setError('');
    setMessage('');
    try {
      const res = await apiFetch(`/improvement-actions/${actionId}/convert`, { method: 'POST' });
      setMessage(`Converted "${res.backlogItem.title}" into Agile Backlog Item #${res.backlogItem.id}!`);
      loadRetros();
    } catch (err) {
      setError(err.message);
    }
  };

  return (
    <div>
      <div className="page-header">
        <h1>Sprint Review & Retrospective</h1>
      </div>

      {error && <div className="alert alert-error">{error}</div>}
      {message && <div className="alert alert-success">{message}</div>}

      {canManage && (
        <div className="card">
          <div className="card-title">Record Sprint Review & Retrospective</div>
          {eligibleSprints.length === 0 ? (
            <p style={{ fontSize: '0.88rem', color: '#64748b' }}>
              No completed sprint is waiting for a retrospective. Complete a sprint on the Sprint Management page first.
            </p>
          ) : (
            <form onSubmit={handleCreateRetro}>
              <div className="form-group">
                <label>Completed Sprint</label>
                <select value={form.sprintId} onChange={(e) => setForm({ ...form, sprintId: e.target.value })}>
                  {eligibleSprints.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
              </div>
              <div className="form-grid">
                <div className="form-group"><label>Sprint Review Results</label><textarea rows="3" required value={form.sprintResults} onChange={(e) => setForm({ ...form, sprintResults: e.target.value })} /></div>
                <div className="form-group"><label>What Went Well</label><textarea rows="3" required value={form.wentWell} onChange={(e) => setForm({ ...form, wentWell: e.target.value })} /></div>
                <div className="form-group"><label>What Needs Improvement</label><textarea rows="3" required value={form.needsImprovement} onChange={(e) => setForm({ ...form, needsImprovement: e.target.value })} /></div>
              </div>
              <button className="btn btn-primary" type="submit">Save Retrospective</button>
            </form>
          )}
        </div>
      )}

      {retros.map((retro) => (
        <div key={retro.id} className="card">
          <div className="card-title">
            <span>{retro.sprint?.name} — Review & Retrospective</span>
          </div>

          <div className="grid-3" style={{ marginBottom: '18px' }}>
            <div style={{ background: '#f8fafc', padding: '14px', borderRadius: '6px' }}>
              <div style={{ fontWeight: 700, fontSize: '0.85rem', marginBottom: '6px', color: '#0369a1' }}>
                Sprint Review Results
              </div>
              <p style={{ fontSize: '0.88rem' }}>{retro.sprintResults}</p>
            </div>
            <div style={{ background: '#f0fdf4', padding: '14px', borderRadius: '6px' }}>
              <div style={{ fontWeight: 700, fontSize: '0.85rem', marginBottom: '6px', color: '#15803d' }}>
                What Went Well
              </div>
              <p style={{ fontSize: '0.88rem' }}>{retro.wentWell}</p>
            </div>
            <div style={{ background: '#fef2f2', padding: '14px', borderRadius: '6px' }}>
              <div style={{ fontWeight: 700, fontSize: '0.85rem', marginBottom: '6px', color: '#b91c1c' }}>
                What Needs Improvement
              </div>
              <p style={{ fontSize: '0.88rem' }}>{retro.needsImprovement}</p>
            </div>
          </div>

          <div className="card-title" style={{ fontSize: '0.95rem' }}>
            Improvement Action Items (Convertible to Backlog)
          </div>

          <div style={{ display: 'flex', gap: '10px', marginBottom: '14px' }}>
            <input
              style={{ flex: 2 }}
              placeholder="New improvement action item..."
              value={actionTitle[retro.id] || ''}
              onChange={(e) => setActionTitle({ ...actionTitle, [retro.id]: e.target.value })}
            />
            <input
              style={{ flex: 1 }}
              placeholder="Owner name..."
              value={actionOwner[retro.id] || ''}
              onChange={(e) => setActionOwner({ ...actionOwner, [retro.id]: e.target.value })}
            />
            <button className="btn btn-secondary" onClick={() => handleAddAction(retro.id)}>
              + Add Action Item
            </button>
          </div>

          <table>
            <thead>
              <tr>
                <th>Action Item</th>
                <th>Owner</th>
                <th>Priority</th>
                <th>Story Points</th>
                <th>Backlog Conversion</th>
              </tr>
            </thead>
            <tbody>
              {retro.actions.map((act) => (
                <tr key={act.id}>
                  <td style={{ fontWeight: 600 }}>{act.title}</td>
                  <td>{act.owner}</td>
                  <td><span className={getStatusBadgeClass(act.priority)}>{act.priority}</span></td>
                  <td>{act.storyPoints} pts</td>
                  <td>
                    {act.converted ? (
                      <span className="badge badge-success">
                        Converted to Backlog #{act.backlogItemId}
                      </span>
                    ) : canManage ? (
                      <button className="btn btn-primary btn-sm" onClick={() => handleConvert(act.id)}>
                        Convert to Backlog Item
                      </button>
                    ) : (
                      <span className="badge badge-neutral">Awaiting manager review</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ))}
    </div>
  );
}
