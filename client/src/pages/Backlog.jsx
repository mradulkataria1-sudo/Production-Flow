import React, { useEffect, useState } from 'react';
import { apiFetch } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { getStatusBadgeClass } from '../utils/formatters';

export default function Backlog() {
  const { canManage, isAdmin } = useAuth();
  const [items, setItems] = useState([]);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState('Process Improvement');
  const [priority, setPriority] = useState('HIGH');
  const [acceptanceCriteria, setAcceptanceCriteria] = useState('');
  const [storyPoints, setStoryPoints] = useState(3);
  const [error, setError] = useState('');

  const loadBacklog = async () => {
    try {
      const data = await apiFetch('/backlog');
      setItems(data);
    } catch (err) {
      setError(err.message);
    }
  };

  useEffect(() => {
    loadBacklog();
  }, []);

  const handlePriority = async (item, priority) => {
    setError('');
    try {
      await apiFetch(`/backlog/${item.id}`, { method: 'PATCH', body: JSON.stringify({ priority }) });
    } catch (err) {
      setError(err.message);
    }
    loadBacklog();
  };

  const handleDelete = async (item) => {
    if (!window.confirm(`Delete backlog item "${item.title}"?`)) return;
    setError('');
    try {
      await apiFetch(`/backlog/${item.id}`, { method: 'DELETE' });
    } catch (err) {
      setError(err.message);
    }
    loadBacklog();
  };

  const handleCreate = async (e) => {
    e.preventDefault();
    setError('');
    try {
      await apiFetch('/backlog', {
        method: 'POST',
        body: JSON.stringify({ title, description, category, priority, acceptanceCriteria, storyPoints })
      });
      setTitle('');
      setDescription('');
      setAcceptanceCriteria('');
      loadBacklog();
    } catch (err) {
      setError(err.message);
    }
  };

  return (
    <div>
      <div className="page-header">
        <h1>Agile Continuous Improvement Backlog</h1>
      </div>

      {error && <div className="alert alert-error">{error}</div>}

      <div className="card">
        <div className="card-title">Create Improvement Backlog Item</div>
        <form onSubmit={handleCreate}>
          <div className="form-grid">
            <div className="form-group">
              <label>Improvement Title</label>
              <input required value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Poka-Yoke Sensor on Bay B" />
            </div>
            <div className="form-group">
              <label>Category</label>
              <select value={category} onChange={(e) => setCategory(e.target.value)}>
                <option value="Process Improvement">Process Improvement</option>
                <option value="Tooling">Tooling</option>
                <option value="Safety">Safety</option>
                <option value="Quality">Quality</option>
              </select>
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
              <label>Story Points (Fibonacci)</label>
              <select value={storyPoints} onChange={(e) => setStoryPoints(e.target.value)}>
                <option value="1">1 pt</option>
                <option value="2">2 pts</option>
                <option value="3">3 pts</option>
                <option value="5">5 pts</option>
                <option value="8">8 pts</option>
                <option value="13">13 pts</option>
              </select>
            </div>
          </div>
          <div className="form-grid">
            <div className="form-group">
              <label>Description</label>
              <input required value={description} onChange={(e) => setDescription(e.target.value)} />
            </div>
            <div className="form-group">
              <label>Acceptance Criteria (Definition of Done)</label>
              <input required value={acceptanceCriteria} onChange={(e) => setAcceptanceCriteria(e.target.value)} />
            </div>
          </div>
          <button type="submit" className="btn btn-primary">Add to Backlog</button>
        </form>
      </div>

      <div className="card">
        <div className="card-title">Prioritized Product & Process Backlog</div>
        <table>
          <thead>
            <tr>
              <th>Title & Description</th>
              <th>Category</th>
              <th>Priority</th>
              <th>Acceptance Criteria</th>
              <th>Points</th>
              <th>Status</th>
              {isAdmin && <th>Admin</th>}
            </tr>
          </thead>
          <tbody>
            {items.map((item) => (
              <tr key={item.id}>
                <td>
                  <div style={{ fontWeight: 600 }}>{item.title}</div>
                  <div style={{ fontSize: '0.8rem', color: '#64748b' }}>{item.description}</div>
                </td>
                <td>{item.category}</td>
                <td>
                  {canManage && item.status !== 'DONE' ? (
                    <select value={item.priority} onChange={(e) => handlePriority(item, e.target.value)}>
                      <option value="LOW">LOW</option>
                      <option value="MEDIUM">MEDIUM</option>
                      <option value="HIGH">HIGH</option>
                      <option value="CRITICAL">CRITICAL</option>
                    </select>
                  ) : (
                    <span className={getStatusBadgeClass(item.priority)}>{item.priority}</span>
                  )}
                </td>
                <td style={{ fontSize: '0.85rem' }}>{item.acceptanceCriteria}</td>
                <td><strong>{item.storyPoints} pts</strong></td>
                <td><span className={getStatusBadgeClass(item.status)}>{item.status}</span></td>
                {isAdmin && (
                  <td>
                    {item.status === 'BACKLOG' && <button className="btn btn-danger btn-sm" onClick={() => handleDelete(item)}>Delete</button>}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
