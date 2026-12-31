import React, { useEffect, useState } from 'react';
import { apiFetch } from '../services/api';
import { useAuth } from '../context/AuthContext';
import ConfirmModal from '../components/ConfirmModal';

export default function Products() {
  const { canManage, isAdmin } = useAuth();
  const [products, setProducts] = useState([]);
  const [search, setSearch] = useState('');
  const [error, setError] = useState('');
  const [editingId, setEditingId] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);

  const [name, setName] = useState('');
  const [sku, setSku] = useState('');
  const [category, setCategory] = useState('Hydraulics');
  const [description, setDescription] = useState('');
  const [stages, setStages] = useState([
    { name: 'CNC Machining', sequenceOrder: 1, estimatedMinutes: 90, requiredSkill: 'CNC Milling', machineType: 'CNC Mill' },
    { name: 'Final Assembly & QA', sequenceOrder: 2, estimatedMinutes: 60, requiredSkill: 'Precision Assembly', machineType: 'Assembly Rig' }
  ]);

  const loadProducts = async () => {
    try {
      const data = await apiFetch('/products');
      setProducts(data);
    } catch (err) {
      setError(err.message);
    }
  };

  useEffect(() => {
    loadProducts();
  }, []);

  const resetForm = () => {
    setEditingId(null);
    setName('');
    setSku('');
    setCategory('Hydraulics');
    setDescription('');
    setStages([
      { name: 'Primary Machining', sequenceOrder: 1, estimatedMinutes: 60, requiredSkill: 'CNC Milling', machineType: 'CNC Mill' }
    ]);
  };

  const handleAddStage = () => {
    setStages([
      ...stages,
      {
        name: '',
        sequenceOrder: stages.length + 1,
        estimatedMinutes: 60,
        requiredSkill: '',
        machineType: ''
      }
    ]);
  };

  const handleStageChange = (index, field, value) => {
    const updated = [...stages];
    updated[index] = { ...updated[index], [field]: value }; // new object: never mutate state in place
    setStages(updated);
  };

  const handleRemoveStage = (index) => {
    const updated = stages.filter((_, idx) => idx !== index).map((s, idx) => ({ ...s, sequenceOrder: idx + 1 }));
    setStages(updated);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    try {
      if (editingId) {
        await apiFetch(`/products/${editingId}`, {
          method: 'PUT',
          body: JSON.stringify({ name, sku, category, description, stages })
        });
      } else {
        await apiFetch('/products', {
          method: 'POST',
          body: JSON.stringify({ name, sku, category, description, stages })
        });
      }
      resetForm();
      loadProducts();
    } catch (err) {
      setError(err.message);
    }
  };

  const startEdit = (prod) => {
    setEditingId(prod.id);
    setName(prod.name);
    setSku(prod.sku);
    setCategory(prod.category);
    setDescription(prod.description || '');
    setStages(
      prod.stages.map((s) => ({
        name: s.name,
        sequenceOrder: s.sequenceOrder,
        estimatedMinutes: s.estimatedMinutes,
        requiredSkill: s.requiredSkill || '',
        machineType: s.machineType || ''
      }))
    );
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    try {
      await apiFetch(`/products/${deleteTarget.id}`, { method: 'DELETE' });
      setDeleteTarget(null);
      loadProducts();
    } catch (err) {
      setError(err.message);
      setDeleteTarget(null);
    }
  };

  const filtered = products.filter(
    (p) =>
      p.name.toLowerCase().includes(search.toLowerCase()) ||
      p.sku.toLowerCase().includes(search.toLowerCase())
  );

  return (
    <div>
      <div className="page-header">
        <h1>Product Catalog & Manufacturing Workflow Stages</h1>
        <input
          type="text"
          placeholder="Search products by name or SKU..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          style={{ width: '280px' }}
        />
      </div>

      {error && <div className="alert alert-error">{error}</div>}

      {canManage && (
        <div className="card">
          <div className="card-title">
            <span>{editingId ? 'Edit Product & Workflow' : 'Define New Product & Manufacturing Routing'}</span>
            {editingId && (
              <button className="btn btn-secondary btn-sm" onClick={resetForm}>
                Cancel Edit
              </button>
            )}
          </div>
          <form onSubmit={handleSubmit}>
            <div className="form-grid">
              <div className="form-group">
                <label>Product Name</label>
                <input required value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Servo Valve V4" />
              </div>
              <div className="form-group">
                <label>SKU Code</label>
                <input required value={sku} onChange={(e) => setSku(e.target.value)} placeholder="e.g. PRD-SRV-004" />
              </div>
              <div className="form-group">
                <label>Category</label>
                <input value={category} onChange={(e) => setCategory(e.target.value)} />
              </div>
              <div className="form-group">
                <label>Description</label>
                <input value={description} onChange={(e) => setDescription(e.target.value)} />
              </div>
            </div>

            <div style={{ marginBottom: '12px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                <label style={{ fontWeight: 600, fontSize: '0.88rem' }}>Sequential Manufacturing Stages</label>
                <button type="button" className="btn btn-secondary btn-sm" onClick={handleAddStage}>
                  + Add Workflow Stage
                </button>
              </div>
              {stages.map((st, idx) => (
                <div key={idx} className="form-grid" style={{ alignItems: 'end', background: '#f8fafc', padding: '10px', borderRadius: '6px' }}>
                  <div className="form-group">
                    <label>Stage #{idx + 1} Name</label>
                    <input
                      required
                      value={st.name}
                      onChange={(e) => handleStageChange(idx, 'name', e.target.value)}
                      placeholder="e.g. CNC Roughing"
                    />
                  </div>
                  <div className="form-group">
                    <label>Est. Minutes</label>
                    <input
                      type="number"
                      required
                      value={st.estimatedMinutes}
                      onChange={(e) => handleStageChange(idx, 'estimatedMinutes', e.target.value)}
                    />
                  </div>
                  <div className="form-group">
                    <label>Required Skill</label>
                    <input
                      value={st.requiredSkill}
                      onChange={(e) => handleStageChange(idx, 'requiredSkill', e.target.value)}
                      placeholder="e.g. CNC Milling"
                    />
                  </div>
                  <div className="form-group">
                    <label>Machine Type</label>
                    <input
                      value={st.machineType}
                      onChange={(e) => handleStageChange(idx, 'machineType', e.target.value)}
                      placeholder="e.g. CNC Mill"
                    />
                  </div>
                  <div className="form-group">
                    <button
                      type="button"
                      className="btn btn-danger btn-sm"
                      onClick={() => handleRemoveStage(idx)}
                      disabled={stages.length === 1}
                    >
                      Remove
                    </button>
                  </div>
                </div>
              ))}
            </div>

            <button type="submit" className="btn btn-primary">
              {editingId ? 'Save Product Changes' : 'Create Product'}
            </button>
          </form>
        </div>
      )}

      <div className="grid-2">
        {filtered.map((prod) => (
          <div key={prod.id} className="card">
            <div className="card-title">
              <div>
                <strong>{prod.name}</strong>{' '}
                <span className="badge badge-info">{prod.sku}</span>
              </div>
              {canManage && (
                <div style={{ display: 'flex', gap: '6px' }}>
                  <button className="btn btn-secondary btn-sm" onClick={() => startEdit(prod)}>
                    Edit
                  </button>
                  {isAdmin && (
                    <button className="btn btn-danger btn-sm" onClick={() => setDeleteTarget(prod)}>
                      Delete
                    </button>
                  )}
                </div>
              )}
            </div>
            <p style={{ fontSize: '0.88rem', color: '#64748b', marginBottom: '12px' }}>
              {prod.description || 'No description provided.'}
            </p>
            <table>
              <thead>
                <tr>
                  <th>Step</th>
                  <th>Stage Name</th>
                  <th>Skill</th>
                  <th>Machine Type</th>
                  <th>Est. Time</th>
                </tr>
              </thead>
              <tbody>
                {prod.stages.map((st) => (
                  <tr key={st.id}>
                    <td>#{st.sequenceOrder}</td>
                    <td style={{ fontWeight: 600 }}>{st.name}</td>
                    <td>{st.requiredSkill || '—'}</td>
                    <td>{st.machineType || '—'}</td>
                    <td>{st.estimatedMinutes} min</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ))}
      </div>

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Delete Product"
        message={`Delete "${deleteTarget?.name}" and its workflow stages? Products that already have production orders cannot be deleted.`}
        onConfirm={confirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
