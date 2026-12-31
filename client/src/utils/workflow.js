// Mirrors the server's allowed work-order transitions so the UI only offers moves that can succeed.
// (The server is still the source of truth and re-validates every change.)
export const TRANSITIONS = {
  TO_DO: ['READY', 'BLOCKED'],
  READY: ['IN_PROGRESS', 'BLOCKED', 'TO_DO'],
  IN_PROGRESS: ['COMPLETED', 'BLOCKED', 'READY'],
  BLOCKED: ['READY', 'IN_PROGRESS', 'TO_DO'],
  COMPLETED: ['IN_PROGRESS']
};

export const allowedTargets = (status, canManage) =>
  (TRANSITIONS[status] || []).filter((t) => !(status === 'COMPLETED' && !canManage));

// Operators can only move work orders assigned to them; managers/admins can move any.
export const canMoveWorkOrder = (user, canManage, wo) =>
  canManage || (user?.employeeId != null && wo.assignedToId === user.employeeId);

/** Collects the extra info a status change needs (blocker reason / actual minutes). Returns null if cancelled. */
export function buildStatusPayload(wo, targetStatus) {
  const payload = { status: targetStatus };
  if (targetStatus === 'BLOCKED') {
    const reason = window.prompt('Why is this work order blocked?', wo.blockerReason || 'Material shortage / waiting on support');
    if (reason === null) return null;
    payload.blockerReason = reason.trim() || 'Unspecified blocker';
  }
  if (targetStatus === 'COMPLETED') {
    const mins = window.prompt(`Actual minutes spent (planned: ${wo.estimatedMinutes}). Leave empty to skip:`, '');
    if (mins === null) return null;
    if (mins.trim() !== '') {
      const n = Number(mins);
      if (!Number.isInteger(n) || n < 1) {
        window.alert('Please enter a whole number of minutes.');
        return null;
      }
      payload.actualMinutes = n;
    }
  }
  return payload;
}
