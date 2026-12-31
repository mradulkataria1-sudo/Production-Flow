import React, { useEffect, useState } from 'react';
import { apiFetch } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { formatDate } from '../utils/formatters';

const ROLES = [
  ['TEAM_MEMBER', 'Team Member'],
  ['PRODUCTION_MANAGER', 'Production Manager'],
  ['ADMIN', 'Admin']
];

export default function Users() {
  const { user: me } = useAuth();
  const [users, setUsers] = useState([]);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState(null); // { text, password }

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState('TEAM_MEMBER');
  const [position, setPosition] = useState('Production Operator');

  const load = async () => {
    try {
      setUsers(await apiFetch('/admin/users'));
    } catch (err) {
      setError(err.message);
    }
  };
  useEffect(() => {
    load();
  }, []);

  const create = async (e) => {
    e.preventDefault();
    setError('');
    setNotice(null);
    try {
      const res = await apiFetch('/admin/users', { method: 'POST', body: JSON.stringify({ name, email, role, position }) });
      setNotice({ text: `Account created for ${res.user.name}. Share this temporary password securely - it is shown only once:`, password: res.temporaryPassword });
      setName('');
      setEmail('');
      load();
    } catch (err) {
      setError(err.message);
    }
  };

  const patch = async (u, body) => {
    setError('');
    setNotice(null);
    try {
      await apiFetch(`/admin/users/${u.id}`, { method: 'PATCH', body: JSON.stringify(body) });
      load();
    } catch (err) {
      setError(err.message);
    }
  };

  const resetPassword = async (u) => {
    if (!window.confirm(`Reset the password for ${u.name}? They will have to choose a new one at next login.`)) return;
    setError('');
    try {
      const res = await apiFetch(`/admin/users/${u.id}/reset-password`, { method: 'POST' });
      setNotice({ text: `Temporary password for ${u.name} (shown only once):`, password: res.temporaryPassword });
      load();
    } catch (err) {
      setError(err.message);
    }
  };

  return (
    <div>
      <div className="page-header"><h1>User Accounts & Roles</h1></div>
      {error && <div className="alert alert-error">{error}</div>}
      {notice && (
        <div className="alert alert-success">
          {notice.text} <code style={{ fontWeight: 700, fontSize: '1rem' }}>{notice.password}</code>
        </div>
      )}

      <div className="card">
        <div className="card-title">Create Account</div>
        <form onSubmit={create}>
          <div className="form-grid">
            <div className="form-group"><label>Full Name</label><input required value={name} onChange={(e) => setName(e.target.value)} /></div>
            <div className="form-group"><label>Email</label><input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></div>
            <div className="form-group">
              <label>Role</label>
              <select value={role} onChange={(e) => setRole(e.target.value)}>
                {ROLES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select>
            </div>
            <div className="form-group"><label>Position</label><input value={position} onChange={(e) => setPosition(e.target.value)} /></div>
          </div>
          <button className="btn btn-primary" type="submit">Create Account</button>
        </form>
      </div>

      <div className="card">
        <div className="card-title">All Accounts</div>
        <div className="table-wrapper">
          <table>
            <thead>
              <tr><th>User</th><th>Role</th><th>Status</th><th>Created</th><th>Actions</th></tr>
            </thead>
            <tbody>
              {users.map((u) => {
                const self = u.id === me.id;
                return (
                  <tr key={u.id} style={{ opacity: u.isActive ? 1 : 0.55 }}>
                    <td>
                      <div style={{ fontWeight: 600 }}>{u.name}{self && ' (you)'}</div>
                      <div style={{ fontSize: '0.78rem', color: '#64748b' }}>{u.email}</div>
                    </td>
                    <td>
                      <select value={u.role} disabled={self} onChange={(e) => patch(u, { role: e.target.value })}>
                        {ROLES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                      </select>
                    </td>
                    <td>
                      <span className={u.isActive ? 'badge badge-success' : 'badge badge-neutral'}>{u.isActive ? 'ACTIVE' : 'DEACTIVATED'}</span>
                      {u.mustChangePassword && <span className="badge badge-warning" style={{ marginLeft: 6 }}>TEMP PASSWORD</span>}
                    </td>
                    <td>{formatDate(u.createdAt)}</td>
                    <td style={{ display: 'flex', gap: 6 }}>
                      <button className="btn btn-secondary btn-sm" onClick={() => resetPassword(u)}>Reset Password</button>
                      {!self && (
                        <button className={`btn btn-sm ${u.isActive ? 'btn-danger' : 'btn-secondary'}`} onClick={() => patch(u, { isActive: !u.isActive })}>
                          {u.isActive ? 'Deactivate' : 'Reactivate'}
                        </button>
                      )}
                    </td>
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
