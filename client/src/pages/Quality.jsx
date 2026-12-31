import React, { useEffect, useState } from 'react';
import { apiFetch } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { formatDate, getStatusBadgeClass } from '../utils/formatters';

export default function Quality() {
  const { user, canManage } = useAuth();
  const [inspections, setInspections] = useState([]);
  const [workOrders, setWorkOrders] = useState([]);
  const [employees, setEmployees] = useState([]);
  const [workOrderId, setWorkOrderId] = useState('');
  const [inspectorId, setInspectorId] = useState('');
  const [result, setResult] = useState('PASS');
  const [defectType, setDefectType] = useState('');
  const [defectCount, setDefectCount] = useState(0);
  const [notes, setNotes] = useState('');
  const [error, setError] = useState('');

  const loadData = async () => {
    try {
      const [inspData, woData, empData] = await Promise.all([
        apiFetch('/inspections'),
        apiFetch('/work-orders'),
        apiFetch('/employees')
      ]);
      setInspections(inspData);
      // Only work that has actually been performed can be inspected.
      const inspectable = woData.workOrders.filter((w) => w.status === 'IN_PROGRESS' || w.status === 'COMPLETED');
      setWorkOrders(inspectable);
      setEmployees(empData.employees);
      if (inspectable.length > 0 && !inspectable.some((w) => String(w.id) === String(workOrderId))) setWorkOrderId(inspectable[0].id);
      if (!inspectorId) setInspectorId(user?.employeeId || empData.employees[0]?.id || '');
    } catch (err) {
      setError(err.message);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    try {
      await apiFetch('/inspections', {
        method: 'POST',
        // Operators always sign inspections under their own name (the server enforces it too).
        body: JSON.stringify({ workOrderId, ...(canManage ? { inspectorId } : {}), result, defectType, defectCount, notes })
      });
      setNotes('');
      setDefectType('');
      setDefectCount(0);
      loadData();
    } catch (err) {
      setError(err.message);
    }
  };

  return (
    <div>
      <div className="page-header">
        <h1>Quality Control & Defect Tracking</h1>
      </div>

      {error && <div className="alert alert-error">{error}</div>}

      <div className="card">
        <div className="card-title">Record Quality Inspection Result</div>
        <form onSubmit={handleSubmit}>
          <div className="form-grid">
            <div className="form-group">
              <label>Work Order</label>
              <select value={workOrderId} onChange={(e) => setWorkOrderId(e.target.value)}>
                {workOrders.map((wo) => (
                  <option key={wo.id} value={wo.id}>
                    #{wo.id} — {wo.title}
                  </option>
                ))}
              </select>
            </div>
            <div className="form-group">
              <label>QA Inspector</label>
              {canManage ? (
                <select value={inspectorId} onChange={(e) => setInspectorId(e.target.value)}>
                  {employees.map((emp) => (
                    <option key={emp.id} value={emp.id}>{emp.name}</option>
                  ))}
                </select>
              ) : (
                <input readOnly value={user?.name || ''} title="Inspections are recorded under your own name" />
              )}
            </div>
            <div className="form-group">
              <label>Inspection Result</label>
              <select value={result} onChange={(e) => setResult(e.target.value)}>
                <option value="PASS">PASS (Meets Spec)</option>
                <option value="FAIL">FAIL (Blocks Work Order for Rework)</option>
              </select>
            </div>
            {result === 'FAIL' && (
              <>
                <div className="form-group">
                  <label>Defect Type</label>
                  <input
                    required
                    value={defectType}
                    onChange={(e) => setDefectType(e.target.value)}
                    placeholder="e.g. Surface Burr / Seal Leak"
                  />
                </div>
                <div className="form-group">
                  <label>Defect Count</label>
                  <input
                    type="number"
                    min="1"
                    required
                    value={defectCount}
                    onChange={(e) => setDefectCount(e.target.value)}
                  />
                </div>
              </>
            )}
            <div className="form-group">
              <label>Inspection Notes</label>
              <input
                required
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Micrometer & pressure test observations..."
              />
            </div>
          </div>
          <button type="submit" className="btn btn-primary" disabled={!workOrderId || (!canManage && !user?.employeeId)}>Log Inspection</button>
        </form>
      </div>

      <div className="card">
        <div className="card-title">Inspection History Log</div>
        <table>
          <thead>
            <tr>
              <th>Date</th>
              <th>Work Order</th>
              <th>Inspector</th>
              <th>Result</th>
              <th>Defect Type</th>
              <th>Defects</th>
              <th>Notes</th>
            </tr>
          </thead>
          <tbody>
            {inspections.map((insp) => (
              <tr key={insp.id}>
                <td>{formatDate(insp.inspectedAt)}</td>
                <td style={{ fontWeight: 600 }}>{insp.workOrder?.title}</td>
                <td>{insp.inspector?.name}</td>
                <td><span className={getStatusBadgeClass(insp.result)}>{insp.result}</span></td>
                <td>{insp.defectType || '—'}</td>
                <td>{insp.defectCount}</td>
                <td>{insp.notes}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
