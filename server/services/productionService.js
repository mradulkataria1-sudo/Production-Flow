const { prisma } = require('../utils/prisma');
const { badRequest, conflict, forbidden } = require('../utils/errors');
const rules = require('./workOrderRules');

const envInt = (name, fallback) => {
  const n = Number(process.env[name]);
  return Number.isInteger(n) && n > 0 ? n : fallback;
};

const WIP_LIMITS = {
  TO_DO: 99,
  READY: envInt('WIP_LIMIT_READY', 8),
  IN_PROGRESS: envInt('WIP_LIMIT_IN_PROGRESS', 4),
  BLOCKED: 10,
  COMPLETED: 999
};

// Work orders that belong to a cancelled production order are "dead" and must
// not count towards WIP, workloads, machine queues or the Kanban board.
const LIVE_ORDER = { productionOrder: { status: { not: 'CANCELLED' } } };
const OPEN_AND_LIVE = { status: { not: 'COMPLETED' }, ...LIVE_ORDER };

const MACHINE_DOWN = ['BREAKDOWN', 'MAINTENANCE'];

/**
 * Generates WorkOrders + sequential dependencies from a Product's routing.
 * - Machine: never picks a broken machine when a healthy one exists; prefers idle / least queued.
 * - Operator: auto-assigns the least-loaded employee who holds the stage's required skill.
 * Pass a transaction client as `db` so a failure part-way leaves nothing behind.
 */
async function generateWorkOrdersForOrder(productionOrder, db = prisma) {
  const stages = await db.productStage.findMany({
    where: { productId: productionOrder.productId },
    orderBy: { sequenceOrder: 'asc' }
  });
  if (stages.length === 0) {
    throw badRequest('This product has no workflow stages, so no work orders can be generated. Add stages first.');
  }

  const employees = await db.employee.findMany({
    include: { skills: true, workOrders: { where: OPEN_AND_LIVE, select: { estimatedMinutes: true } } }
  });
  const staff = employees.map((e) => ({
    id: e.id,
    maxCapacity: e.maxCapacity,
    skills: e.skills,
    openMinutes: e.workOrders.reduce((s, w) => s + w.estimatedMinutes, 0)
  }));

  const machines = await db.machine.findMany({
    include: { workOrders: { where: OPEN_AND_LIVE, select: { id: true } } }
  });
  const fleet = machines.map((m) => ({ id: m.id, type: m.type, status: m.status, queued: m.workOrders.length }));

  const created = [];
  for (let i = 0; i < stages.length; i++) {
    const stage = stages[i];

    const machine = stage.machineType
      ? rules.pickBestMachine(fleet.filter((m) => m.type === stage.machineType))
      : null;
    const operator = rules.pickBestEmployee(staff, stage.requiredSkill);

    const wo = await db.workOrder.create({
      data: {
        productionOrderId: productionOrder.id,
        stageId: stage.id,
        title: `${productionOrder.orderNumber} - Stage ${stage.sequenceOrder}: ${stage.name}`,
        // First stage starts READY; later stages wait for their prerequisite.
        status: i === 0 ? 'READY' : 'TO_DO',
        priority: productionOrder.priority,
        machineId: machine ? machine.id : null,
        assignedToId: operator ? operator.id : null,
        estimatedMinutes: stage.estimatedMinutes
      }
    });

    if (machine) machine.queued += 1;
    if (operator) operator.openMinutes += stage.estimatedMinutes;

    if (i > 0) {
      await db.workOrderDependency.create({
        data: { workOrderId: wo.id, dependsOnWorkOrderId: created[i - 1].id }
      });
    }
    created.push(wo);
  }
  return created;
}

/** Re-derives and stores the production order status (PLANNED/IN_PROGRESS/COMPLETED/DELAYED). */
async function recomputeOrderStatus(orderId, db = prisma) {
  const order = await db.productionOrder.findUnique({
    where: { id: orderId },
    include: { workOrders: { select: { status: true, startedAt: true } } }
  });
  if (!order) return null;

  const status = rules.deriveOrderStatus({
    currentStatus: order.status,
    workOrders: order.workOrders,
    deadline: order.deadline
  });
  if (status === order.status) return order;

  return db.productionOrder.update({
    where: { id: orderId },
    data: { status, completedAt: status === 'COMPLETED' ? new Date() : null }
  });
}

/** Marks overdue, unfinished orders as DELAYED (called when orders / dashboard are read). */
async function refreshOverdueOrders(db = prisma) {
  await db.productionOrder.updateMany({
    where: { status: { in: ['PLANNED', 'IN_PROGRESS'] }, deadline: { lt: new Date() } },
    data: { status: 'DELAYED' }
  });
}

/** Keeps Machine.status (AVAILABLE / IN_USE) in step with the work running on it. */
async function syncMachineStatus(machineId, db = prisma) {
  if (!machineId) return;
  const machine = await db.machine.findUnique({ where: { id: machineId } });
  if (!machine || MACHINE_DOWN.includes(machine.status)) return; // breakdown/maintenance is set only by events
  const running = await db.workOrder.count({ where: { machineId, status: 'IN_PROGRESS', ...LIVE_ORDER } });
  const next = running > 0 ? 'IN_USE' : 'AVAILABLE';
  if (machine.status !== next) await db.machine.update({ where: { id: machineId }, data: { status: next } });
}

/**
 * Throws a descriptive HttpError if `workOrder` may not move to `targetStatus`.
 * `workOrder` must be loaded with: dependencies.dependsOnWorkOrder, dependents.workOrder,
 * machine, productionOrder.
 */
async function validateWorkOrderTransition(workOrder, targetStatus, user, db = prisma) {
  if (workOrder.productionOrder?.status === 'CANCELLED') {
    throw badRequest('This work order belongs to a cancelled production order and can no longer be changed.');
  }
  if (workOrder.status === targetStatus) return;

  if (!rules.canTransition(workOrder.status, targetStatus)) {
    throw badRequest(
      `Invalid move: ${workOrder.status} \u2192 ${targetStatus}. Work orders must follow the flow ` +
        `TO_DO \u2192 READY \u2192 IN_PROGRESS \u2192 COMPLETED (BLOCKED can be used from any open state).`
    );
  }

  // Reopening finished work is a managerial decision and must not break downstream stages.
  if (workOrder.status === 'COMPLETED') {
    if (!rules.isManagerRole(user.role)) {
      throw forbidden('Only a Production Manager or Admin can reopen a completed work order.');
    }
    const started = workOrder.dependents.filter((d) => ['IN_PROGRESS', 'COMPLETED'].includes(d.workOrder.status));
    if (started.length > 0) {
      throw conflict(
        `Cannot reopen: downstream work order(s) already started (${started.map((d) => `#${d.workOrder.id}`).join(', ')}).`
      );
    }
  }

  // Leaving BLOCKED: the cause must actually be cleared.
  if (workOrder.status === 'BLOCKED') {
    if (workOrder.blockType === 'MACHINE' && workOrder.machine && MACHINE_DOWN.includes(workOrder.machine.status)) {
      throw badRequest(
        `Still blocked: machine "${workOrder.machine.name}" is in ${workOrder.machine.status}. ` +
          `Log a REPAIR_COMPLETE event first, or reassign the work order to another machine.`
      );
    }
    if (workOrder.blockType === 'QA' && targetStatus !== 'IN_PROGRESS' && !rules.isManagerRole(user.role)) {
      throw forbidden('A QA-failed work order must go back to IN_PROGRESS for rework, or be released by a manager.');
    }
  }

  // Prerequisites must be complete before a task becomes READY / starts / finishes.
  if (['READY', 'IN_PROGRESS', 'COMPLETED'].includes(targetStatus)) {
    const incomplete = workOrder.dependencies.filter((d) => d.dependsOnWorkOrder.status !== 'COMPLETED');
    if (incomplete.length > 0) {
      throw badRequest(
        `Dependency Blocked: prerequisite task(s) must be COMPLETED first (${incomplete
          .map((d) => d.dependsOnWorkOrder.title)
          .join(', ')}).`
      );
    }
  }

  // Kanban WIP limits.
  if (targetStatus === 'READY' || targetStatus === 'IN_PROGRESS') {
    const count = await db.workOrder.count({ where: { status: targetStatus, ...LIVE_ORDER } });
    const limit = WIP_LIMITS[targetStatus];
    if (count >= limit) {
      throw badRequest(
        `Kanban WIP Limit Reached: column "${targetStatus}" already has ${count}/${limit} tasks. Finish existing work first.`
      );
    }
  }

  if (targetStatus === 'IN_PROGRESS') {
    if (!workOrder.assignedToId) {
      throw badRequest('Assign an operator before starting this work order.');
    }
    if (workOrder.machine) {
      if (MACHINE_DOWN.includes(workOrder.machine.status)) {
        throw badRequest(
          `Machine Unavailable: assigned machine "${workOrder.machine.name}" is currently in ${workOrder.machine.status}.`
        );
      }
      const clash = await db.workOrder.findFirst({
        where: { machineId: workOrder.machineId, status: 'IN_PROGRESS', id: { not: workOrder.id }, ...LIVE_ORDER }
      });
      if (clash) {
        throw conflict(
          `Machine Busy: "${workOrder.machine.name}" is already running work order #${clash.id}. ` +
            `A machine can only process one work order at a time.`
        );
      }
    }
  }

  // A failed inspection must be re-inspected (PASS) before the work can be completed.
  if (targetStatus === 'COMPLETED') {
    const latest = await db.qualityInspection.findFirst({
      where: { workOrderId: workOrder.id },
      orderBy: [{ inspectedAt: 'desc' }, { id: 'desc' }]
    });
    if (latest && latest.result === 'FAIL') {
      throw badRequest('Cannot complete: the latest QA inspection FAILED. Rework it and log a PASS inspection first.');
    }
  }
}

/**
 * Validates assigning `employeeId` to a work order: skill match and capacity.
 * Managers can bypass the soft checks with `override`, which is audit-logged by the caller.
 */
async function assertAssignable(workOrder, employeeId, { override = false } = {}, db = prisma) {
  const employee = await db.employee.findUnique({
    where: { id: employeeId },
    include: { skills: true, workOrders: { where: { ...OPEN_AND_LIVE, id: { not: workOrder.id } }, select: { estimatedMinutes: true } } }
  });
  if (!employee) throw badRequest('Selected operator does not exist.');

  const warnings = [];
  const needed = workOrder.stage?.requiredSkill;
  if (needed && !rules.hasSkill(employee, needed)) {
    warnings.push(`${employee.name} is not certified in "${needed}", which this stage requires.`);
  }
  const queued = employee.workOrders.reduce((s, w) => s + w.estimatedMinutes, 0) + workOrder.estimatedMinutes;
  const capacityMin = (employee.maxCapacity || 40) * 60;
  if (queued > capacityMin) {
    warnings.push(
      `${employee.name} would be over capacity (${(queued / 60).toFixed(1)}h queued vs ${employee.maxCapacity}h max).`
    );
  }

  if (warnings.length > 0 && !override) {
    throw badRequest(warnings.join(' '), { needsOverride: true });
  }
  return { employee, warnings };
}

async function assertMachineAssignable(workOrder, machineId, { override = false } = {}, db = prisma) {
  if (workOrder.status === 'IN_PROGRESS') {
    throw conflict('Cannot change the machine while the work order is IN_PROGRESS. Block or pause it first.');
  }
  const machine = await db.machine.findUnique({ where: { id: machineId } });
  if (!machine) throw badRequest('Selected machine does not exist.');

  const required = workOrder.stage?.machineType;
  if (required && machine.type !== required && !override) {
    throw badRequest(`This stage requires a "${required}" but ${machine.code} is a "${machine.type}".`, {
      needsOverride: true
    });
  }
  return machine;
}

module.exports = {
  WIP_LIMITS,
  LIVE_ORDER,
  OPEN_AND_LIVE,
  MACHINE_DOWN,
  generateWorkOrdersForOrder,
  recomputeOrderStatus,
  refreshOverdueOrders,
  syncMachineStatus,
  validateWorkOrderTransition,
  assertAssignable,
  assertMachineAssignable
};
