import React, { useEffect, useState } from 'react';
import {
  Chart as ChartJS,
  ArcElement,
  CategoryScale,
  LinearScale,
  BarElement,
  Title,
  Tooltip,
  Legend
} from 'chart.js';
import { Doughnut, Bar } from 'react-chartjs-2';
import { apiFetch } from '../services/api';
import { getStatusBadgeClass } from '../utils/formatters';
import { useAuth } from '../context/AuthContext';

ChartJS.register(ArcElement, CategoryScale, LinearScale, BarElement, Title, Tooltip, Legend);

export default function Dashboard() {
  const { canManage } = useAuth();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadAnalytics = async () => {
    try {
      setLoading(true);
      const res = await apiFetch('/analytics/dashboard');
      setData(res);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAnalytics();
  }, []);

  if (loading) return <div>Loading real-time factory analytics...</div>;
  if (error) return <div className="alert alert-error">{error}</div>;
  if (!data) return null;

  const { summary, statusCounts, downtimeByMachine, employeeWorkload, sprintMetrics, qualitySummary, bottlenecks, recentLogs } = data;

  const woChartData = {
    labels: ['To Do', 'Ready', 'In Progress', 'Blocked', 'Completed'],
    datasets: [
      {
        data: [
          statusCounts.TO_DO,
          statusCounts.READY,
          statusCounts.IN_PROGRESS,
          statusCounts.BLOCKED,
          statusCounts.COMPLETED
        ],
        backgroundColor: ['#94a3b8', '#f59e0b', '#2563eb', '#dc2626', '#16a34a']
      }
    ]
  };

  const workloadChartData = {
    labels: employeeWorkload.map((e) => e.name),
    datasets: [
      {
        label: 'Assigned Work (Hours)',
        data: employeeWorkload.map((e) => e.activeHours),
        backgroundColor: '#2563eb'
      },
      {
        label: 'Weekly Capacity (Hours)',
        data: employeeWorkload.map((e) => e.maxCapacity),
        backgroundColor: '#cbd5e1'
      }
    ]
  };

  const downtimeChartData = {
    labels: downtimeByMachine.map((m) => m.code),
    datasets: [
      {
        label: 'Downtime (Minutes)',
        data: downtimeByMachine.map((m) => m.downtimeMin),
        backgroundColor: '#dc2626'
      }
    ]
  };

  return (
    <div>
      <div className="page-header">
        <h1>Manufacturing & Agile Operations Dashboard</h1>
        <button className="btn btn-secondary" onClick={loadAnalytics}>
          Refresh Metrics
        </button>
      </div>

      {/* KPI Cards */}
      <div className="kpi-grid">
        <div className="kpi-card">
          <div className="kpi-label">Active Production Orders</div>
          <div className="kpi-value">{summary.activeOrders} / {summary.totalOrders}</div>
          <div className="kpi-sub">{summary.totalUnitsOrdered} total units scheduled</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Work Orders Completed</div>
          <div className="kpi-value">{summary.completedWorkOrders} / {summary.totalWorkOrders}</div>
          <div className="kpi-sub">{summary.blockedWorkOrders} currently blocked</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Machine Downtime</div>
          <div className="kpi-value" style={{ color: summary.totalDowntimeMinutes > 0 ? '#dc2626' : '#16a34a' }}>
            {summary.totalDowntimeMinutes} min
          </div>
          <div className="kpi-sub">Across {downtimeByMachine.length} shop floor machines</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Overdue Orders</div>
          <div className="kpi-value" style={{ color: summary.overdueOrders > 0 ? '#dc2626' : '#16a34a' }}>{summary.overdueOrders}</div>
          <div className="kpi-sub">
            On-time delivery: {summary.onTimeDeliveryPct === null ? 'no completed orders yet' : `${summary.onTimeDeliveryPct}%`}
            {summary.estimateAccuracyPct !== null && ` | Actual vs planned time: ${summary.estimateAccuracyPct}%`}
          </div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">First-Pass Quality Yield</div>
          <div className="kpi-value">{summary.qualityPassRate === null ? '—' : `${summary.qualityPassRate}%`}</div>
          <div className="kpi-sub">
            {qualitySummary.passCount} Pass / {qualitySummary.failCount} Fail ({qualitySummary.totalDefects} defects)
          </div>
        </div>
        {sprintMetrics && (
          <div className="kpi-card">
            <div className="kpi-label">Active Sprint Velocity</div>
            <div className="kpi-value">{sprintMetrics.completedPoints} / {sprintMetrics.totalPoints} pts</div>
            <div className="kpi-sub">{sprintMetrics.progressPct}% of sprint goal complete</div>
          </div>
        )}
      </div>

      {/* Bottleneck Detection Panel */}
      <div className="card">
        <div className="card-title">
          <span>Automated Bottleneck & Constraint Detection</span>
          <span className="badge badge-danger">{bottlenecks.length} Active Alerts</span>
        </div>
        {bottlenecks.length === 0 ? (
          <div style={{ color: '#16a34a', fontWeight: 600 }}>
            No bottlenecks detected. All stations and WIP limits are operating within normal thresholds.
          </div>
        ) : (
          <div className="table-wrapper">
            <table>
              <thead>
                <tr>
                  <th>Severity</th>
                  <th>Constraint / Bottleneck Area</th>
                  <th>Diagnostic Details</th>
                </tr>
              </thead>
              <tbody>
                {bottlenecks.map((b, idx) => (
                  <tr key={idx}>
                    <td>
                      <span className={getStatusBadgeClass(b.severity)}>{b.severity}</span>
                    </td>
                    <td style={{ fontWeight: 600 }}>{b.area}</td>
                    <td>{b.description}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Charts Row */}
      <div className="grid-3">
        <div className="card">
          <div className="card-title">Work-Order Status Distribution</div>
          <div style={{ maxWidth: '280px', margin: '0 auto' }}>
            <Doughnut data={woChartData} />
          </div>
        </div>

        <div className="card">
          <div className="card-title">Employee Workload vs. Capacity</div>
          <Bar data={workloadChartData} options={{ responsive: true }} />
        </div>

        <div className="card">
          <div className="card-title">Machine Downtime (Minutes)</div>
          <Bar data={downtimeChartData} options={{ responsive: true }} />
        </div>
      </div>

      {/* Sprint Progress & Activity Log */}
      <div className="grid-2">
        {sprintMetrics && (
          <div className="card">
            <div className="card-title">Active Agile Sprint Progress</div>
            <p style={{ fontWeight: 600, marginBottom: '4px' }}>{sprintMetrics.name}</p>
            <p style={{ fontSize: '0.88rem', color: '#64748b', marginBottom: '14px' }}>
              Goal: {sprintMetrics.goal}
            </p>
            <div style={{ background: '#e2e8f0', height: '16px', borderRadius: '999px', overflow: 'hidden' }}>
              <div
                style={{
                  width: `${sprintMetrics.progressPct}%`,
                  background: '#16a34a',
                  height: '100%'
                }}
              />
            </div>
            <div style={{ marginTop: '8px', fontSize: '0.85rem', color: '#475569' }}>
              {sprintMetrics.completedPoints} of {sprintMetrics.totalPoints} Story Points Completed (Capacity: {sprintMetrics.capacityPoints} pts)
            </div>
          </div>
        )}

        {canManage && (
        <div className="card">
          <div className="card-title">Recent Activity</div>
          <table>
            <thead>
              <tr>
                <th>Action</th>
                <th>Details</th>
                <th>User</th>
              </tr>
            </thead>
            <tbody>
              {recentLogs.map((log) => (
                <tr key={log.id}>
                  <td><span className="badge badge-neutral">{log.action}</span></td>
                  <td>{log.details}</td>
                  <td>{log.user?.name || 'System'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        )}
      </div>
    </div>
  );
}
