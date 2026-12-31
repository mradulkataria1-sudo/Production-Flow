import React, { useEffect, useState } from 'react';
import { apiFetch } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { getStatusBadgeClass } from '../utils/formatters';
import { canMoveWorkOrder, buildStatusPayload } from '../utils/workflow';

const COLUMNS = [
  { key: 'TO_DO', label: 'To Do' },
  { key: 'READY', label: 'Ready' },
  { key: 'IN_PROGRESS', label: 'In Progress' },
  { key: 'BLOCKED', label: 'Blocked' },
  { key: 'COMPLETED', label: 'Completed' }
];

export default function Kanban() {
  const { user, canManage } = useAuth();
  const [workOrders, setWorkOrders] = useState([]);
  const [wipLimits, setWipLimits] = useState({ READY: 8, IN_PROGRESS: 4 });
  const [draggedId, setDraggedId] = useState(null);
  const [error, setError] = useState('');

  const loadBoard = async () => {
    try {
      const data = await apiFetch('/work-orders');
      setWorkOrders(data.workOrders);
      setWipLimits(data.wipLimits);
    } catch (err) {
      setError(err.message);
    }
  };

  useEffect(() => {
    loadBoard();
  }, []);

  const handleDragStart = (e, id) => {
    setDraggedId(id);
    e.dataTransfer.setData('text/plain', String(id));
  };

  const handleDragOver = (e) => {
    e.preventDefault();
  };

  const handleDrop = async (e, targetStatus) => {
    e.preventDefault();
    const id = draggedId || Number(e.dataTransfer.getData('text/plain'));
    setDraggedId(null);
    if (!id) return;

    const wo = workOrders.find((w) => w.id === id);
    if (!wo || wo.status === targetStatus) return; // dropped on the same column: nothing to do
    if (!canMoveWorkOrder(user, canManage, wo)) {
      setError('You can only move work orders that are assigned to you.');
      return;
    }

    setError('');
    const payload = buildStatusPayload(wo, targetStatus); // asks for blocker reason / actual minutes
    if (!payload) return;
    try {
      await apiFetch(`/work-orders/${id}`, { method: 'PATCH', body: JSON.stringify(payload) });
    } catch (err) {
      setError(err.message);
    }
    loadBoard();
  };

  return (
    <div>
      <div className="page-header">
        <div>
          <h1>Shop Floor Kanban Board</h1>
          <p style={{ fontSize: '0.85rem', color: '#64748b' }}>
            Drag and drop work orders across columns. Cards outlined in blue are yours. WIP limits, prerequisites, machine availability and QA results are enforced automatically.
          </p>
        </div>
        <button className="btn btn-secondary" onClick={loadBoard}>
          Sync Board
        </button>
      </div>

      {error && <div className="alert alert-error">{error}</div>}

      <div className="kanban-board">
        {COLUMNS.map((col) => {
          const items = workOrders.filter((w) => w.status === col.key);
          const limit = wipLimits[col.key];
          const isNearLimit = limit && limit < 90 && items.length >= limit;

          return (
            <div
              key={col.key}
              className="kanban-column"
              onDragOver={handleDragOver}
              onDrop={(e) => handleDrop(e, col.key)}
            >
              <div className="kanban-column-header">
                <span>{col.label}</span>
                <span className={isNearLimit ? 'badge badge-danger' : 'badge badge-neutral'}>
                  {items.length} {limit && limit < 90 ? `/ ${limit} WIP` : ''}
                </span>
              </div>

              {items.map((wo) => (
                <div
                  key={wo.id}
                  draggable={canMoveWorkOrder(user, canManage, wo)}
                  onDragStart={(e) => handleDragStart(e, wo.id)}
                  className={`kanban-card ${wo.status === 'BLOCKED' ? 'blocked' : ''}`}
                  style={{ opacity: canMoveWorkOrder(user, canManage, wo) ? 1 : 0.75, cursor: canMoveWorkOrder(user, canManage, wo) ? 'grab' : 'default', outline: user?.employeeId && wo.assignedToId === user.employeeId ? '2px solid #2563eb' : 'none' }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '6px' }}>
                    <span style={{ fontSize: '0.75rem', fontWeight: 700, color: '#64748b' }}>#{wo.id}</span>
                    <span className={getStatusBadgeClass(wo.priority)}>{wo.priority}</span>
                  </div>
                  <div className="kanban-card-title">{wo.title}</div>
                  <div className="kanban-card-meta">
                    <span>Operator: <strong>{wo.assignedTo?.name || 'Unassigned'}</strong></span>
                    <span>Machine: <strong>{wo.machine?.code || 'Manual'}</strong></span>
                    <span>Est. Duration: {wo.estimatedMinutes} min</span>
                    {wo.dependencies.length > 0 && (
                      <span>
                        Prereq: {wo.dependencies.map((d) => `#${d.dependsOnWorkOrder.id} (${d.dependsOnWorkOrder.status})`).join(', ')}
                      </span>
                    )}
                    {wo.blockerReason && (
                      <span style={{ color: '#dc2626', fontWeight: 600 }}>
                        Blocker: {wo.blockerReason}
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          );
        })}
      </div>
    </div>
  );
}
