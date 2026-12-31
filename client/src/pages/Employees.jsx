import React, { useEffect, useState } from 'react';
import { apiFetch } from '../services/api';
import { useAuth } from '../context/AuthContext';

export default function Employees() {
  const { canManage } = useAuth();
  const [employees, setEmployees] = useState([]);
  const [teams, setTeams] = useState([]);
  const [error, setError] = useState('');

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [position, setPosition] = useState('CNC Operator');
  const [teamId, setTeamId] = useState('');
  const [skillInput, setSkillInput] = useState('CNC Milling');

  const [teamName, setTeamName] = useState('');
  const [teamShift, setTeamShift] = useState('Morning (06:00 - 14:00)');

  const loadResources = async () => {
    try {
      const data = await apiFetch('/employees');
      setEmployees(data.employees);
      setTeams(data.teams);
      if (data.teams.length > 0 && !teamId) setTeamId(data.teams[0].id);
    } catch (err) {
      setError(err.message);
    }
  };

  useEffect(() => {
    loadResources();
  }, []);

  const handleAddEmployee = async (e) => {
    e.preventDefault();
    setError('');
    try {
      await apiFetch('/employees', {
        method: 'POST',
        body: JSON.stringify({
          name,
          email,
          position,
          teamId,
          skills: skillInput ? [{ skillName: skillInput, proficiency: 'Intermediate' }] : []
        })
      });
      setName('');
      setEmail('');
      loadResources();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleAddTeam = async (e) => {
    e.preventDefault();
    try {
      await apiFetch('/teams', {
        method: 'POST',
        body: JSON.stringify({ name: teamName, shift: teamShift })
      });
      setTeamName('');
      loadResources();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleQuickAddSkill = async (empId) => {
    const skillName = window.prompt('Enter new skill name (e.g. TIG Welding, Laser Cutting):');
    if (!skillName) return;
    const proficiency = window.prompt('Proficiency: Beginner, Intermediate or Expert', 'Intermediate');
    if (!proficiency) return;
    setError('');
    try {
      await apiFetch(`/employees/${empId}/skills`, {
        method: 'POST',
        body: JSON.stringify({ skillName, proficiency })
      });
    } catch (err) {
      setError(err.message);
    }
    loadResources();
  };

  const handleRemoveSkill = async (empId, skill) => {
    if (!window.confirm(`Remove "${skill.skillName}" from this employee?`)) return;
    setError('');
    try {
      await apiFetch(`/employees/${empId}/skills/${skill.id}`, { method: 'DELETE' });
    } catch (err) {
      setError(err.message);
    }
    loadResources();
  };

  return (
    <div>
      <div className="page-header">
        <h1>Employee, Team & Skill Matrix Management</h1>
      </div>

      {error && <div className="alert alert-error">{error}</div>}

      {canManage && (
        <div className="grid-2">
          <div className="card">
            <div className="card-title">Add Shop Floor Employee</div>
            <form onSubmit={handleAddEmployee}>
              <div className="form-grid">
                <div className="form-group">
                  <label>Full Name</label>
                  <input required value={name} onChange={(e) => setName(e.target.value)} />
                </div>
                <div className="form-group">
                  <label>Email</label>
                  <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
                </div>
                <div className="form-group">
                  <label>Position</label>
                  <input required value={position} onChange={(e) => setPosition(e.target.value)} />
                </div>
                <div className="form-group">
                  <label>Team</label>
                  <select value={teamId} onChange={(e) => setTeamId(e.target.value)}>
                    {teams.map((t) => (
                      <option key={t.id} value={t.id}>{t.name}</option>
                    ))}
                  </select>
                </div>
                <div className="form-group">
                  <label>Primary Skill</label>
                  <input value={skillInput} onChange={(e) => setSkillInput(e.target.value)} />
                </div>
              </div>
              <button className="btn btn-primary" type="submit">Add Employee</button>
            </form>
          </div>

          <div className="card">
            <div className="card-title">Create Production Team</div>
            <form onSubmit={handleAddTeam}>
              <div className="form-group">
                <label>Team Name</label>
                <input required value={teamName} onChange={(e) => setTeamName(e.target.value)} placeholder="e.g. Gamma Robotics Cell" />
              </div>
              <div className="form-group">
                <label>Shift Schedule</label>
                <input required value={teamShift} onChange={(e) => setTeamShift(e.target.value)} />
              </div>
              <button className="btn btn-primary" type="submit">Create Team</button>
            </form>
          </div>
        </div>
      )}

      <div className="card">
        <div className="card-title">Employee Roster, Skills & Active Workload</div>
        <div className="table-wrapper">
          <table>
            <thead>
              <tr>
                <th>Employee</th>
                <th>Position</th>
                <th>Team & Shift</th>
                <th>Certified Skills</th>
                <th>Active Workload</th>
                {canManage && <th>Action</th>}
              </tr>
            </thead>
            <tbody>
              {employees.map((emp) => {
                const queuedMinutes = emp.workOrders.reduce((s, w) => s + w.estimatedMinutes, 0);
                return (
                  <tr key={emp.id}>
                    <td>
                      <div style={{ fontWeight: 600 }}>{emp.name}</div>
                      <div style={{ fontSize: '0.78rem', color: '#64748b' }}>{emp.email}</div>
                    </td>
                    <td>{emp.position}</td>
                    <td>
                      <div>{emp.team?.name || 'Unassigned'}</div>
                      <div style={{ fontSize: '0.75rem', color: '#64748b' }}>{emp.team?.shift}</div>
                    </td>
                    <td>
                      <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                        {emp.skills.map((s) => (
                          <span key={s.id} className="badge badge-info">
                            {s.skillName} ({s.proficiency})
                            {canManage && (
                              <button
                                type="button"
                                title="Remove skill"
                                onClick={() => handleRemoveSkill(emp.id, s)}
                                style={{ marginLeft: 6, border: 'none', background: 'transparent', cursor: 'pointer', color: 'inherit', fontWeight: 700 }}
                              >
                                ×
                              </button>
                            )}
                          </span>
                        ))}
                      </div>
                    </td>
                    <td>
                      <strong>{emp.workOrders.length} active tasks</strong> ({queuedMinutes} mins queued)
                    </td>
                    {canManage && (
                      <td>
                        <button className="btn btn-secondary btn-sm" onClick={() => handleQuickAddSkill(emp.id)}>
                          + Skill
                        </button>
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
