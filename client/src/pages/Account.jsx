import React, { useState } from 'react';
import { apiFetch } from '../services/api';
import { useAuth } from '../context/AuthContext';

export default function Account() {
  const { user, markPasswordChanged } = useAuth();
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    setMessage('');
    if (newPassword !== confirm) return setError('New password and confirmation do not match.');
    try {
      await apiFetch('/auth/change-password', { method: 'POST', body: JSON.stringify({ currentPassword, newPassword }) });
      setMessage('Password updated.');
      setCurrentPassword('');
      setNewPassword('');
      setConfirm('');
      markPasswordChanged();
    } catch (err) {
      setError(err.message);
    }
  };

  return (
    <div>
      <div className="page-header"><h1>My Account</h1></div>
      {user?.mustChangePassword && (
        <div className="alert alert-error">You are using a temporary password. Please set a new one to continue.</div>
      )}
      {error && <div className="alert alert-error">{error}</div>}
      {message && <div className="alert alert-success">{message}</div>}

      <div className="grid-2">
        <div className="card">
          <div className="card-title">Profile</div>
          <p><strong>{user?.name}</strong></p>
          <p style={{ color: '#64748b' }}>{user?.email}</p>
          <p style={{ marginTop: 8 }}>Role: <span className="badge badge-info">{user?.role}</span></p>
        </div>
        <div className="card">
          <div className="card-title">Change Password</div>
          <form onSubmit={submit}>
            <div className="form-group">
              <label>Current Password</label>
              <input type="password" required value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} />
            </div>
            <div className="form-group">
              <label>New Password (min. 8 characters)</label>
              <input type="password" required minLength={8} value={newPassword} onChange={(e) => setNewPassword(e.target.value)} />
            </div>
            <div className="form-group">
              <label>Confirm New Password</label>
              <input type="password" required minLength={8} value={confirm} onChange={(e) => setConfirm(e.target.value)} />
            </div>
            <button className="btn btn-primary" type="submit">Update Password</button>
          </form>
        </div>
      </div>
    </div>
  );
}
