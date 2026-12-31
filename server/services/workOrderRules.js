// Pure business rules for work orders / production orders.
// No database access here, so everything is unit-testable.

const { ROLES } = require('../utils/constants');

// Allowed Kanban transitions. Anything not listed (e.g. TO_DO -> COMPLETED,
// COMPLETED -> TO_DO) is rejected instead of silently skipping process steps.
const TRANSITIONS = {
  TO_DO: ['READY', 'BLOCKED'],
  READY: ['IN_PROGRESS', 'BLOCKED', 'TO_DO'],
  IN_PROGRESS: ['COMPLETED', 'BLOCKED', 'READY'],
  BLOCKED: ['READY', 'IN_PROGRESS', 'TO_DO'],
  COMPLETED: ['IN_PROGRESS'] // "reopen for rework" - managers/admins only
};

function canTransition(from, to) {
  return (TRANSITIONS[from] || []).includes(to);
}

const isManagerRole = (role) => role === ROLES.ADMIN || role === ROLES.PRODUCTION_MANAGER;

/**
 * Team members may only move work orders that are assigned to them.
 * Managers and admins can act on any work order.
 */
function canActOnWorkOrder(user, workOrder) {
  if (!user) return false;
  if (isManagerRole(user.role)) return true;
  return Boolean(user.employeeId) && workOrder.assignedToId === user.employeeId;
}

/**
 * Would adding the edge (workOrderId depends on dependsOnId) create a cycle?
 * `edges` is a list of { workOrderId, dependsOnWorkOrderId }.
 */
function wouldCreateCycle(edges, workOrderId, dependsOnId) {
  // A cycle exists if dependsOnId already (transitively) depends on workOrderId.
  const prereqsOf = new Map();
  for (const e of edges) {
    if (!prereqsOf.has(e.workOrderId)) prereqsOf.set(e.workOrderId, []);
    prereqsOf.get(e.workOrderId).push(e.dependsOnWorkOrderId);
  }
  const seen = new Set();
  const stack = [dependsOnId];
  while (stack.length) {
    const current = stack.pop();
    if (current === workOrderId) return true;
    if (seen.has(current)) continue;
    seen.add(current);
    for (const next of prereqsOf.get(current) || []) stack.push(next);
  }
  return false;
}

/**
 * Derives the parent production order status from its work orders + deadline.
 * Keeps PLANNED / IN_PROGRESS / COMPLETED / DELAYED honest instead of
 * hard-coding IN_PROGRESS at creation and never setting DELAYED.
 */
function deriveOrderStatus({ currentStatus, workOrders, deadline, now = new Date() }) {
  if (currentStatus === 'CANCELLED') return 'CANCELLED';
  if (workOrders.length > 0 && workOrders.every((w) => w.status === 'COMPLETED')) return 'COMPLETED';
  if (new Date(deadline) < now) return 'DELAYED';
  const started = workOrders.some(
    (w) => w.status === 'IN_PROGRESS' || w.status === 'COMPLETED' || (w.status === 'BLOCKED' && w.startedAt)
  );
  return started ? 'IN_PROGRESS' : 'PLANNED';
}

const PROFICIENCY_RANK = { Expert: 3, Intermediate: 2, Beginner: 1 };

const hasSkill = (employee, skillName) =>
  Boolean(skillName) &&
  (employee.skills || []).some((s) => s.skillName.trim().toLowerCase() === skillName.trim().toLowerCase());

/**
 * Picks the best operator for a stage: must hold the required skill; prefers the
 * lowest current utilisation, then the highest proficiency.
 * `employees` items: { id, maxCapacity, skills:[{skillName, proficiency}], openMinutes }
 */
function pickBestEmployee(employees, requiredSkill) {
  if (!requiredSkill) return null;
  const qualified = employees.filter((e) => hasSkill(e, requiredSkill));
  if (qualified.length === 0) return null;

  const util = (e) => (e.openMinutes || 0) / 60 / (e.maxCapacity || 40);
  const prof = (e) =>
    Math.max(
      ...e.skills
        .filter((s) => s.skillName.trim().toLowerCase() === requiredSkill.trim().toLowerCase())
        .map((s) => PROFICIENCY_RANK[s.proficiency] || 1)
    );

  return [...qualified].sort((a, b) => util(a) - util(b) || prof(b) - prof(a))[0];
}

/** Picks the best machine of a type: never a broken one, prefers idle + least queued. */
function pickBestMachine(machines) {
  const usable = machines.filter((m) => m.status !== 'BREAKDOWN' && m.status !== 'MAINTENANCE');
  const pool = usable.length > 0 ? usable : machines; // fall back so planning is never silently dropped
  const rank = (m) => (m.status === 'AVAILABLE' ? 0 : 1);
  return [...pool].sort((a, b) => rank(a) - rank(b) || (a.queued || 0) - (b.queued || 0))[0] || null;
}

module.exports = {
  TRANSITIONS,
  canTransition,
  canActOnWorkOrder,
  isManagerRole,
  wouldCreateCycle,
  deriveOrderStatus,
  hasSkill,
  pickBestEmployee,
  pickBestMachine
};
