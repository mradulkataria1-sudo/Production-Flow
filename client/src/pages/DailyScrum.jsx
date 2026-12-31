import React, { useEffect, useState } from 'react';
import { apiFetch } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { formatDate } from '../utils/formatters';

export default function DailyScrum() {
  const { user, canManage } = useAuth();
  const [updates, setUpdates] = useState([]);
  const [employees, setEmployees] = useState([]);
  const [sprints, setSprints] = useState([]);
  const [employeeId, setEmployeeId] = useState('');
  const [sprintId, setSprintId] = useState('');
  const [yesterday, setYesterday] = useState('');
  const [today, setToday] = useState('');
  const [blockers, setBlockers] = useState('');
  const [error, setError] = useState('');

  const loadScrum = async () => {
    try {
      const [upData, empData, spData] = await Promise.all([
        apiFetch('/daily-scrum'),
        apiFetch('/employees'),
        apiFetch('/sprints')
      ]);
      setUpdates(upData);
      setEmployees(empData.employees);
      // Standups belong to a running (or planned) sprint, never a finished one.
      const open = spData.filter((s) => s.status !== 'COMPLETED');
      setSprints(open);
      if (!employeeId) setEmployeeId(user?.employeeId || empData.employees[0]?.id || '');
      if (!sprintId) setSprintId((open.find((s) => s.status === 'ACTIVE') || open[0])?.id || '');
    } catch (err) {
      setError(err.message);
    }
  };

  useEffect(() => {
    loadScrum();
  }, []);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    try {
      await apiFetch('/daily-scrum', {
        method: 'POST',
        // Operators post as themselves; the server ignores/rejects anything else.
        body: JSON.stringify({ ...(canManage ? { employeeId } : {}), sprintId, yesterday, today, blockers })
      });
      setYesterday('');
      setToday('');
      setBlockers('');
      loadScrum();
    } catch (err) {
      setError(err.message);
    }
  };

  return (
    <div>
      <div className="page-header">
        <h1>Daily Scrum Standup Log</h1>
      </div>

      {error && <div className="alert alert-error">{error}</div>}

      <div className="card">
        <div className="card-title">Post Daily Shift Standup Update</div>
        <form onSubmit={handleSubmit}>
          <div className="form-grid">
            <div className="form-group">
              <label>Team Member</label>
              {canManage ? (
                <select value={employeeId} onChange={(e) => setEmployeeId(e.target.value)}>
                  {employees.map((emp) => (
                    <option key={emp.id} value={emp.id}>{emp.name} ({emp.position})</option>
                  ))}
                </select>
              ) : (
                <input readOnly value={user?.name || ''} />
              )}
            </div>
            <div className="form-group">
              <label>Sprint</label>
              <select value={sprintId} onChange={(e) => setSprintId(e.target.value)}>
                {sprints.map((sp) => (
                  <option key={sp.id} value={sp.id}>{sp.name}</option>
                ))}
              </select>
            </div>
          </div>
          <div className="form-grid">
            <div className="form-group">
              <label>Yesterday's Completed Progress</label>
              <textarea rows="2" required value={yesterday} onChange={(e) => setYesterday(e.target.value)} />
            </div>
            <div className="form-group">
              <label>Today's Planned Work</label>
              <textarea rows="2" required value={today} onChange={(e) => setToday(e.target.value)} />
            </div>
            <div className="form-group">
              <label>Current Blockers / Impediments</label>
              <textarea rows="2" value={blockers} onChange={(e) => setBlockers(e.target.value)} placeholder="Leave blank if none" />
            </div>
          </div>
          <button type="submit" className="btn btn-primary" disabled={!canManage && !user?.employeeId}>Submit Standup</button>
        </form>
      </div>

      <div className="grid-2">
        {updates.map((u) => (
          <div key={u.id} className="card">
            <div className="card-title">
              <span>{u.employee?.name}</span>
              <span style={{ fontSize: '0.8rem', color: '#64748b' }}>{formatDate(u.date)}</span>
            </div>
            <p style={{ fontSize: '0.88rem', marginBottom: '6px' }}>
              <strong>Yesterday:</strong> {u.yesterday}
            </p>
            <p style={{ fontSize: '0.88rem', marginBottom: '6px' }}>
              <strong>Today:</strong> {u.today}
            </p>
            {u.blockers && (
              <p style={{ fontSize: '0.88rem', color: '#dc2626', fontWeight: 600 }}>
                Blockers: {u.blockers}
              </p>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
