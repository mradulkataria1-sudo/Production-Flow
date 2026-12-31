import React from 'react';
import { Navigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';

/**
 * Requires a signed-in user. Pass `roles` to also restrict the page to certain roles
 * (the server enforces the same rules; this just stops people landing on pages they cannot use).
 */
export default function ProtectedRoute({ children, roles }) {
  const { user, loading } = useAuth();
  if (loading) {
    return <div style={{ padding: '40px', textAlign: 'center' }}>Loading ProductionFlow...</div>;
  }
  if (!user) return <Navigate to="/login" replace />;
  if (roles && !roles.includes(user.role)) {
    return (
      <div className="card" style={{ margin: '40px auto', maxWidth: 520, textAlign: 'center' }}>
        <h2>Access restricted</h2>
        <p style={{ color: '#64748b', marginTop: 8 }}>
          Your role ({user.role}) does not have access to this page.
        </p>
      </div>
    );
  }
  return children;
}
