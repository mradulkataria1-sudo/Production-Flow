import React, { useEffect, useState } from 'react';
import { apiFetch } from '../services/api';

export default function AuditLog() {
  const [logs, setLogs] = useState([]);
  const [entity, setEntity] = useState('');
  const [error, setError] = useState('');

  const load = async () => {
    try {
      setLogs(await apiFetch(`/admin/audit-log?limit=300${entity ? `&entity=${encodeURIComponent(entity)}` : ''}`));
    } catch (err) {
      setError(err.message);
    }
  };
  useEffect(() => {
    load();
  }, [entity]);

  const entities = ['', 'User', 'Product', 'ProductionOrder', 'WorkOrder', 'Machine', 'QualityInspection', 'Sprint', 'BacklogItem', 'Employee'];

  return (
    <div>
      <div className="page-header">
        <h1>Audit Log</h1>
        <select value={entity} onChange={(e) => setEntity(e.target.value)} style={{ width: 220 }}>
          {entities.map((e) => <option key={e} value={e}>{e || 'All entities'}</option>)}
        </select>
      </div>
      {error && <div className="alert alert-error">{error}</div>}
      <div className="card">
        <div className="table-wrapper">
          <table>
            <thead><tr><th>When</th><th>User</th><th>Action</th><th>Entity</th><th>Details</th></tr></thead>
            <tbody>
              {logs.map((l) => (
                <tr key={l.id}>
                  <td style={{ whiteSpace: 'nowrap' }}>{new Date(l.createdAt).toLocaleString()}</td>
                  <td>{l.user ? `${l.user.name}` : 'System'}</td>
                  <td><span className="badge badge-neutral">{l.action}</span></td>
                  <td>{l.entity}</td>
                  <td style={{ fontSize: '0.85rem' }}>{l.details}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
