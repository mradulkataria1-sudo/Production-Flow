import React from 'react';
import { BrowserRouter, Routes, Route } from 'react-router-dom';
import { AuthProvider } from './context/AuthContext';
import ProtectedRoute from './components/ProtectedRoute';
import MainLayout from './layouts/MainLayout';

import Login from './pages/Login';
import Dashboard from './pages/Dashboard';
import Products from './pages/Products';
import ProductionOrders from './pages/ProductionOrders';
import WorkOrders from './pages/WorkOrders';
import Kanban from './pages/Kanban';
import Employees from './pages/Employees';
import Machines from './pages/Machines';
import Quality from './pages/Quality';
import Backlog from './pages/Backlog';
import Sprints from './pages/Sprints';
import DailyScrum from './pages/DailyScrum';
import Retrospectives from './pages/Retrospectives';
import Users from './pages/Users';
import AuditLog from './pages/AuditLog';
import Account from './pages/Account';

const ADMIN = ['ADMIN'];

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/login" element={<Login />} />
          <Route
            path="/"
            element={
              <ProtectedRoute>
                <MainLayout />
              </ProtectedRoute>
            }
          >
            <Route index element={<Dashboard />} />
            <Route path="products" element={<Products />} />
            <Route path="production-orders" element={<ProductionOrders />} />
            <Route path="work-orders" element={<WorkOrders />} />
            <Route path="kanban" element={<Kanban />} />
            <Route path="employees" element={<Employees />} />
            <Route path="machines" element={<Machines />} />
            <Route path="quality" element={<Quality />} />
            <Route path="backlog" element={<Backlog />} />
            <Route path="sprints" element={<Sprints />} />
            <Route path="daily-scrum" element={<DailyScrum />} />
            <Route path="retrospectives" element={<Retrospectives />} />
            <Route path="account" element={<Account />} />
            {/* System administration: ADMIN only */}
            <Route path="admin/users" element={<ProtectedRoute roles={ADMIN}><Users /></ProtectedRoute>} />
            <Route path="admin/audit-log" element={<ProtectedRoute roles={ADMIN}><AuditLog /></ProtectedRoute>} />
          </Route>
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}
