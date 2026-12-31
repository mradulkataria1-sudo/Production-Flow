const { prisma, logActivity } = require('../utils/prisma');
const {
  WIP_LIMITS,
  LIVE_ORDER,
  generateWorkOrdersForOrder,
  recomputeOrderStatus,
  refreshOverdueOrders,
  syncMachineStatus,
  validateWorkOrderTransition,
  assertAssignable,
  assertMachineAssignable
} = require('../services/productionService');
const rules = require('../services/workOrderRules');
const { PRIORITIES, WORK_ORDER_STATUSES } = require('../utils/constants');
const {
  wrap,
  badRequest,
  forbidden,
  conflict,
  notFound,
  requireInt,
  requireEnum,
  requireDate,
  requireString
} = require('../utils/errors');

// ---------------------------------------------------------------- production orders
exports.getProductionOrders = wrap(async (req, res) => {
  await refreshOverdueOrders();
  const orders = await prisma.productionOrder.findMany({
    include: {
      product: true,
      workOrders: { include: { assignedTo: true, machine: true, stage: true }, orderBy: { id: 'asc' } }
    },
    orderBy: { createdAt: 'desc' }
  });
  res.json(orders);
});

exports.createProductionOrder = wrap(async (req, res) => {
  const productId = requireInt(req.body.productId, 'Product');
  const quantity = requireInt(req.body.quantity, 'Quantity', { min: 1, max: 1_000_000 });
  const priority = requireEnum(req.body.priority || 'MEDIUM', PRIORITIES, 'Priority');
  const deadline = requireDate(req.body.deadline, 'Deadline');
  const orderNumber =
    typeof req.body.orderNumber === 'string' && req.body.orderNumber.trim()
      ? req.body.orderNumber.trim().slice(0, 40)
      : `PO-${Date.now().toString().slice(-6)}`;

  const endOfToday = new Date();
  endOfToday.setHours(23, 59, 59, 999);
  if (deadline < new Date(endOfToday.getTime() - 86400000)) {
    throw badRequest('Deadline cannot be in the past.');
  }
  if (!(await prisma.product.findUnique({ where: { id: productId } }))) throw badRequest('Product does not exist.');

  // Order + all generated work orders succeed or fail together.
  const fullOrder = await prisma.$transaction(
    async (tx) => {
      const order = await tx.productionOrder.create({
        data: { orderNumber, productId, quantity, priority, status: 'PLANNED', deadline }
      });
      await generateWorkOrdersForOrder(order, tx);
      return tx.productionOrder.findUnique({
        where: { id: order.id },
        include: { product: true, workOrders: { include: { assignedTo: true, machine: true } } }
      });
    },
    { timeout: 20000 }
  );

  const unassigned = fullOrder.workOrders.filter((w) => !w.assignedToId).length;
  await logActivity(
    req.user.id,
    'CREATE_PRODUCTION_ORDER',
    'ProductionOrder',
    `Created order ${fullOrder.orderNumber} with ${fullOrder.workOrders.length} work orders (${unassigned} need an operator)`
  );
  res.status(201).json(fullOrder);
});

// Managers/admins: adjust priority or deadline, or cancel. (Cancelling replaces deleting for managers.)
exports.updateProductionOrder = wrap(async (req, res) => {
  const id = Number(req.params.id);
  const order = await prisma.productionOrder.findUnique({ where: { id }, include: { workOrders: true } });
  if (!order) throw notFound('Production order not found.');
  if (order.status === 'COMPLETED' || order.status === 'CANCELLED') {
    throw conflict(`A ${order.status} order can no longer be changed.`);
  }

  const data = {};
  if (req.body.priority !== undefined) data.priority = requireEnum(req.body.priority, PRIORITIES, 'Priority');
  if (req.body.deadline !== undefined) data.deadline = requireDate(req.body.deadline, 'Deadline');

  await prisma.$transaction(async (tx) => {
    if (req.body.status === 'CANCELLED') {
      await tx.productionOrder.update({ where: { id }, data: { ...data, status: 'CANCELLED' } });
    } else if (req.body.status !== undefined) {
      throw badRequest('Order status is derived automatically; the only manual change allowed is CANCELLED.');
    } else {
      await tx.productionOrder.update({ where: { id }, data });
      if (data.priority) {
        await tx.workOrder.updateMany({ where: { productionOrderId: id, status: { not: 'COMPLETED' } }, data: { priority: data.priority } });
      }
      // A new deadline may bring a DELAYED order back on track.
      if (data.deadline) await tx.productionOrder.update({ where: { id }, data: { status: 'PLANNED' } });
      await recomputeOrderStatus(id, tx);
    }
  });

  if (req.body.status === 'CANCELLED') {
    const machineIds = [...new Set(order.workOrders.map((w) => w.machineId).filter(Boolean))];
    for (const mid of machineIds) await syncMachineStatus(mid);
  }

  await logActivity(
    req.user.id,
    req.body.status === 'CANCELLED' ? 'CANCEL_PRODUCTION_ORDER' : 'UPDATE_PRODUCTION_ORDER',
    'ProductionOrder',
    `${req.body.status === 'CANCELLED' ? 'Cancelled' : 'Updated'} order ${order.orderNumber}`
  );
  res.json(await prisma.productionOrder.findUnique({ where: { id }, include: { product: true, workOrders: true } }));
});

// ADMIN only (route-level). Only orders that never produced anything (PLANNED) or that were cancelled.
exports.deleteProductionOrder = wrap(async (req, res) => {
  const id = Number(req.params.id);
  const order = await prisma.productionOrder.findUnique({ where: { id } });
  if (!order) throw notFound('Production order not found.');
  if (!['PLANNED', 'CANCELLED'].includes(order.status)) {
    throw conflict('Only PLANNED or CANCELLED orders can be deleted. Cancel the order first to preserve its history.');
  }
  await prisma.productionOrder.delete({ where: { id } });
  await logActivity(req.user.id, 'DELETE_PRODUCTION_ORDER', 'ProductionOrder', `Deleted order ${order.orderNumber}`);
  res.json({ message: 'Production order deleted.' });
});

// ---------------------------------------------------------------- work orders
exports.getWorkOrders = wrap(async (req, res) => {
  const workOrders = await prisma.workOrder.findMany({
    where: LIVE_ORDER,
    include: {
      productionOrder: { include: { product: true } },
      stage: true,
      assignedTo: true,
      machine: true,
      dependencies: { include: { dependsOnWorkOrder: { select: { id: true, title: true, status: true } } } }
    },
    orderBy: { id: 'asc' }
  });
  res.json({ workOrders, wipLimits: WIP_LIMITS });
});

exports.updateWorkOrder = wrap(async (req, res) => {
  const id = Number(req.params.id);
  const user = req.user;
  const isManager = rules.isManagerRole(user.role);
  const { status, assignedToId, machineId, priority, blockerReason, actualMinutes, override } = req.body;

  const wo = await prisma.workOrder.findUnique({
    where: { id },
    include: {
      productionOrder: true,
      stage: true,
      machine: true,
      dependencies: { include: { dependsOnWorkOrder: true } },
      dependents: { include: { workOrder: true } }
    }
  });
  if (!wo) throw notFound('Work order not found.');

  // ---- permissions: operators execute their own work; managers plan and assign
  const planningChange = assignedToId !== undefined || machineId !== undefined || priority !== undefined;
  if (planningChange && !isManager) {
    throw forbidden('Only a Production Manager or Admin can change assignment, machine or priority.');
  }
  if (status !== undefined && !rules.canActOnWorkOrder(user, wo)) {
    throw forbidden('You can only update work orders that are assigned to you.');
  }
  if (override && !isManager) throw forbidden('Only managers can override skill / capacity / machine-type checks.');

  const data = {};
  const sideEffects = { machinesToSync: new Set() };
  if (wo.machineId) sideEffects.machinesToSync.add(wo.machineId);

  // ---- assignment / machine / priority (manager+)
  if (assignedToId !== undefined) {
    if (assignedToId === null || assignedToId === '') {
      if (wo.status === 'IN_PROGRESS') throw conflict('Cannot unassign an IN_PROGRESS work order.');
      data.assignedToId = null;
    } else {
      const empId = requireInt(assignedToId, 'Operator');
      await assertAssignable(wo, empId, { override: Boolean(override) });
      data.assignedToId = empId;
    }
  }
  if (machineId !== undefined) {
    if (machineId === null || machineId === '') {
      if (wo.status === 'IN_PROGRESS') throw conflict('Cannot remove the machine while IN_PROGRESS.');
      data.machineId = null;
    } else {
      const mId = requireInt(machineId, 'Machine');
      await assertMachineAssignable(wo, mId, { override: Boolean(override) });
      data.machineId = mId;
      sideEffects.machinesToSync.add(mId);
    }
  }
  if (priority !== undefined) data.priority = requireEnum(priority, PRIORITIES, 'Priority');

  // ---- status change
  let newStatus = null;
  if (status !== undefined && status !== wo.status) {
    requireEnum(status, WORK_ORDER_STATUSES, 'Status');

    // Validate against the *updated* view of the work order (e.g. operator assigned in the same request).
    const projected = { ...wo, ...data, assignedToId: data.assignedToId !== undefined ? data.assignedToId : wo.assignedToId };
    if (data.machineId !== undefined) {
      projected.machine = data.machineId ? await prisma.machine.findUnique({ where: { id: data.machineId } }) : null;
    }
    await validateWorkOrderTransition(projected, status, user);
    newStatus = status;

    const now = new Date();
    data.status = status;
    if (wo.status === 'BLOCKED') {
      data.isBlocked = false;
      data.blockerReason = null;
      data.blockType = null;
    }
    if (status === 'BLOCKED') {
      data.isBlocked = true;
      data.blockType = 'MANUAL';
      data.blockerReason = requireString(blockerReason || 'Unspecified blocker', 'Blocker reason', { max: 300 });
    }
    if (status === 'IN_PROGRESS') {
      data.startedAt = wo.startedAt || now;
      data.completedAt = null;
    }
    if (status === 'COMPLETED') {
      data.completedAt = now;
      if (actualMinutes !== undefined && actualMinutes !== null && actualMinutes !== '') {
        data.actualMinutes = requireInt(actualMinutes, 'Actual minutes', { min: 1, max: 100000 });
      }
    }
    if (wo.status === 'COMPLETED') data.completedAt = null; // reopened
  } else if (status === undefined && actualMinutes !== undefined && wo.status === 'COMPLETED' && isManager) {
    data.actualMinutes = requireInt(actualMinutes, 'Actual minutes', { min: 1, max: 100000 });
  }

  if (Object.keys(data).length === 0) {
    return res.json(wo); // nothing to change (e.g. dropped on the same Kanban column)
  }

  const updated = await prisma.$transaction(async (tx) => {
    const result = await tx.workOrder.update({
      where: { id },
      data,
      include: {
        productionOrder: true,
        assignedTo: true,
        machine: true,
        dependencies: { include: { dependsOnWorkOrder: true } }
      }
    });

    if (newStatus === 'COMPLETED') {
      // Promote dependents whose prerequisites are now all done.
      const dependents = await tx.workOrderDependency.findMany({
        where: { dependsOnWorkOrderId: id },
        include: { workOrder: { include: { dependencies: { include: { dependsOnWorkOrder: true } } } } }
      });
      for (const dep of dependents) {
        const ready = dep.workOrder.dependencies.every((d) => d.dependsOnWorkOrder.status === 'COMPLETED');
        if (ready && dep.workOrder.status === 'TO_DO') {
          await tx.workOrder.update({ where: { id: dep.workOrder.id }, data: { status: 'READY' } });
        }
      }
    }
    if (wo.status === 'COMPLETED' && newStatus) {
      // Reopened: downstream tasks that were READY must wait again.
      for (const d of wo.dependents) {
        if (d.workOrder.status === 'READY') {
          await tx.workOrder.update({ where: { id: d.workOrder.id }, data: { status: 'TO_DO' } });
        }
      }
    }

    await recomputeOrderStatus(wo.productionOrderId, tx);
    return result;
  });

  for (const mid of sideEffects.machinesToSync) await syncMachineStatus(mid);

  const parts = [];
  if (newStatus) parts.push(`${wo.status} \u2192 ${newStatus}`);
  if (data.assignedToId !== undefined) parts.push(`operator=${data.assignedToId ?? 'none'}`);
  if (data.machineId !== undefined) parts.push(`machine=${data.machineId ?? 'none'}`);
  if (data.priority) parts.push(`priority=${data.priority}`);
  if (override) parts.push('MANAGER OVERRIDE');
  await logActivity(user.id, 'UPDATE_WORK_ORDER', 'WorkOrder', `"${wo.title}": ${parts.join(', ')}`);
  res.json(updated);
});

exports.addWorkOrderDependency = wrap(async (req, res) => {
  const id = Number(req.params.id);
  const prereqId = requireInt(req.body.dependsOnWorkOrderId, 'Prerequisite work order');
  if (id === prereqId) throw badRequest('A work order cannot depend on itself.');

  const [wo, prereq] = await Promise.all([
    prisma.workOrder.findUnique({ where: { id } }),
    prisma.workOrder.findUnique({ where: { id: prereqId } })
  ]);
  if (!wo || !prereq) throw notFound('Work order not found.');
  if (wo.productionOrderId !== prereq.productionOrderId) {
    throw badRequest('Dependencies can only link work orders of the same production order.');
  }
  if (['IN_PROGRESS', 'COMPLETED'].includes(wo.status)) {
    throw conflict(`Cannot add a prerequisite to a work order that is already ${wo.status}.`);
  }

  const edges = await prisma.workOrderDependency.findMany({
    where: { workOrder: { productionOrderId: wo.productionOrderId } }
  });
  if (rules.wouldCreateCycle(edges, id, prereqId)) {
    throw badRequest('That dependency would create a circular chain (A waits for B waits for A).');
  }

  const dep = await prisma.$transaction(async (tx) => {
    const created = await tx.workOrderDependency.create({ data: { workOrderId: id, dependsOnWorkOrderId: prereqId } });
    // A READY task whose new prerequisite is unfinished must go back to waiting.
    if (wo.status === 'READY' && prereq.status !== 'COMPLETED') {
      await tx.workOrder.update({ where: { id }, data: { status: 'TO_DO' } });
    }
    return created;
  });

  await logActivity(req.user.id, 'ADD_DEPENDENCY', 'WorkOrder', `WO #${id} now depends on WO #${prereqId}`);
  res.status(201).json(dep);
});

exports.removeWorkOrderDependency = wrap(async (req, res) => {
  const id = Number(req.params.id);
  const depId = Number(req.params.depId);
  const dep = await prisma.workOrderDependency.findUnique({ where: { id: depId } });
  if (!dep || dep.workOrderId !== id) throw notFound('Dependency not found.');
  await prisma.workOrderDependency.delete({ where: { id: depId } });
  await logActivity(req.user.id, 'REMOVE_DEPENDENCY', 'WorkOrder', `Removed dependency WO #${id} \u2192 WO #${dep.dependsOnWorkOrderId}`);
  res.json({ message: 'Dependency removed.' });
});
