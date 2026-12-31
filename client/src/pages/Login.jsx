import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';

export default function Login() {
  // Demo credentials are pre-filled ONLY in development builds, never in a production bundle.
  const DEMO = import.meta.env.DEV;
  const [email, setEmail] = useState(DEMO ? 'admin@productionflow.com' : '');
  const [password, setPassword] = useState(DEMO ? 'password123' : '');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const { login } = useAuth();
  const navigate = useNavigate();

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      await login(email, password);
      navigate('/');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const fillDemo = (demoEmail) => {
    setEmail(demoEmail);
    setPassword('password123');
  };

  return (
    <div className="login-wrapper">
      <div className="login-card">
        <h2 style={{ color: '#0f172a', marginBottom: '4px' }}>ProductionFlow</h2>
        <p style={{ color: '#64748b', fontSize: '0.9rem', marginBottom: '20px' }}>
          Agile Production & Resource Management System
        </p>

        {error && <div className="alert alert-error">{error}</div>}

        <form onSubmit={handleSubmit}>
          <div className="form-group">
            <label>Email Address</label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </div>

          <div className="form-group">
            <label>Password</label>
            <input
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </div>

          <button className="btn btn-primary" style={{ width: '100%', marginTop: '8px' }} disabled={busy}>
            {busy ? 'Signing in...' : 'Sign In'}
          </button>
        </form>

        {DEMO && (
        <div style={{ marginTop: '22px', borderTop: '1px solid #e2e8f0', paddingTop: '14px' }}>
          <div style={{ fontSize: '0.78rem', fontWeight: 600, color: '#64748b', marginBottom: '8px' }}>
            QUICK DEMO ACCOUNTS (Password: password123)
          </div>
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => fillDemo('admin@productionflow.com')}
            >
              Admin
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => fillDemo('manager@productionflow.com')}
            >
              Production Manager
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => fillDemo('member@productionflow.com')}
            >
              Team Member
            </button>
          </div>
        </div>
        )}
      </div>
    </div>
  );
}
