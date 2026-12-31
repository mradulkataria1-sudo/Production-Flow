const { prisma } = require('../utils/prisma');
const { WIP_LIMITS, LIVE_ORDER, OPEN_AND_LIVE, MACHINE_DOWN, refreshOverdueOrders } = require('../services/productionService');
const { isManagerRole } = require('../services/workOrderRules');
const { wrap } = require('../utils/errors');

exports.getDashboardAnalytics = wrap(async (req, res) => {
  await refreshOverdueOrders();

  const [productionOrders, workOrders, machines, machineEvents, employees, sprints, inspections, recentLogs] =
    await Promise.all([
      prisma.productionOrder.findMany({ where: { status: { not: 'CANCELLED' } }, include: { product: true } }),
      prisma.workOrder.findMany({ where: LIVE_ORDER, include: { stage: true, machine: true, assignedTo: true } }),
      prisma.machine.findMany(),
      prisma.machineEvent.findMany(),
      prisma.employee.findMany({ include: { workOrders: { where: OPEN_AND_LIVE } } }),
      prisma.sprint.findMany({ include: { items: { include: { backlogItem: true } } } }),
      prisma.qualityInspection.findMany(),
      // The activity feed is operational data for managers/admins; operators don't need it.
      isManagerRole(req.user.role)
        ? prisma.activityLog.findMany({
            include: { user: { select: { name: true, role: true } } },
            orderBy: { createdAt: 'desc' },
            take: 8
          })
        : Promise.resolve([])
    ]);

  // 1. Work order status distribution
  const statusCounts = { TO_DO: 0, READY: 0, IN_PROGRESS: 0, BLOCKED: 0, COMPLETED: 0 };
  workOrders.forEach((wo) => {
    if (statusCounts[wo.status] !== undefined) statusCounts[wo.status]++;
  });

  // 2. Output + delivery performance
  const totalUnitsOrdered = productionOrders.reduce((acc, o) => acc + o.quantity, 0);
  const completedOrders = productionOrders.filter((o) => o.status === 'COMPLETED');
  const completedUnits = completedOrders.reduce((acc, o) => acc + o.quantity, 0);
  const overdueOrders = productionOrders.filter((o) => o.status === 'DELAYED');
  const finishedWithDate = completedOrders.filter((o) => o.completedAt);
  const onTimeDeliveryPct = finishedWithDate.length
    ? Math.round((finishedWithDate.filter((o) => o.completedAt <= o.deadline).length / finishedWithDate.length) * 100)
    : null;

  // 3. Estimate accuracy (actual vs planned minutes on finished work)
  const measured = workOrders.filter((w) => w.status === 'COMPLETED' && w.actualMinutes);
  const estimateAccuracyPct = measured.length
    ? Math.round((measured.reduce((s, w) => s + w.actualMinutes, 0) / measured.reduce((s, w) => s + w.estimatedMinutes, 0)) * 100)
    : null; // 100% = on plan, >100% = running slower than planned

  // 4. Machine downtime
  const totalDowntimeMinutes = machineEvents.reduce((acc, ev) => acc + (ev.downtimeMin || 0), 0);
  const downtimeByMachine = machines.map((m) => {
    const mins = machineEvents.filter((e) => e.machineId === m.id).reduce((s, e) => s + (e.downtimeMin || 0), 0);
    return { name: m.name, code: m.code, status: m.status, downtimeMin: mins };
  });

  // 5. Employee workload (NOT capped at 100% any more: an overloaded operator must read as overloaded)
  const employeeWorkload = employees.map((emp) => {
    const activeMinutes = emp.workOrders.reduce((sum, wo) => sum + (wo.estimatedMinutes || 60), 0);
    const activeHours = +(activeMinutes / 60).toFixed(1);
    const utilizationPct = Math.round((activeHours / (emp.maxCapacity || 40)) * 100);
    return {
      id: emp.id,
      name: emp.name,
      position: emp.position,
      activeTasks: emp.workOrders.length,
      activeHours,
      maxCapacity: emp.maxCapacity,
      utilizationPct,
      overloaded: utilizationPct > 100
    };
  });

  // 6. Sprint progress
  const activeSprint = sprints.find((s) => s.status === 'ACTIVE') || null;
  let sprintMetrics = null;
  if (activeSprint) {
    const totalPoints = activeSprint.items.reduce((s, i) => s + i.backlogItem.storyPoints, 0);
    const completedPoints = activeSprint.items
      .filter((i) => i.sprintStatus === 'DONE')
      .reduce((s, i) => s + i.backlogItem.storyPoints, 0);
    sprintMetrics = {
      id: activeSprint.id,
      name: activeSprint.name,
      goal: activeSprint.goal,
      capacityPoints: activeSprint.capacityPoints,
      totalPoints,
      completedPoints,
      progressPct: totalPoints > 0 ? Math.round((completedPoints / totalPoints) * 100) : 0
    };
  }

  // 7. Quality (no inspections => "no data", not a flattering 100%)
  const passCount = inspections.filter((i) => i.result === 'PASS').length;
  const failCount = inspections.filter((i) => i.result === 'FAIL').length;
  const totalDefects = inspections.reduce((s, i) => s + (i.defectCount || 0), 0);

  // 8. Bottleneck detection
  const bottlenecks = [];

  if (statusCounts.IN_PROGRESS >= WIP_LIMITS.IN_PROGRESS) {
    bottlenecks.push({
      severity: 'CRITICAL',
      area: 'Kanban WIP Limit Saturated',
      description: `In-Progress column is at ${statusCounts.IN_PROGRESS}/${WIP_LIMITS.IN_PROGRESS} capacity, halting new task starts.`
    });
  }

  overdueOrders.forEach((o) => {
    bottlenecks.push({
      severity: 'CRITICAL',
      area: `Order Overdue: ${o.orderNumber}`,
      description: `${o.product?.name || 'Order'} missed its deadline (${o.deadline.toISOString().slice(0, 10)}) and is not complete.`
    });
  });

  if (statusCounts.BLOCKED > 0) {
    const blockedTitles = workOrders
      .filter((w) => w.status === 'BLOCKED')
      .map((w) => `${w.title} (${w.blockerReason || 'Unspecified blocker'})`);
    bottlenecks.push({
      severity: 'HIGH',
      area: `${statusCounts.BLOCKED} Blocked Work Order(s)`,
      description: blockedTitles.join(' | ')
    });
  }

  machines
    .filter((m) => MACHINE_DOWN.includes(m.status))
    .forEach((m) => {
      const affected = workOrders.filter((w) => w.machineId === m.id && w.status !== 'COMPLETED').length;
      bottlenecks.push({
        severity: 'CRITICAL',
        area: `Machine Down: ${m.name} (${m.code})`,
        description: `Currently in ${m.status}. Directly impacting ${affected} scheduled work order(s).`
      });
    });

  const unassigned = workOrders.filter((w) => w.status !== 'COMPLETED' && !w.assignedToId);
  if (unassigned.length > 0) {
    bottlenecks.push({
      severity: 'MEDIUM',
      area: `${unassigned.length} Work Order(s) Without an Operator`,
      description: `${unassigned.slice(0, 5).map((w) => `#${w.id}`).join(', ')}${unassigned.length > 5 ? '\u2026' : ''} cannot be started until assigned.`
    });
  }

  employeeWorkload
    .filter((e) => e.activeTasks >= 3 || e.utilizationPct > 85)
    .forEach((e) => {
      bottlenecks.push({
        severity: e.overloaded ? 'HIGH' : 'MEDIUM',
        area: `Operator ${e.overloaded ? 'Over Capacity' : 'High Workload'}: ${e.name}`,
        description: `${e.name} has ${e.activeTasks} open work orders (${e.activeHours} hrs queued vs ${e.maxCapacity} hrs capacity). Consider load balancing.`
      });
    });

  res.json({
    summary: {
      totalOrders: productionOrders.length,
      activeOrders: productionOrders.filter((o) => o.status !== 'COMPLETED').length,
      overdueOrders: overdueOrders.length,
      totalUnitsOrdered,
      completedUnits,
      totalWorkOrders: workOrders.length,
      completedWorkOrders: statusCounts.COMPLETED,
      blockedWorkOrders: statusCounts.BLOCKED,
      totalDowntimeMinutes,
      qualityPassRate: inspections.length > 0 ? Math.round((passCount / inspections.length) * 100) : null,
      onTimeDeliveryPct,
      estimateAccuracyPct
    },
    statusCounts,
    downtimeByMachine,
    employeeWorkload,
    sprintMetrics,
    qualitySummary: { passCount, failCount, totalDefects },
    bottlenecks,
    recentLogs
  });
});
