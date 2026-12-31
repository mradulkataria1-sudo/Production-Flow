export function formatDate(dateStr) {
  if (!dateStr) return '—';
  return new Date(dateStr).toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric'
  });
}

export function getStatusBadgeClass(status) {
  switch (status) {
    case 'COMPLETED':
    case 'DONE':
    case 'AVAILABLE':
    case 'PASS':
      return 'badge badge-success';
    case 'IN_PROGRESS':
    case 'ACTIVE':
    case 'IN_USE':
    case 'IN_SPRINT':
      return 'badge badge-info';
    case 'READY':
    case 'PLANNED':
    case 'MEDIUM':
    case 'MAINTENANCE':
      return 'badge badge-warning';
    case 'BLOCKED':
    case 'DELAYED':
    case 'BREAKDOWN':
    case 'FAIL':
    case 'CRITICAL':
    case 'HIGH':
      return 'badge badge-danger';
    default:
      return 'badge badge-neutral';
  }
}
