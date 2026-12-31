import React, { useEffect, useState } from 'react';
import { apiFetch, withOverride } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { getStatusBadgeClass } from '../utils/formatters';
import { allowedTargets, canMoveWorkOrder, buildStatusPayload } from '../utils/workflow';

export default function WorkOrders() {
  const { user, canManage } = useAuth();
  const [workOrders, setWorkOrders] = useState([]);
  const [employees, setEmployees] = useState([]);
  const [machines, setMachines] = useState([]);
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [mineOnly, setMineOnly] = useState(!canManage);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const loadAll = async () => {
    try {
      const [woRes, empRes, macRes] = await Promise.all([apiFetch('/work-orders'), apiFetch('/employees'), apiFetch('/machines')]);
      setWorkOrders(woRes.workOrders);
      setEmployees(empRes.employees);
      setMachines(macRes);
    } catch (err) {
      setError(err.message);
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  // Managers get an "override?" confirmation when a skill / capacity / machine-type rule is hit.
  const handleUpdate = async (woId, payload) => {
    setError('');
    setMessage('');
    try {
      await withOverride((override) =>
        apiFetch(`/work-orders/${woId}`, { method: 'PATCH', body: JSON.stringify(override ? { ...payload, override: true } : payload) })
      , canManage ? window.confirm : () => false);
      setMessage(`Work Order #${woId} updated.`);
    } catch (err) {
      setError(err.message);
    }
    loadAll();
  };

  const handleStatus = (wo, target) => {
    const payload = buildStatusPayload(wo, target);
    if (payload) handleUpdate(wo.id, payload);
    else loadAll(); // reset the dropdown
  };

  const handleReportBlocker = (wo) => handleStatus(wo, 'BLOCKED');

  const handleAddPrereq = async (wo) => {
    const id = window.prompt(`Work order ID that #${wo.id} must wait for (same production order):`);
    if (!id) return;
    try {
      await apiFetch(`/work-orders/${wo.id}/dependencies`, { method: 'POST', body: JSON.stringify({ dependsOnWorkOrderId: Number(id) }) });
      setMessage('Prerequisite added.');
    } catch (err) {
      setError(err.message);
    }
    loadAll();
  };

  const handleRemovePrereq = async (wo, dep) => {
    try {
      await apiFetch(`/work-orders/${wo.id}/dependencies/${dep.id}`, { method: 'DELETE' });
    } catch (err) {
      setError(err.message);
    }
    loadAll();
  };

  const filtered = workOrders
    .filter((w) => statusFilter === 'ALL' || w.status === statusFilter)
    .filter((w) => !mineOnly || w.assignedToId === user?.employeeId);

  return (
    <div>
      <div className="page-header">
        <h1>Work-Order Management & Dependencies</h1>
        <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
          {user?.employeeId && (
            <label style={{ fontSize: '0.85rem', display: 'flex', gap: 6, alignItems: 'center' }}>
              <input type="checkbox" checked={mineOnly} onChange={(e) => setMineOnly(e.target.checked)} style={{ width: 'auto' }} />
              My work orders only
            </label>
          )}
          <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} style={{ width: '200px' }}>
            <option value="ALL">All Statuses</option>
            <option value="TO_DO">To Do</option>
            <option value="READY">Ready</option>
            <option value="IN_PROGRESS">In Progress</option>
            <option value="BLOCKED">Blocked</option>
            <option value="COMPLETED">Completed</option>
          </select>
        </div>
      </div>

      {error && <div className="alert alert-error">{error}</div>}
      {message && <div className="alert alert-success">{message}</div>}
      {!canManage && (
        <p style={{ fontSize: '0.85rem', color: '#64748b', marginBottom: 12 }}>
          You can update the status of work orders assigned to you. Assignment, machines and priorities are managed by Production Managers.
        </p>
      )}

      <div className="card">
        <div className="table-wrapper">
          <table>
            <thead>
              <tr>
                <th>ID</th>
                <th>Work Order Title</th>
                <th>Prerequisites</th>
                <th>Assigned Operator</th>
                <th>Machine</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((wo) => {
                const movable = canMoveWorkOrder(user, canManage, wo);
                const targets = allowedTargets(wo.status, canManage);
                return (
                  <tr key={wo.id}>
                    <td>#{wo.id}</td>
                    <td>
                      <div style={{ fontWeight: 600 }}>{wo.title}</div>
                      <div style={{ fontSize: '0.78rem', color: '#64748b' }}>
                        Est: {wo.estimatedMinutes} min{wo.actualMinutes ? ` | Actual: ${wo.actualMinutes} min` : ''} | Priority: {wo.priority}
                      </div>
                      {wo.isBlocked && (
                        <div style={{ color: '#dc2626', fontSize: '0.8rem', fontWeight: 600, marginTop: '4px' }}>
                          Blocker{wo.blockType ? ` (${wo.blockType})` : ''}: {wo.blockerReason}
                        </div>
                      )}
                    </td>
                    <td>
                      {wo.dependencies.length === 0 ? (
                        <span style={{ color: '#94a3b8', fontSize: '0.8rem' }}>None</span>
                      ) : (
                        wo.dependencies.map((d) => (
                          <div key={d.id} style={{ fontSize: '0.78rem' }}>
                            #{d.dependsOnWorkOrder.id} ({d.dependsOnWorkOrder.status})
                            {canManage && (
                              <button className="btn btn-secondary btn-sm" style={{ marginLeft: 6, padding: '0 6px' }} title="Remove prerequisite" onClick={() => handleRemovePrereq(wo, d)}>×</button>
                            )}
                          </div>
                        ))
                      )}
                      {canManage && wo.status !== 'COMPLETED' && wo.status !== 'IN_PROGRESS' && (
                        <button className="btn btn-secondary btn-sm" style={{ marginTop: 4 }} onClick={() => handleAddPrereq(wo)}>+ Prereq</button>
                      )}
                    </td>
                    <td>
                      {canManage ? (
                        <select value={wo.assignedToId || ''} onChange={(e) => handleUpdate(wo.id, { assignedToId: e.target.value || null })}>
                          <option value="">Unassigned</option>
                          {employees.map((emp) => <option key={emp.id} value={emp.id}>{emp.name}</option>)}
                        </select>
                      ) : (
                        wo.assignedTo?.name || <span style={{ color: '#dc2626' }}>Unassigned</span>
                      )}
                      {wo.stage?.requiredSkill && (
                        <div style={{ fontSize: '0.72rem', color: '#64748b' }}>Needs: {wo.stage.requiredSkill}</div>
                      )}
                    </td>
                    <td>
                      {canManage ? (
                        <select value={wo.machineId || ''} onChange={(e) => handleUpdate(wo.id, { machineId: e.target.value || null })}>
                          <option value="">No Machine</option>
                          {machines.map((m) => <option key={m.id} value={m.id}>{m.code} ({m.status})</option>)}
                        </select>
                      ) : (
                        wo.machine ? `${wo.machine.code} (${wo.machine.status})` : 'Manual'
                      )}
                    </td>
                    <td>
                      <select
                        value={wo.status}
                        disabled={!movable || targets.length === 0}
                        title={movable ? '' : 'Only the assigned operator or a manager can change this'}
                        onChange={(e) => handleStatus(wo, e.target.value)}
                        className={getStatusBadgeClass(wo.status)}
                      >
                        <option value={wo.status}>{wo.status}</option>
                        {targets.map((t) => <option key={t} value={t}>{t}</option>)}
                      </select>
                    </td>
                    <td>
                      {movable && wo.status !== 'BLOCKED' && wo.status !== 'COMPLETED' && (
                        <button className="btn btn-danger btn-sm" onClick={() => handleReportBlocker(wo)}>Flag Blocker</button>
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
