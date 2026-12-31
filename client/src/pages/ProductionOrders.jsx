import React, { useEffect, useState } from 'react';
import { apiFetch } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { formatDate, getStatusBadgeClass } from '../utils/formatters';

export default function ProductionOrders() {
  const { canManage, isAdmin } = useAuth();
  const [orders, setOrders] = useState([]);
  const [products, setProducts] = useState([]);
  const [error, setError] = useState('');
  const [filterPriority, setFilterPriority] = useState('ALL');

  const [orderNumber, setOrderNumber] = useState(`PO-2026-${Math.floor(100 + Math.random() * 900)}`);
  const [productId, setProductId] = useState('');
  const [quantity, setQuantity] = useState(20);
  const [priority, setPriority] = useState('HIGH');
  const [deadline, setDeadline] = useState(() => new Date(Date.now() + 7 * 86400000).toISOString().split('T')[0]);

  const loadData = async () => {
    try {
      const [ordData, prodData] = await Promise.all([
        apiFetch('/production-orders'),
        apiFetch('/products')
      ]);
      setOrders(ordData);
      setProducts(prodData);
      if (prodData.length > 0 && !productId) {
        setProductId(prodData[0].id);
      }
    } catch (err) {
      setError(err.message);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleCreate = async (e) => {
    e.preventDefault();
    setError('');
    try {
      await apiFetch('/production-orders', {
        method: 'POST',
        body: JSON.stringify({ orderNumber, productId, quantity, priority, deadline })
      });
      setOrderNumber(`PO-2026-${Math.floor(100 + Math.random() * 900)}`);
      loadData();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleCancel = async (ord) => {
    if (!window.confirm(`Cancel ${ord.orderNumber}? Its open work orders will be removed from the board. Completed work and history are kept.`)) return;
    setError('');
    try {
      await apiFetch(`/production-orders/${ord.id}`, { method: 'PATCH', body: JSON.stringify({ status: 'CANCELLED' }) });
    } catch (err) {
      setError(err.message);
    }
    loadData();
  };

  const handleReschedule = async (ord) => {
    const value = window.prompt(`New deadline for ${ord.orderNumber} (YYYY-MM-DD):`, String(ord.deadline).slice(0, 10));
    if (!value) return;
    setError('');
    try {
      await apiFetch(`/production-orders/${ord.id}`, { method: 'PATCH', body: JSON.stringify({ deadline: value }) });
    } catch (err) {
      setError(err.message);
    }
    loadData();
  };

  const handleDelete = async (ord) => {
    if (!window.confirm(`Permanently delete ${ord.orderNumber}? This cannot be undone.`)) return;
    setError('');
    try {
      await apiFetch(`/production-orders/${ord.id}`, { method: 'DELETE' });
    } catch (err) {
      setError(err.message);
    }
    loadData();
  };

  const filtered = orders.filter((o) => filterPriority === 'ALL' || o.priority === filterPriority);

  return (
    <div>
      <div className="page-header">
        <h1>Production Orders</h1>
        <select value={filterPriority} onChange={(e) => setFilterPriority(e.target.value)} style={{ width: '200px' }}>
          <option value="ALL">All Priorities</option>
          <option value="CRITICAL">Critical</option>
          <option value="HIGH">High</option>
          <option value="MEDIUM">Medium</option>
          <option value="LOW">Low</option>
        </select>
      </div>

      {error && <div className="alert alert-error">{error}</div>}

      {canManage && (
        <div className="card">
          <div className="card-title">Launch New Production Order (Auto-Generates Work Orders)</div>
          <form onSubmit={handleCreate}>
            <div className="form-grid">
              <div className="form-group">
                <label>Order Number</label>
                <input required value={orderNumber} onChange={(e) => setOrderNumber(e.target.value)} />
              </div>
              <div className="form-group">
                <label>Product</label>
                <select required value={productId} onChange={(e) => setProductId(e.target.value)}>
                  {products.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p.stages.length} stages)
                    </option>
                  ))}
                </select>
              </div>
              <div className="form-group">
                <label>Batch Quantity</label>
                <input type="number" min="1" required value={quantity} onChange={(e) => setQuantity(e.target.value)} />
              </div>
              <div className="form-group">
                <label>Priority</label>
                <select value={priority} onChange={(e) => setPriority(e.target.value)}>
                  <option value="LOW">LOW</option>
                  <option value="MEDIUM">MEDIUM</option>
                  <option value="HIGH">HIGH</option>
                  <option value="CRITICAL">CRITICAL</option>
                </select>
              </div>
              <div className="form-group">
                <label>Target Deadline</label>
                <input type="date" required value={deadline} onChange={(e) => setDeadline(e.target.value)} />
              </div>
            </div>
            <button type="submit" className="btn btn-primary">
              Create Order & Generate Work Orders
            </button>
          </form>
        </div>
      )}

      <div className="card">
        <div className="card-title">Scheduled Production Orders</div>
        <div className="table-wrapper">
          <table>
            <thead>
              <tr>
                <th>Order #</th>
                <th>Product</th>
                <th>Qty</th>
                <th>Priority</th>
                <th>Status</th>
                <th>Deadline</th>
                <th>Stage Progress</th>
                {canManage && <th>Actions</th>}
              </tr>
            </thead>
            <tbody>
              {filtered.map((ord) => {
                const doneCount = ord.workOrders.filter((w) => w.status === 'COMPLETED').length;
                const totalCount = ord.workOrders.length;
                return (
                  <tr key={ord.id}>
                    <td style={{ fontWeight: 700 }}>{ord.orderNumber}</td>
                    <td>{ord.product?.name}</td>
                    <td>{ord.quantity} units</td>
                    <td><span className={getStatusBadgeClass(ord.priority)}>{ord.priority}</span></td>
                    <td><span className={getStatusBadgeClass(ord.status)}>{ord.status}</span></td>
                    <td>{formatDate(ord.deadline)}</td>
                    <td>
                      <strong>{doneCount} / {totalCount}</strong> stages completed
                      {ord.workOrders.some((w) => !w.assignedToId && w.status !== 'COMPLETED') && ord.status !== 'CANCELLED' && (
                        <div style={{ color: '#b45309', fontSize: '0.75rem' }}>Some stages need an operator</div>
                      )}
                    </td>
                    {canManage && (
                      <td style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                        {!['COMPLETED', 'CANCELLED'].includes(ord.status) && (
                          <>
                            <button className="btn btn-secondary btn-sm" onClick={() => handleReschedule(ord)}>Reschedule</button>
                            <button className="btn btn-danger btn-sm" onClick={() => handleCancel(ord)}>Cancel</button>
                          </>
                        )}
                        {isAdmin && ['PLANNED', 'CANCELLED'].includes(ord.status) && (
                          <button className="btn btn-danger btn-sm" onClick={() => handleDelete(ord)}>Delete</button>
                        )}
                      </td>
                    )}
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
