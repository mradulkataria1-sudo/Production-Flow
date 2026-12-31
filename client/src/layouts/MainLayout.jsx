import React from 'react';
import { NavLink, Outlet, useNavigate, Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';

export default function MainLayout() {
  const { user, logout, isAdmin } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const ROLE_LABEL = { ADMIN: 'Admin', PRODUCTION_MANAGER: 'Production Manager', TEAM_MEMBER: 'Team Member' };

  const handleLogout = () => {
    logout();
    navigate('/login');
  };

  if (user?.mustChangePassword && location.pathname !== '/account') {
    return <Navigate to="/account" replace />;
  }

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="sidebar-brand">
          <h2>ProductionFlow</h2>
          <span>Agile Manufacturing & MES</span>
        </div>

        <nav className="sidebar-nav">
          <div className="nav-section-title">Overview</div>
          <NavLink to="/" end className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}>
            Dashboard & Analytics
          </NavLink>

          <div className="nav-section-title">Production Execution</div>
          <NavLink to="/products" className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}>
            Products & Stages
          </NavLink>
          <NavLink to="/production-orders" className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}>
            Production Orders
          </NavLink>
          <NavLink to="/work-orders" className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}>
            Work Orders
          </NavLink>
          <NavLink to="/kanban" className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}>
            Shop Floor Kanban
          </NavLink>

          <div className="nav-section-title">Resources & Quality</div>
          <NavLink to="/employees" className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}>
            Employees & Teams
          </NavLink>
          <NavLink to="/machines" className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}>
            Machines & Downtime
          </NavLink>
          <NavLink to="/quality" className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}>
            Quality Inspections
          </NavLink>

          <div className="nav-section-title">Agile Operations</div>
          <NavLink to="/backlog" className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}>
            Agile Backlog
          </NavLink>
          <NavLink to="/sprints" className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}>
            Sprint Management
          </NavLink>
          <NavLink to="/daily-scrum" className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}>
            Daily Scrum Standup
          </NavLink>
          <NavLink to="/retrospectives" className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}>
            Review & Retrospective
          </NavLink>

          {isAdmin && (
            <>
              <div className="nav-section-title">Administration</div>
              <NavLink to="/admin/users" className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}>
                User Accounts & Roles
              </NavLink>
              <NavLink to="/admin/audit-log" className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}>
                Audit Log
              </NavLink>
            </>
          )}
        </nav>

        <div className="sidebar-footer">
          <div style={{ fontWeight: 600, color: '#fff' }}>{user?.name}</div>
          <div style={{ color: '#94a3b8', fontSize: '0.78rem', marginBottom: '10px' }}>
            {ROLE_LABEL[user?.role] || user?.role}
          </div>
          <NavLink to="/account" className="btn btn-secondary btn-sm" style={{ width: '100%', display: 'block', textAlign: 'center', marginBottom: '8px' }}>
            My Account
          </NavLink>
          <button className="btn btn-secondary btn-sm" style={{ width: '100%' }} onClick={handleLogout}>
            Sign Out
          </button>
        </div>
      </aside>

      <div className="main-area">
        <header className="topbar">
          <div style={{ fontWeight: 600, color: '#334155' }}>
            Plant Floor Status: <span className="badge badge-success">ONLINE</span>
          </div>
          <div style={{ fontSize: '0.85rem', color: '#64748b' }}>
            Logged in as <strong>{user?.email}</strong> ({ROLE_LABEL[user?.role] || user?.role})
          </div>
        </header>

        <main className="page-content">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
