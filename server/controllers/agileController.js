const { prisma, logActivity } = require('../utils/prisma');
const rules = require('../services/workOrderRules');
const {
  PRIORITIES,
  PRIORITY_RANK,
  SPRINT_STATUSES,
  SPRINT_ITEM_STATUSES,
  BACKLOG_CATEGORIES,
  STORY_POINT_VALUES
} = require('../utils/constants');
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
  requireDate
} = require('../utils/errors');

// ------------------------------------------------------------------ backlog
exports.getBacklog = wrap(async (req, res) => {
  const items = await prisma.backlogItem.findMany({
    include: { sprintItems: { include: { sprint: true } } },
    orderBy: { createdAt: 'asc' }
  });
  // A "prioritised" backlog must actually be ordered by priority (it used to be newest-first).
  items.sort((a, b) => PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] || a.createdAt - b.createdAt);
  res.json(items);
});

function parseBacklogFields(body, { partial = false } = {}) {
  const data = {};
  const has = (k) => body[k] !== undefined;
  if (!partial || has('title')) data.title = requireString(body.title, 'Title', { max: 150 });
  if (!partial || has('description')) data.description = requireString(body.description, 'Description', { max: 2000 });
  if (!partial || has('acceptanceCriteria')) {
    data.acceptanceCriteria = requireString(body.acceptanceCriteria || 'Verified on shop floor', 'Acceptance criteria', { max: 1000 });
  }
  if (!partial || has('category')) data.category = requireEnum(body.category || 'Process Improvement', BACKLOG_CATEGORIES, 'Category');
  if (!partial || has('priority')) data.priority = requireEnum(body.priority || 'MEDIUM', PRIORITIES, 'Priority');
  if (!partial || has('storyPoints')) {
    const sp = requireInt(body.storyPoints ?? 3, 'Story points', { min: 1, max: 13 });
    if (!STORY_POINT_VALUES.includes(sp)) throw badRequest(`Story points must be one of ${STORY_POINT_VALUES.join(', ')}.`);
    data.storyPoints = sp;
  }
  return data;
}

exports.createBacklogItem = wrap(async (req, res) => {
  const item = await prisma.backlogItem.create({ data: parseBacklogFields(req.body) });
  await logActivity(req.user.id, 'CREATE_BACKLOG', 'BacklogItem', `Added backlog item "${item.title}"`);
  res.status(201).json(item);
});

exports.updateBacklogItem = wrap(async (req, res) => {
  const id = Number(req.params.id);
  const existing = await prisma.backlogItem.findUnique({ where: { id } });
  if (!existing) throw notFound('Backlog item not found.');
  if (existing.status === 'DONE') throw conflict('Completed backlog items can no longer be edited.');
  const item = await prisma.backlogItem.update({ where: { id }, data: parseBacklogFields(req.body, { partial: true }) });
  await logActivity(req.user.id, 'UPDATE_BACKLOG', 'BacklogItem', `Updated backlog item "${item.title}"`);
  res.json(item);
});

// ADMIN only (route-level). Items that are planned into / finished in a sprint are history and stay.
exports.deleteBacklogItem = wrap(async (req, res) => {
  const id = Number(req.params.id);
  const item = await prisma.backlogItem.findUnique({ where: { id } });
  if (!item) throw notFound('Backlog item not found.');
  if (item.status !== 'BACKLOG') {
    throw conflict(`Cannot delete an item that is ${item.status}. Remove it from its sprint first (completed items are kept as history).`);
  }
  await prisma.backlogItem.delete({ where: { id } });
  await logActivity(req.user.id, 'DELETE_BACKLOG', 'BacklogItem', `Deleted backlog item "${item.title}"`);
  res.json({ message: 'Backlog item deleted.' });
});

// ------------------------------------------------------------------ sprints
exports.getSprints = wrap(async (req, res) => {
  const sprints = await prisma.sprint.findMany({
    include: { items: { include: { backlogItem: true } }, retrospective: { include: { actions: true } } },
    orderBy: { startDate: 'desc' }
  });
  res.json(sprints);
});

async function assertNoOtherActiveSprint(exceptId) {
  const active = await prisma.sprint.findFirst({
    where: { status: 'ACTIVE', ...(exceptId ? { id: { not: exceptId } } : {}) }
  });
  if (active) throw conflict(`"${active.name}" is already ACTIVE. Complete it before starting another sprint.`);
}

exports.createSprint = wrap(async (req, res) => {
  const name = requireString(req.body.name, 'Sprint name', { max: 150 });
  const goal = requireString(req.body.goal, 'Sprint goal', { max: 500 });
  const startDate = requireDate(req.body.startDate, 'Start date');
  const endDate = requireDate(req.body.endDate, 'End date');
  if (endDate <= startDate) throw badRequest('End date must be after the start date.');
  const capacityPoints = requireInt(req.body.capacityPoints ?? 30, 'Capacity', { min: 1, max: 1000 });
  const status = requireEnum(req.body.status || 'PLANNED', ['PLANNED', 'ACTIVE'], 'Status');
  if (status === 'ACTIVE') await assertNoOtherActiveSprint();

  const sprint = await prisma.sprint.create({ data: { name, goal, startDate, endDate, capacityPoints, status } });
  await logActivity(req.user.id, 'CREATE_SPRINT', 'Sprint', `Created sprint "${name}" (${status})`);
  res.status(201).json(sprint);
});

const SPRINT_FLOW = { PLANNED: ['ACTIVE'], ACTIVE: ['COMPLETED'], COMPLETED: [] };

exports.updateSprintStatus = wrap(async (req, res) => {
  const id = Number(req.params.id);
  const status = requireEnum(req.body.status, SPRINT_STATUSES, 'Status');
  const sprint = await prisma.sprint.findUnique({ where: { id }, include: { items: true } });
  if (!sprint) throw notFound('Sprint not found.');
  if (!SPRINT_FLOW[sprint.status].includes(status)) {
    throw badRequest(`A ${sprint.status} sprint cannot move to ${status}. Flow: PLANNED \u2192 ACTIVE \u2192 COMPLETED.`);
  }
  if (status === 'ACTIVE') await assertNoOtherActiveSprint(id);

  const updated = await prisma.$transaction(async (tx) => {
    if (status === 'COMPLETED') {
      // Unfinished work is not lost: it returns to the backlog so it can be planned into the next sprint.
      const unfinished = sprint.items.filter((i) => i.sprintStatus !== 'DONE').map((i) => i.backlogItemId);
      if (unfinished.length) {
        await tx.backlogItem.updateMany({ where: { id: { in: unfinished } }, data: { status: 'BACKLOG' } });
      }
    }
    return tx.sprint.update({ where: { id }, data: { status } });
  });

  await logActivity(req.user.id, 'UPDATE_SPRINT', 'Sprint', `Sprint "${sprint.name}": ${sprint.status} \u2192 ${status}`);
  res.json(updated);
});

exports.addSprintItem = wrap(async (req, res) => {
  const sprintId = Number(req.params.id);
  const backlogItemId = requireInt(req.body.backlogItemId, 'Backlog item');

  const [sprint, backlogItem] = await Promise.all([
    prisma.sprint.findUnique({ where: { id: sprintId }, include: { items: { include: { backlogItem: true } } } }),
    prisma.backlogItem.findUnique({ where: { id: backlogItemId } })
  ]);
  if (!sprint) throw notFound('Sprint not found.');
  if (!backlogItem) throw notFound('Backlog item not found.');
  if (sprint.status === 'COMPLETED') throw conflict('Cannot add items to a completed sprint.');
  if (backlogItem.status !== 'BACKLOG') throw conflict(`This item is already ${backlogItem.status} and cannot be pulled into a sprint.`);

  // Over-committing a sprint is the classic Scrum anti-pattern: block it unless a manager explicitly confirms.
  const committed = sprint.items.reduce((s, i) => s + i.backlogItem.storyPoints, 0);
  if (committed + backlogItem.storyPoints > sprint.capacityPoints && !req.body.override) {
    throw badRequest(
      `This would commit ${committed + backlogItem.storyPoints} pts against a capacity of ${sprint.capacityPoints}.`,
      { needsOverride: true }
    );
  }

  const sprintItem = await prisma.$transaction(async (tx) => {
    const created = await tx.sprintItem.create({
      data: { sprintId, backlogItemId, sprintStatus: 'TO_DO' },
      include: { backlogItem: true }
    });
    await tx.backlogItem.update({ where: { id: backlogItemId }, data: { status: 'IN_SPRINT' } });
    return created;
  });
  await logActivity(req.user.id, 'ADD_SPRINT_ITEM', 'Sprint', `"${backlogItem.title}" pulled into "${sprint.name}"${req.body.override ? ' (capacity override)' : ''}`);
  res.status(201).json(sprintItem);
});

exports.removeSprintItem = wrap(async (req, res) => {
  const sprintId = Number(req.params.id);
  const item = await prisma.sprintItem.findUnique({
    where: { id: Number(req.params.itemId) },
    include: { sprint: true, backlogItem: true }
  });
  if (!item || item.sprintId !== sprintId) throw notFound('Sprint item not found.');
  if (item.sprint.status === 'COMPLETED') throw conflict('Completed sprints are read-only.');
  if (item.sprintStatus === 'DONE') throw conflict('Finished items cannot be removed from the sprint.');

  await prisma.$transaction([
    prisma.sprintItem.delete({ where: { id: item.id } }),
    prisma.backlogItem.update({ where: { id: item.backlogItemId }, data: { status: 'BACKLOG' } })
  ]);
  await logActivity(req.user.id, 'REMOVE_SPRINT_ITEM', 'Sprint', `"${item.backlogItem.title}" returned to backlog`);
  res.json({ message: 'Item returned to the backlog.' });
});

exports.updateSprintItemStatus = wrap(async (req, res) => {
  const sprintStatus = requireEnum(req.body.sprintStatus, SPRINT_ITEM_STATUSES, 'Sprint status');
  const existing = await prisma.sprintItem.findUnique({
    where: { id: Number(req.params.itemId) },
    include: { sprint: true }
  });
  if (!existing) throw notFound('Sprint item not found.');
  if (existing.sprint.status !== 'ACTIVE') {
    throw conflict(`Items can only be updated while the sprint is ACTIVE (this sprint is ${existing.sprint.status}).`);
  }

  const updated = await prisma.$transaction(async (tx) => {
    const item = await tx.sprintItem.update({ where: { id: existing.id }, data: { sprintStatus }, include: { backlogItem: true } });
    await tx.backlogItem.update({ where: { id: item.backlogItemId }, data: { status: sprintStatus === 'DONE' ? 'DONE' : 'IN_SPRINT' } });
    return item;
  });
  await logActivity(req.user.id, 'UPDATE_SPRINT_ITEM', 'Sprint', `"${updated.backlogItem.title}" \u2192 ${sprintStatus}`);
  res.json(updated);
});

// ------------------------------------------------------------------ daily scrum
exports.getDailyUpdates = wrap(async (req, res) => {
  const limit = Math.min(Math.max(Number(req.query.limit) || 100, 1), 500);
  const updates = await prisma.dailyUpdate.findMany({
    include: { employee: { include: { team: true } }, sprint: true },
    orderBy: { date: 'desc' },
    take: limit
  });
  res.json(updates);
});

exports.createDailyUpdate = wrap(async (req, res) => {
  // Standups are personal: operators post as themselves; managers may post on someone's behalf.
  let employeeId = req.user.employeeId;
  if (req.body.employeeId && rules.isManagerRole(req.user.role)) {
    employeeId = requireInt(req.body.employeeId, 'Employee');
  } else if (req.body.employeeId && Number(req.body.employeeId) !== req.user.employeeId) {
    throw forbidden('You can only post your own standup.');
  }
  if (!employeeId) throw badRequest('Your account has no employee profile, so it cannot post standups.');
  if (!(await prisma.employee.findUnique({ where: { id: employeeId } }))) throw badRequest('Employee does not exist.');

  let sprintId = req.body.sprintId ? requireInt(req.body.sprintId, 'Sprint') : null;
  if (!sprintId) {
    const active = await prisma.sprint.findFirst({ where: { status: 'ACTIVE' } });
    sprintId = active ? active.id : null;
  } else {
    const sprint = await prisma.sprint.findUnique({ where: { id: sprintId } });
    if (!sprint) throw badRequest('Sprint does not exist.');
    if (sprint.status === 'COMPLETED') throw conflict('Cannot post a standup to a completed sprint.');
  }

  // One standup per person per day.
  const startOfDay = new Date();
  startOfDay.setHours(0, 0, 0, 0);
  const already = await prisma.dailyUpdate.findFirst({ where: { employeeId, date: { gte: startOfDay } } });
  if (already) throw conflict('A standup was already posted today for this person.');

  const update = await prisma.dailyUpdate.create({
    data: {
      sprintId,
      employeeId,
      yesterday: requireString(req.body.yesterday, "Yesterday's progress", { max: 2000 }),
      today: requireString(req.body.today, "Today's plan", { max: 2000 }),
      blockers: optionalString(req.body.blockers, 'Blockers', { max: 2000 })
    },
    include: { employee: true, sprint: true }
  });
  await logActivity(req.user.id, 'DAILY_STANDUP', 'DailyUpdate', `Standup posted for ${update.employee.name}`);
  res.status(201).json(update);
});

// ------------------------------------------------------------------ retrospectives
exports.getRetrospectives = wrap(async (req, res) => {
  const retros = await prisma.retrospective.findMany({
    include: { sprint: true, actions: { include: { backlogItem: true } } },
    orderBy: { createdAt: 'desc' }
  });
  res.json(retros);
});

function parseAction(a) {
  return {
    title: requireString(a.title, 'Action title', { max: 200 }),
    owner: optionalString(a.owner, 'Owner', { max: 100 }) || 'Unassigned',
    priority: requireEnum(a.priority || 'MEDIUM', PRIORITIES, 'Priority'),
    storyPoints: requireInt(a.storyPoints ?? 3, 'Story points', { min: 1, max: 13 })
  };
}

exports.createRetrospective = wrap(async (req, res) => {
  const sprintId = requireInt(req.body.sprintId, 'Sprint');
  const sprint = await prisma.sprint.findUnique({ where: { id: sprintId }, include: { retrospective: true } });
  if (!sprint) throw notFound('Sprint not found.');
  if (sprint.status !== 'COMPLETED') throw conflict('A retrospective can only be held for a COMPLETED sprint.');
  if (sprint.retrospective) throw conflict('This sprint already has a retrospective.');

  const retro = await prisma.retrospective.create({
    data: {
      sprintId,
      sprintResults: requireString(req.body.sprintResults, 'Sprint results', { max: 3000 }),
      wentWell: requireString(req.body.wentWell, 'What went well', { max: 3000 }),
      needsImprovement: requireString(req.body.needsImprovement, 'What needs improvement', { max: 3000 }),
      actions: { create: (Array.isArray(req.body.actions) ? req.body.actions : []).map(parseAction) }
    },
    include: { sprint: true, actions: true }
  });
  await logActivity(req.user.id, 'CREATE_RETROSPECTIVE', 'Retrospective', `Retrospective recorded for "${sprint.name}"`);
  res.status(201).json(retro);
});

exports.addImprovementAction = wrap(async (req, res) => {
  const retrospectiveId = Number(req.params.id);
  if (!(await prisma.retrospective.findUnique({ where: { id: retrospectiveId } }))) throw notFound('Retrospective not found.');
  const action = await prisma.improvementAction.create({
    data: { retrospectiveId, ...parseAction({ priority: 'HIGH', ...req.body, owner: req.body.owner || 'Shop Floor Lead' }) }
  });
  await logActivity(req.user.id, 'ADD_RETRO_ACTION', 'ImprovementAction', `Action added: "${action.title}"`);
  res.status(201).json(action);
});

// Manager+ (route-level): converting an action puts work into the backlog.
exports.convertActionToBacklog = wrap(async (req, res) => {
  const actionId = Number(req.params.actionId);

  const result = await prisma.$transaction(async (tx) => {
    const action = await tx.improvementAction.findUnique({
      where: { id: actionId },
      include: { retrospective: { include: { sprint: true } } }
    });
    if (!action) throw notFound('Improvement action not found.');
    if (action.converted) throw conflict('Action already converted to Backlog.');

    const backlogItem = await tx.backlogItem.create({
      data: {
        title: action.title,
        description: `Retrospective Action Item from ${action.retrospective.sprint.name} (Owner: ${action.owner})`,
        category: 'Process Improvement',
        priority: action.priority,
        acceptanceCriteria: `Action item verified complete by ${action.owner} during sprint review.`,
        storyPoints: action.storyPoints,
        status: 'BACKLOG'
      }
    });
    const updatedAction = await tx.improvementAction.update({
      where: { id: action.id },
      data: { converted: true, backlogItemId: backlogItem.id },
      include: { backlogItem: true }
    });
    return { action: updatedAction, backlogItem };
  });

  await logActivity(req.user.id, 'CONVERT_RETRO_ACTION', 'BacklogItem', `Converted retro action "${result.action.title}" into Backlog Item #${result.backlogItem.id}`);
  res.json(result);
});
