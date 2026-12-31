import React, { useEffect, useState } from 'react';
import { apiFetch } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { getStatusBadgeClass } from '../utils/formatters';

export default function Machines() {
  const { canManage, isAdmin } = useAuth();
  const [machines, setMachines] = useState([]);
  const [selectedMachineId, setSelectedMachineId] = useState('');
  const [eventType, setEventType] = useState('BREAKDOWN');
  const [description, setDescription] = useState('');
  const [downtimeMin, setDowntimeMin] = useState(60);
  const [error, setError] = useState('');

  const loadMachines = async () => {
    try {
      const data = await apiFetch('/machines');
      setMachines(data);
      if (data.length > 0 && !selectedMachineId) setSelectedMachineId(data[0].id);
    } catch (err) {
      setError(err.message);
    }
  };

  useEffect(() => {
    loadMachines();
  }, []);

  const handleLogEvent = async (e) => {
    e.preventDefault();
    setError('');
    try {
      await apiFetch(`/machines/${selectedMachineId}/events`, {
        method: 'POST',
        body: JSON.stringify({ eventType, description, downtimeMin })
      });
      setDescription('');
      loadMachines();
    } catch (err) {
      setError(err.message);
    }
  };

  const [newMachine, setNewMachine] = useState({ name: '', code: '', type: '', location: 'Bay A' });
  const handleCreateMachine = async (e) => {
    e.preventDefault();
    setError('');
    try {
      await apiFetch('/machines', { method: 'POST', body: JSON.stringify(newMachine) });
      setNewMachine({ name: '', code: '', type: '', location: 'Bay A' });
      loadMachines();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleDelete = async (m) => {
    if (!window.confirm(`Permanently remove ${m.name} (${m.code}) and its event history?`)) return;
    setError('');
    try {
      await apiFetch(`/machines/${m.id}`, { method: 'DELETE' });
      loadMachines();
    } catch (err) {
      setError(err.message);
    }
  };

  return (
    <div>
      <div className="page-header">
        <h1>Machine Fleet, Maintenance & Impact Tracking</h1>
      </div>

      {error && <div className="alert alert-error">{error}</div>}

      <div className="card">
        <div className="card-title">Log Machine Breakdown, Maintenance, or Repair Completion</div>
        <form onSubmit={handleLogEvent}>
          <div className="form-grid">
            <div className="form-group">
              <label>Target Machine</label>
              <select value={selectedMachineId} onChange={(e) => setSelectedMachineId(e.target.value)}>
                {machines.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name} ({m.code}) — [{m.status}]
                  </option>
                ))}
              </select>
            </div>
            <div className="form-group">
              <label>Event Type</label>
              <select value={eventType} onChange={(e) => setEventType(e.target.value)}>
                <option value="BREAKDOWN">BREAKDOWN (Auto-Blocks Assigned Tasks)</option>
                {canManage && <option value="MAINTENANCE">MAINTENANCE (Scheduled Service)</option>}
                {canManage && <option value="REPAIR_COMPLETE">REPAIR_COMPLETE (Restores Machine & Unblocks Tasks)</option>}
              </select>
            </div>
            <div className="form-group">
              <label>Expected Downtime (Minutes) — actual time is calculated when the repair is logged</label>
              <input type="number" min="0" value={downtimeMin} onChange={(e) => setDowntimeMin(e.target.value)} />
            </div>
            <div className="form-group">
              <label>Event Description / Root Cause</label>
              <input
                required
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="e.g. Spindle coolant pump fault"
              />
            </div>
          </div>
          <button type="submit" className="btn btn-primary">
            Record Machine Event
          </button>
        </form>
      </div>

      {canManage && (
        <div className="card">
          <div className="card-title">Register New Machine</div>
          <form onSubmit={handleCreateMachine}>
            <div className="form-grid">
              <div className="form-group"><label>Name</label><input required value={newMachine.name} onChange={(e) => setNewMachine({ ...newMachine, name: e.target.value })} /></div>
              <div className="form-group"><label>Code</label><input required value={newMachine.code} onChange={(e) => setNewMachine({ ...newMachine, code: e.target.value })} placeholder="e.g. MCH-CNC-02" /></div>
              <div className="form-group"><label>Type (matches product stage machine type)</label><input required value={newMachine.type} onChange={(e) => setNewMachine({ ...newMachine, type: e.target.value })} placeholder="e.g. CNC Mill" /></div>
              <div className="form-group"><label>Location</label><input value={newMachine.location} onChange={(e) => setNewMachine({ ...newMachine, location: e.target.value })} /></div>
            </div>
            <button className="btn btn-primary" type="submit">Register Machine</button>
          </form>
        </div>
      )}

      <div className="grid-2">
        {machines.map((m) => (
          <div key={m.id} className="card">
            <div className="card-title">
              <div>
                <strong>{m.name}</strong> <span style={{ color: '#64748b', fontSize: '0.85rem' }}>({m.code})</span>
              </div>
              <span style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                <span className={getStatusBadgeClass(m.status)}>{m.status}</span>
                {isAdmin && (
                  <button className="btn btn-danger btn-sm" onClick={() => handleDelete(m)}>Decommission</button>
                )}
              </span>
            </div>
            <p style={{ fontSize: '0.85rem', color: '#64748b', marginBottom: '12px' }}>
              Type: <strong>{m.type}</strong> | Location: <strong>{m.location}</strong>
            </p>

            <div style={{ marginBottom: '12px' }}>
              <div style={{ fontSize: '0.8rem', fontWeight: 700, marginBottom: '6px' }}>
                Affected / Assigned Active Work Orders ({m.workOrders.length})
              </div>
              {m.workOrders.length === 0 ? (
                <div style={{ fontSize: '0.82rem', color: '#94a3b8' }}>No active tasks queued on this machine.</div>
              ) : (
                m.workOrders.map((wo) => (
                  <div
                    key={wo.id}
                    style={{
                      padding: '8px',
                      background: wo.status === 'BLOCKED' ? '#fef2f2' : '#f8fafc',
                      borderRadius: '6px',
                      marginBottom: '6px',
                      fontSize: '0.84rem'
                    }}
                  >
                    <strong>#{wo.id} {wo.title}</strong> — <span className={getStatusBadgeClass(wo.status)}>{wo.status}</span>
                  </div>
                ))
              )}
            </div>

            <div>
              <div style={{ fontSize: '0.8rem', fontWeight: 700, marginBottom: '6px' }}>Recent Event Log</div>
              {m.events.map((ev) => (
                <div key={ev.id} style={{ fontSize: '0.8rem', borderTop: '1px solid #e2e8f0', padding: '6px 0' }}>
                  <span className={getStatusBadgeClass(ev.eventType)}>{ev.eventType}</span>{' '}
                  {ev.description} ({ev.downtimeMin} min downtime)
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
