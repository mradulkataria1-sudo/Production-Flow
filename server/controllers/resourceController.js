const { prisma, logActivity } = require('../utils/prisma');
const { OPEN_AND_LIVE, LIVE_ORDER, MACHINE_DOWN, recomputeOrderStatus, syncMachineStatus } = require('../services/productionService');
const rules = require('../services/workOrderRules');
const { MACHINE_EVENT_TYPES } = require('../utils/constants');
const {
  wrap,
  badRequest,
  forbidden,
  conflict,
  notFound,
  requireString,
  optionalString,
  requireInt,
  requireEnum,
  requireEmail
} = require('../utils/errors');

const PROFICIENCIES = ['Beginner', 'Intermediate', 'Expert'];

// ------------------------------------------------------------------ employees & teams
exports.getEmployees = wrap(async (req, res) => {
  const employees = await prisma.employee.findMany({
    include: { team: true, skills: true, workOrders: { where: OPEN_AND_LIVE } },
    orderBy: { name: 'asc' }
  });
  const teams = await prisma.team.findMany({ include: { _count: { select: { employees: true } } } });
  res.json({ employees, teams });
});

exports.createEmployee = wrap(async (req, res) => {
  const name = requireString(req.body.name, 'Name', { max: 120 });
  const email = requireEmail(req.body.email);
  const position = requireString(req.body.position, 'Position', { max: 120 });
  const maxCapacity = requireInt(req.body.maxCapacity ?? 40, 'Max capacity (hours)', { min: 1, max: 168 });
  const skills = Array.isArray(req.body.skills) ? req.body.skills : [];

  const employee = await prisma.employee.create({
    data: {
      name,
      email,
      position,
      teamId: req.body.teamId ? Number(req.body.teamId) : null,
      maxCapacity,
      skills: {
        create: skills
          .filter((s) => s && typeof s.skillName === 'string' && s.skillName.trim())
          .map((s) => ({
            skillName: s.skillName.trim(),
            proficiency: PROFICIENCIES.includes(s.proficiency) ? s.proficiency : 'Intermediate'
          }))
      }
    },
    include: { team: true, skills: true }
  });
  await logActivity(req.user.id, 'CREATE_EMPLOYEE', 'Employee', `Added employee ${name}`);
  res.status(201).json(employee);
});

exports.createTeam = wrap(async (req, res) => {
  const name = requireString(req.body.name, 'Team name', { max: 100 });
  const team = await prisma.team.create({
    data: {
      name,
      description: optionalString(req.body.description, 'Description'),
      shift: optionalString(req.body.shift, 'Shift', { max: 100 }) || undefined
    }
  });
  await logActivity(req.user.id, 'CREATE_TEAM', 'Team', `Created team ${name}`);
  res.status(201).json(team);
});

exports.addEmployeeSkill = wrap(async (req, res) => {
  const employeeId = Number(req.params.id);
  const skillName = requireString(req.body.skillName, 'Skill name', { max: 100 });
  const proficiency = requireEnum(req.body.proficiency || 'Intermediate', PROFICIENCIES, 'Proficiency');

  const employee = await prisma.employee.findUnique({ where: { id: employeeId }, include: { skills: true } });
  if (!employee) throw notFound('Employee not found.');
  if (rules.hasSkill(employee, skillName)) throw conflict(`${employee.name} already has the skill "${skillName}".`);

  const skill = await prisma.employeeSkill.create({ data: { employeeId, skillName, proficiency } });
  await logActivity(req.user.id, 'ADD_SKILL', 'Employee', `${employee.name}: +${skillName} (${proficiency})`);
  res.status(201).json(skill);
});

exports.removeEmployeeSkill = wrap(async (req, res) => {
  const employeeId = Number(req.params.id);
  const skill = await prisma.employeeSkill.findUnique({ where: { id: Number(req.params.skillId) } });
  if (!skill || skill.employeeId !== employeeId) throw notFound('Skill not found.');
  await prisma.employeeSkill.delete({ where: { id: skill.id } });
  await logActivity(req.user.id, 'REMOVE_SKILL', 'Employee', `Removed skill ${skill.skillName} from employee #${employeeId}`);
  res.json({ message: 'Skill removed.' });
});

// ------------------------------------------------------------------ machines & events
exports.getMachines = wrap(async (req, res) => {
  const machines = await prisma.machine.findMany({
    include: {
      events: { orderBy: { startTime: 'desc' }, take: 5 },
      workOrders: { where: OPEN_AND_LIVE, include: { productionOrder: true, assignedTo: true } }
    },
    orderBy: { code: 'asc' }
  });
  res.json(machines);
});

exports.createMachine = wrap(async (req, res) => {
  const machine = await prisma.machine.create({
    data: {
      name: requireString(req.body.name, 'Machine name', { max: 120 }),
      code: requireString(req.body.code, 'Machine code', { max: 40 }).toUpperCase(),
      type: requireString(req.body.type, 'Machine type', { max: 80 }),
      location: optionalString(req.body.location, 'Location', { max: 80 }) || 'Bay A',
      status: 'AVAILABLE'
    }
  });
  await logActivity(req.user.id, 'CREATE_MACHINE', 'Machine', `Registered machine ${machine.code}`);
  res.status(201).json(machine);
});

// ADMIN only (route-level).
exports.deleteMachine = wrap(async (req, res) => {
  const id = Number(req.params.id);
  const machine = await prisma.machine.findUnique({ where: { id } });
  if (!machine) throw notFound('Machine not found.');
  const open = await prisma.workOrder.count({ where: { machineId: id, ...OPEN_AND_LIVE } });
  if (open > 0) throw conflict(`Cannot decommission ${machine.code}: ${open} open work order(s) are assigned to it.`);
  await prisma.machine.delete({ where: { id } });
  await logActivity(req.user.id, 'DELETE_MACHINE', 'Machine', `Decommissioned machine ${machine.code}`);
  res.json({ message: 'Machine removed.' });
});

exports.recordMachineEvent = wrap(async (req, res) => {
  const id = Number(req.params.id);
  const eventType = requireEnum(req.body.eventType, MACHINE_EVENT_TYPES, 'Event type');
  const description = requireString(req.body.description, 'Description', { max: 300 });
  const plannedDowntime = requireInt(req.body.downtimeMin ?? 0, 'Downtime minutes', { min: 0, max: 1_000_000 });

  // Operators can *report* a breakdown; planning maintenance and signing off repairs is a manager decision.
  if (eventType !== 'BREAKDOWN' && !rules.isManagerRole(req.user.role)) {
    throw forbidden('Only a Production Manager or Admin can log maintenance or confirm repairs.');
  }

  const machine = await prisma.machine.findUnique({ where: { id } });
  if (!machine) throw notFound('Machine not found.');

  const isDown = MACHINE_DOWN.includes(machine.status);
  if (eventType === 'REPAIR_COMPLETE' && !isDown) throw conflict(`${machine.code} is not down, so there is nothing to repair.`);
  if (eventType !== 'REPAIR_COMPLETE' && isDown) {
    throw conflict(`${machine.code} is already in ${machine.status}. Log REPAIR_COMPLETE before a new event.`);
  }

  const affectedOrders = new Set();
  const now = new Date();

  const event = await prisma.$transaction(async (tx) => {
    if (eventType === 'BREAKDOWN' || eventType === 'MAINTENANCE') {
      await tx.machine.update({ where: { id }, data: { status: eventType } });
      const created = await tx.machineEvent.create({
        data: { machineId: id, eventType, description, downtimeMin: plannedDowntime, resolved: false }
      });

      const toBlock = await tx.workOrder.findMany({
        where: { machineId: id, status: { in: ['READY', 'IN_PROGRESS'] }, ...LIVE_ORDER }
      });
      for (const wo of toBlock) {
        affectedOrders.add(wo.productionOrderId);
        await tx.workOrder.update({
          where: { id: wo.id },
          data: {
            status: 'BLOCKED',
            isBlocked: true,
            blockType: 'MACHINE',
            blockerReason: `Machine ${eventType}: ${machine.name} (${description})`
          }
        });
      }
      return created;
    }

    // REPAIR_COMPLETE: close the open outage(s) and compute real downtime from timestamps.
    const open = await tx.machineEvent.findMany({
      where: { machineId: id, resolved: false, eventType: { in: ['BREAKDOWN', 'MAINTENANCE'] } }
    });
    for (const ev of open) {
      const elapsed = Math.max(0, Math.round((now - ev.startTime) / 60000));
      await tx.machineEvent.update({
        where: { id: ev.id },
        data: { resolved: true, endTime: now, downtimeMin: Math.max(ev.downtimeMin, elapsed) }
      });
    }
    await tx.machine.update({ where: { id }, data: { status: 'AVAILABLE' } });
    const created = await tx.machineEvent.create({
      data: { machineId: id, eventType, description, startTime: now, endTime: now, resolved: true, downtimeMin: 0 }
    });

    // Release ONLY work orders blocked by this machine. Previously every BLOCKED order on the machine
    // (including QA failures and manual blockers) was force-set to READY.
    const toRelease = await tx.workOrder.findMany({
      where: { machineId: id, status: 'BLOCKED', blockType: 'MACHINE', ...LIVE_ORDER }
    });
    for (const wo of toRelease) {
      affectedOrders.add(wo.productionOrderId);
      await tx.workOrder.update({
        where: { id: wo.id },
        data: { status: 'READY', isBlocked: false, blockType: null, blockerReason: null }
      });
    }
    return created;
  });

  for (const orderId of affectedOrders) await recomputeOrderStatus(orderId);
  await syncMachineStatus(id);

  await logActivity(req.user.id, 'MACHINE_EVENT', 'Machine', `${machine.code}: ${eventType} - ${description}`);
  res.status(201).json(event);
});

// ------------------------------------------------------------------ quality inspections
exports.getInspections = wrap(async (req, res) => {
  const limit = Math.min(Math.max(Number(req.query.limit) || 200, 1), 1000);
  const inspections = await prisma.qualityInspection.findMany({
    include: {
      workOrder: { include: { productionOrder: { include: { product: true } } } },
      inspector: true
    },
    orderBy: { inspectedAt: 'desc' },
    take: limit
  });
  res.json(inspections);
});

exports.createInspection = wrap(async (req, res) => {
  const workOrderId = requireInt(req.body.workOrderId, 'Work order');
  const result = requireEnum(req.body.result, ['PASS', 'FAIL'], 'Result');
  const notes = optionalString(req.body.notes, 'Notes', { max: 1000 });

  // The inspector is the logged-in person. Only managers/admins may record on someone else's behalf.
  let inspectorId = req.user.employeeId;
  if (req.body.inspectorId && rules.isManagerRole(req.user.role)) {
    inspectorId = requireInt(req.body.inspectorId, 'Inspector');
  } else if (req.body.inspectorId && Number(req.body.inspectorId) !== req.user.employeeId) {
    throw forbidden('You can only record inspections under your own name.');
  }
  if (!inspectorId) throw badRequest('Your account has no employee profile, so it cannot sign off inspections.');
  if (!(await prisma.employee.findUnique({ where: { id: inspectorId } }))) throw badRequest('Inspector does not exist.');

  let defectType = null;
  let defectCount = 0;
  if (result === 'FAIL') {
    defectType = requireString(req.body.defectType, 'Defect type', { max: 120 });
    defectCount = requireInt(req.body.defectCount ?? 1, 'Defect count', { min: 1, max: 1_000_000 });
  }

  const wo = await prisma.workOrder.findUnique({
    where: { id: workOrderId },
    include: { productionOrder: true, dependents: { include: { workOrder: true } } }
  });
  if (!wo) throw notFound('Work order not found.');
  if (wo.productionOrder.status === 'CANCELLED') throw badRequest('Cannot inspect work on a cancelled order.');
  if (!['IN_PROGRESS', 'COMPLETED'].includes(wo.status)) {
    throw badRequest(`Only work that has been performed can be inspected (this one is ${wo.status}).`);
  }

  const inspection = await prisma.$transaction(async (tx) => {
    const created = await tx.qualityInspection.create({
      data: { workOrderId, inspectorId, result, defectType, defectCount, notes },
      include: { workOrder: true, inspector: true }
    });

    if (result === 'FAIL') {
      await tx.workOrder.update({
        where: { id: workOrderId },
        data: {
          status: 'BLOCKED',
          isBlocked: true,
          blockType: 'QA',
          completedAt: null,
          blockerReason: `QA Failed (${defectType}): ${notes || 'Rework required'}`
        }
      });
      // Anything waiting downstream must wait for the rework as well.
      for (const d of wo.dependents) {
        if (d.workOrder.status === 'READY') {
          await tx.workOrder.update({ where: { id: d.workOrder.id }, data: { status: 'TO_DO' } });
        }
      }
      await recomputeOrderStatus(wo.productionOrderId, tx); // a "COMPLETED" order reverts when a stage fails QA
    }
    return created;
  });

  if (result === 'FAIL') await syncMachineStatus(wo.machineId);
  await logActivity(req.user.id, 'QUALITY_INSPECTION', 'QualityInspection', `WO #${workOrderId} rated ${result}`);
  res.status(201).json(inspection);
});
