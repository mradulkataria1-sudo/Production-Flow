import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { apiFetch } from '../services/api';

const AuthContext = createContext(null);

const readSavedUser = () => {
  try {
    return JSON.parse(localStorage.getItem('pf_user'));
  } catch {
    return null;
  }
};

export function AuthProvider({ children }) {
  const [user, setUser] = useState(readSavedUser);
  const [loading, setLoading] = useState(true);

  const clearSession = useCallback(() => {
    localStorage.removeItem('pf_token');
    localStorage.removeItem('pf_user');
    setUser(null);
  }, []);

  useEffect(() => {
    const token = localStorage.getItem('pf_token');
    if (!token) {
      setLoading(false);
      return;
    }
    apiFetch('/auth/me')
      .then((userData) => {
        setUser(userData);
        localStorage.setItem('pf_user', JSON.stringify(userData));
      })
      .catch(clearSession)
      .finally(() => setLoading(false));
  }, [clearSession]);

  // Any API call that comes back 401 signs the user out everywhere.
  useEffect(() => {
    window.addEventListener('pf:unauthorized', clearSession);
    return () => window.removeEventListener('pf:unauthorized', clearSession);
  }, [clearSession]);

  const login = async (email, password) => {
    const data = await apiFetch('/auth/login', { method: 'POST', body: JSON.stringify({ email, password }) });
    localStorage.setItem('pf_token', data.token);
    localStorage.setItem('pf_user', JSON.stringify(data.user));
    setUser(data.user);
    return data.user;
  };

  const logout = () => clearSession();

  const markPasswordChanged = () => {
    setUser((u) => {
      const next = { ...u, mustChangePassword: false };
      localStorage.setItem('pf_user', JSON.stringify(next));
      return next;
    });
  };

  const role = user?.role;
  const isAdmin = role === 'ADMIN';
  const isManager = role === 'PRODUCTION_MANAGER';
  // canManage = operational planning (managers AND admins). isAdmin = system administration only.
  const canManage = isAdmin || isManager;
  const isMember = role === 'TEAM_MEMBER';

  return (
    <AuthContext.Provider value={{ user, loading, login, logout, markPasswordChanged, role, canManage, isAdmin, isManager, isMember }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
