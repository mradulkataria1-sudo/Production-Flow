/**
 * End-to-end API checks for the access model and the production rules.
 *
 * Usage (needs a running server and a FRESHLY SEEDED database):
 *   cd server && npm run prisma:setup && npm run dev        # terminal 1
 *   BASE_URL=http://localhost:5005/api node tests/api.integration.js   # terminal 2
 *
 * It mutates data (creates orders, cancels them, changes roles back, etc.), so re-seed before re-running.
 */
const BASE = process.env.BASE_URL || 'http://localhost:5005/api';
let passed = 0;
const failures = [];

function check(name, cond, detail) {
  if (cond) passed++;
  else {
    failures.push(`${name}${detail ? ` -> ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`);
  }
}

async function call(token, method, path, body) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

async function login(email, password = 'password123') {
  const r = await call(null, 'POST', '/auth/login', { email, password });
  if (r.status !== 200) throw new Error(`login failed for ${email}: ${JSON.stringify(r.data)}`);
  return { token: r.data.token, user: r.data.user };
}

const expectStatus = (name, r, status) => check(`${name} (expected ${status})`, r.status === status, `${r.status} ${JSON.stringify(r.data).slice(0, 200)}`);

(async () => {
  const admin = await login('admin@productionflow.com');
  const mgr = await login('manager@productionflow.com');
  const elena = await login('member@productionflow.com'); // Elena: CNC Milling (Expert), Laser Cutting
  const david = await login('david@productionflow.com'); // David: Precision Assembly, Hydraulic Testing

  // ===================================================================== 1. ADMIN vs MANAGER vs MEMBER
  console.log('1. Role separation');
  const adminOnly = [
    ['GET', '/admin/users'],
    ['POST', '/admin/users', { name: 'X', email: 'x@x.com' }],
    ['PATCH', '/admin/users/3', { role: 'ADMIN' }],
    ['POST', '/admin/users/3/reset-password'],
    ['GET', '/admin/audit-log'],
    ['DELETE', '/products/999'],
    ['DELETE', '/production-orders/999'],
    ['DELETE', '/backlog/999'],
    ['DELETE', '/machines/999']
  ];
  for (const [m, p, b] of adminOnly) {
    expectStatus(`manager ${m} ${p}`, await call(mgr.token, m, p, b), 403);
    expectStatus(`member  ${m} ${p}`, await call(elena.token, m, p, b), 403);
  }
  expectStatus('admin GET /admin/users', await call(admin.token, 'GET', '/admin/users'), 200);
  expectStatus('admin GET /admin/audit-log', await call(admin.token, 'GET', '/admin/audit-log'), 200);

  const managerOnly = [
    ['POST', '/products', { name: 'p', sku: 's', stages: [{ name: 'a' }] }],
    ['POST', '/production-orders', { productId: 1, quantity: 1, deadline: '2030-01-01' }],
    ['PATCH', '/production-orders/1', { priority: 'LOW' }],
    ['POST', '/employees', { name: 'n', email: 'n@n.com', position: 'p' }],
    ['POST', '/teams', { name: 't' }],
    ['POST', '/machines', { name: 'm', code: 'c', type: 't' }],
    ['POST', '/sprints', { name: 's', goal: 'g', startDate: '2030-01-01', endDate: '2030-01-10' }],
    ['PATCH', '/sprints/1/status', { status: 'ACTIVE' }],
    ['POST', '/retrospectives', { sprintId: 1 }],
    ['POST', '/improvement-actions/1/convert'],
    ['PATCH', '/backlog/1', { priority: 'LOW' }],
    ['POST', '/work-orders/5/dependencies', { dependsOnWorkOrderId: 1 }]
  ];
  for (const [m, p, b] of managerOnly) expectStatus(`member ${m} ${p}`, await call(elena.token, m, p, b), 403);

  const me = await call(elena.token, 'GET', '/auth/me');
  check('/auth/me keeps employeeId after refresh', me.data.employeeId === 1, me.data);
  check('/auth/me never returns passwordHash', !('passwordHash' in me.data));

  // ===================================================================== 2. AUTH HARDENING
  console.log('2. Authentication & account management');
  expectStatus('no token', await call(null, 'GET', '/products'), 401);
  expectStatus('garbage token -> 401 (was 403)', await call('abc.def.ghi', 'GET', '/products'), 401);

  const created = await call(admin.token, 'POST', '/admin/users', { name: 'Temp Tester', email: 'temp@productionflow.com', role: 'TEAM_MEMBER' });
  expectStatus('admin creates user', created, 201);
  check('temp password returned once', typeof created.data.temporaryPassword === 'string' && created.data.temporaryPassword.length >= 10);
  check('create user response has no passwordHash', !JSON.stringify(created.data).includes('passwordHash'));
  expectStatus('duplicate email rejected', await call(admin.token, 'POST', '/admin/users', { name: 'Temp', email: 'temp@productionflow.com' }), 409);
  expectStatus('weak password rejected', await call(admin.token, 'POST', '/admin/users', { name: 'W', email: 'w@productionflow.com', password: 'short' }), 400);
  expectStatus('invalid role rejected', await call(admin.token, 'POST', '/admin/users', { name: 'W', email: 'w2@productionflow.com', role: 'SUPERUSER' }), 400);

  const tmp = await login('temp@productionflow.com', created.data.temporaryPassword);
  check('new user must change password', tmp.user.mustChangePassword === true);
  expectStatus('change password: wrong current', await call(tmp.token, 'POST', '/auth/change-password', { currentPassword: 'nope', newPassword: 'BrandNewPass1' }), 400);
  expectStatus('change password: ok', await call(tmp.token, 'POST', '/auth/change-password', { currentPassword: created.data.temporaryPassword, newPassword: 'BrandNewPass1' }), 200);
  check('password flag cleared', (await call(tmp.token, 'GET', '/auth/me')).data.mustChangePassword === false);

  // role changes + deactivation take effect immediately (no waiting for the JWT to expire)
  const tmpId = created.data.user.id;
  expectStatus('promote to manager', await call(admin.token, 'PATCH', `/admin/users/${tmpId}`, { role: 'PRODUCTION_MANAGER' }), 200);
  expectStatus('promoted user can now plan (POST /teams)', await call(tmp.token, 'POST', '/teams', { name: 'Tmp Team' }), 201);
  expectStatus('demote back to member', await call(admin.token, 'PATCH', `/admin/users/${tmpId}`, { role: 'TEAM_MEMBER' }), 200);
  expectStatus('demoted user immediately loses access', await call(tmp.token, 'POST', '/teams', { name: 'Tmp Team 2' }), 403);
  expectStatus('deactivate user', await call(admin.token, 'PATCH', `/admin/users/${tmpId}`, { isActive: false }), 200);
  expectStatus('deactivated user token rejected at once', await call(tmp.token, 'GET', '/products'), 401);
  expectStatus('deactivated user cannot log in', await call(null, 'POST', '/auth/login', { email: 'temp@productionflow.com', password: 'BrandNewPass1' }), 401);
  const reset = await call(admin.token, 'POST', `/admin/users/${tmpId}/reset-password`);
  check('admin password reset returns temp password', reset.status === 200 && reset.data.temporaryPassword);

  expectStatus('admin cannot demote self', await call(admin.token, 'PATCH', `/admin/users/${admin.user.id}`, { role: 'TEAM_MEMBER' }), 400);
  expectStatus('admin cannot deactivate self', await call(admin.token, 'PATCH', `/admin/users/${admin.user.id}`, { isActive: false }), 400);
  // last-admin guard: promote manager, demote original admin via the new admin, then try removing the last one
  expectStatus('make manager an admin', await call(admin.token, 'PATCH', `/admin/users/${mgr.user.id}`, { role: 'ADMIN' }), 200);
  expectStatus('manager(now admin) demotes first admin', await call(mgr.token, 'PATCH', `/admin/users/${admin.user.id}`, { role: 'TEAM_MEMBER' }), 200);
  expectStatus('last admin cannot be removed by another path', await call(admin.token, 'PATCH', `/admin/users/${mgr.user.id}`, { isActive: false }), 403); // old admin is now a member
  expectStatus('restore: (new admin) re-promotes old admin', await call(mgr.token, 'PATCH', `/admin/users/${admin.user.id}`, { role: 'ADMIN' }), 200);
  expectStatus('restore: demote manager back', await call(admin.token, 'PATCH', `/admin/users/${mgr.user.id}`, { role: 'PRODUCTION_MANAGER' }), 200);

  // brute force protection
  for (let i = 0; i < 5; i++) await call(null, 'POST', '/auth/login', { email: 'david@productionflow.com', password: 'wrong' + i });
  expectStatus('6th attempt is rate limited', await call(null, 'POST', '/auth/login', { email: 'david@productionflow.com', password: 'password123' }), 429);

  // ===================================================================== 3. DATA-LOSS GUARDS
  console.log('3. Destructive actions');
  expectStatus('product with orders cannot be deleted', await call(admin.token, 'DELETE', '/products/1'), 409);
  expectStatus('in-progress order cannot be deleted', await call(admin.token, 'DELETE', '/production-orders/1'), 409);
  expectStatus('product without stages rejected', await call(mgr.token, 'POST', '/products', { name: 'Empty', sku: 'EMPTY-1', stages: [] }), 400);
  const newProd = await call(mgr.token, 'POST', '/products', { name: 'Test Widget', sku: 'tst-001', stages: [{ name: 'Cut', estimatedMinutes: 30, requiredSkill: 'Laser Cutting', machineType: 'Laser Cutter' }, { name: 'Mill', estimatedMinutes: 40, requiredSkill: 'CNC Milling', machineType: 'CNC Mill' }] });
  expectStatus('manager creates product', newProd, 201);
  check('SKU normalised + stages renumbered', newProd.data.sku === 'TST-001' && newProd.data.stages.map((s) => s.sequenceOrder).join() === '1,2');
  expectStatus('duplicate SKU -> 409 (not raw Prisma error)', await call(mgr.token, 'POST', '/products', { name: 'Dup', sku: 'TST-001', stages: [{ name: 'a' }] }), 409);
  const unused = await call(mgr.token, 'POST', '/products', { name: 'Unused', sku: 'UNUSED-1', stages: [{ name: 'a' }] });
  expectStatus('admin can delete unused product', await call(admin.token, 'DELETE', `/products/${unused.data.id}`), 200);

  // ===================================================================== 4. PRODUCTION ORDERS
  console.log('4. Production orders');
  expectStatus('past deadline rejected', await call(mgr.token, 'POST', '/production-orders', { productId: newProd.data.id, quantity: 5, deadline: '2001-01-01' }), 400);
  expectStatus('zero quantity rejected', await call(mgr.token, 'POST', '/production-orders', { productId: newProd.data.id, quantity: 0, deadline: '2030-01-01' }), 400);
  expectStatus('invalid date rejected', await call(mgr.token, 'POST', '/production-orders', { productId: newProd.data.id, quantity: 5, deadline: 'not-a-date' }), 400);
  expectStatus('unknown product rejected', await call(mgr.token, 'POST', '/production-orders', { productId: 9999, quantity: 5, deadline: '2030-01-01' }), 400);
  const future = new Date(Date.now() + 10 * 86400000).toISOString().slice(0, 10);
  const ord = await call(mgr.token, 'POST', '/production-orders', { orderNumber: 'PO-TEST-1', productId: newProd.data.id, quantity: 10, priority: 'HIGH', deadline: future });
  expectStatus('manager creates order', ord, 201);
  check('new order starts PLANNED (not IN_PROGRESS)', ord.data.status === 'PLANNED', ord.data.status);
  const [wCut, wMill] = ord.data.workOrders;
  check('stage 1 READY, stage 2 TO_DO', wCut.status === 'READY' && wMill.status === 'TO_DO');
  check('operators auto-assigned by required skill (Elena has Laser + CNC)', wCut.assignedToId === 1 && wMill.assignedToId === 1, [wCut.assignedToId, wMill.assignedToId]);
  check('machines auto-assigned by type', wCut.machine?.type === 'Laser Cutter' && wMill.machine?.type === 'CNC Mill');
  expectStatus('duplicate order number -> 409', await call(mgr.token, 'POST', '/production-orders', { orderNumber: 'PO-TEST-1', productId: newProd.data.id, quantity: 1, deadline: future }), 409);

  // a product with a routing but no operator holding the skill => created unassigned, flagged
  const noSkill = await call(mgr.token, 'POST', '/products', { name: 'Exotic', sku: 'EXO-1', stages: [{ name: 'Weld', requiredSkill: 'TIG Welding' }] });
  const exoOrd = await call(mgr.token, 'POST', '/production-orders', { productId: noSkill.data.id, quantity: 1, deadline: future });
  check('no qualified operator -> left unassigned', exoOrd.data.workOrders[0].assignedToId === null);
  expectStatus('cannot start a work order with no operator', await call(mgr.token, 'PATCH', `/work-orders/${exoOrd.data.workOrders[0].id}`, { status: 'IN_PROGRESS' }), 400);
  await call(mgr.token, 'PATCH', `/production-orders/${exoOrd.data.id}`, { status: 'CANCELLED' });

  // ===================================================================== 5. WORK ORDER EXECUTION RULES
  console.log('5. Work-order execution rules');
  const woGet = async (id) => (await call(mgr.token, 'GET', '/work-orders')).data.workOrders.find((w) => w.id === id);
  expectStatus('cannot skip IN_PROGRESS (READY -> COMPLETED)', await call(elena.token, 'PATCH', `/work-orders/${wCut.id}`, { status: 'COMPLETED' }), 400);
  expectStatus('TO_DO -> COMPLETED blocked', await call(elena.token, 'PATCH', `/work-orders/${wMill.id}`, { status: 'COMPLETED' }), 400);
  expectStatus('TO_DO -> READY blocked while prerequisite open (was allowed)', await call(mgr.token, 'PATCH', `/work-orders/${wMill.id}`, { status: 'READY' }), 400);
  expectStatus("operator cannot touch someone else's work order", await call(david.token, 'PATCH', `/work-orders/${wCut.id}`, { status: 'IN_PROGRESS' }), 403);
  expectStatus('operator cannot reassign', await call(elena.token, 'PATCH', `/work-orders/${wCut.id}`, { assignedToId: 2 }), 403);
  expectStatus('operator cannot change priority', await call(elena.token, 'PATCH', `/work-orders/${wCut.id}`, { priority: 'LOW' }), 403);

  // machine double-booking: seeded PO-102 stage 1 is also READY on the laser; start ours first
  expectStatus('operator starts own work order', await call(elena.token, 'PATCH', `/work-orders/${wCut.id}`, { status: 'IN_PROGRESS' }), 200);
  let w = await woGet(wCut.id);
  check('startedAt recorded', Boolean(w.startedAt));
  const machines = (await call(mgr.token, 'GET', '/machines')).data;
  check('machine status becomes IN_USE', machines.find((m) => m.id === wCut.machineId).status === 'IN_USE');
  const po = (await call(mgr.token, 'GET', '/production-orders')).data.find((o) => o.id === ord.data.id);
  check('order auto-moves to IN_PROGRESS', po.status === 'IN_PROGRESS', po.status);
  const seeded5 = (await call(mgr.token, 'GET', '/work-orders')).data.workOrders.find((x) => x.title.startsWith('PO-2026-102 - Stage 1'));
  expectStatus('machine cannot run two work orders at once', await call(elena.token, 'PATCH', `/work-orders/${seeded5.id}`, { status: 'IN_PROGRESS' }), 409);

  // QA flow: fail -> blocked -> rework -> cannot complete until re-inspected PASS
  expectStatus("operator cannot sign inspection as someone else", await call(elena.token, 'POST', '/inspections', { workOrderId: wCut.id, inspectorId: 3, result: 'PASS' }), 403);
  expectStatus('FAIL needs defect type', await call(elena.token, 'POST', '/inspections', { workOrderId: wCut.id, result: 'FAIL' }), 400);
  expectStatus('invalid result rejected', await call(elena.token, 'POST', '/inspections', { workOrderId: wCut.id, result: 'MAYBE' }), 400);
  expectStatus('cannot inspect work that has not started', await call(elena.token, 'POST', '/inspections', { workOrderId: wMill.id, result: 'PASS' }), 400);
  expectStatus('Elena records FAIL under her own name', await call(elena.token, 'POST', '/inspections', { workOrderId: wCut.id, result: 'FAIL', defectType: 'Burr', defectCount: 2, notes: 'edge burr' }), 201);
  w = await woGet(wCut.id);
  check('FAIL blocks work order with blockType QA', w.status === 'BLOCKED' && w.blockType === 'QA', w);
  check('machine freed after QA block', (await call(mgr.token, 'GET', '/machines')).data.find((m) => m.id === wCut.machineId).status === 'AVAILABLE');
  expectStatus('QA-blocked cannot jump to COMPLETED', await call(elena.token, 'PATCH', `/work-orders/${wCut.id}`, { status: 'COMPLETED' }), 400);
  expectStatus('operator reworks (BLOCKED -> IN_PROGRESS)', await call(elena.token, 'PATCH', `/work-orders/${wCut.id}`, { status: 'IN_PROGRESS' }), 200);
  expectStatus('cannot complete while latest inspection is FAIL', await call(elena.token, 'PATCH', `/work-orders/${wCut.id}`, { status: 'COMPLETED' }), 400);
  expectStatus('re-inspect PASS', await call(elena.token, 'POST', '/inspections', { workOrderId: wCut.id, result: 'PASS', notes: 'ok' }), 201);
  expectStatus('now can complete (with actual minutes)', await call(elena.token, 'PATCH', `/work-orders/${wCut.id}`, { status: 'COMPLETED', actualMinutes: 35 }), 200);
  w = await woGet(wCut.id);
  check('completedAt + actualMinutes stored', Boolean(w.completedAt) && w.actualMinutes === 35);
  check('next stage auto-promoted to READY', (await woGet(wMill.id)).status === 'READY');
  expectStatus('operator cannot reopen completed work', await call(elena.token, 'PATCH', `/work-orders/${wCut.id}`, { status: 'IN_PROGRESS' }), 403);

  // skill / capacity / machine type validation with manager override
  const mill = await woGet(wMill.id);
  expectStatus('assign unqualified operator is refused', await call(mgr.token, 'PATCH', `/work-orders/${wMill.id}`, { assignedToId: 3 }), 400);
  const refused = await call(mgr.token, 'PATCH', `/work-orders/${wMill.id}`, { assignedToId: 3 });
  check('refusal flags needsOverride', refused.data.needsOverride === true, refused.data);
  expectStatus('manager override allowed', await call(mgr.token, 'PATCH', `/work-orders/${wMill.id}`, { assignedToId: 3, override: true }), 200);
  expectStatus('member cannot use override', await call(elena.token, 'PATCH', `/work-orders/${wMill.id}`, { assignedToId: 1, override: true }), 403);
  expectStatus('wrong machine type is refused', await call(mgr.token, 'PATCH', `/work-orders/${wMill.id}`, { machineId: 2 }), 400);
  await call(mgr.token, 'PATCH', `/work-orders/${wMill.id}`, { assignedToId: 1 });

  // ===================================================================== 6. MACHINES
  console.log('6. Machine events');
  const cncId = mill.machineId;
  expectStatus('member cannot schedule MAINTENANCE', await call(elena.token, 'POST', `/machines/${cncId}/events`, { eventType: 'MAINTENANCE', description: 'x' }), 403);
  expectStatus('member cannot sign off repairs', await call(elena.token, 'POST', `/machines/4/events`, { eventType: 'REPAIR_COMPLETE', description: 'x' }), 403);
  expectStatus('invalid event type', await call(mgr.token, 'POST', `/machines/${cncId}/events`, { eventType: 'EXPLODE', description: 'x' }), 400);
  expectStatus('repair on a healthy machine rejected', await call(mgr.token, 'POST', `/machines/${cncId}/events`, { eventType: 'REPAIR_COMPLETE', description: 'x' }), 409);
  expectStatus('member can REPORT a breakdown', await call(elena.token, 'POST', `/machines/${cncId}/events`, { eventType: 'BREAKDOWN', description: 'spindle noise', downtimeMin: 0 }), 201);
  expectStatus('second breakdown while down rejected', await call(elena.token, 'POST', `/machines/${cncId}/events`, { eventType: 'BREAKDOWN', description: 'again' }), 409);
  w = await woGet(wMill.id);
  check('READY work order on broken machine is blocked (MACHINE)', w.status === 'BLOCKED' && w.blockType === 'MACHINE', w);
  expectStatus('cannot manually unblock while machine is still down', await call(elena.token, 'PATCH', `/work-orders/${wMill.id}`, { status: 'READY' }), 400);

  // a QA-blocked order on the same machine must survive the repair (previously everything was force-set to READY)
  const cncOrder = await call(mgr.token, 'POST', '/production-orders', { productId: newProd.data.id, quantity: 1, deadline: future });
  const qaWo = cncOrder.data.workOrders[1]; // CNC stage of 2nd order (TO_DO). Put it into a QA-blocked state via direct flow:
  await call(mgr.token, 'PATCH', `/work-orders/${cncOrder.data.workOrders[0].id}`, { status: 'IN_PROGRESS' });
  await call(mgr.token, 'PATCH', `/work-orders/${cncOrder.data.workOrders[0].id}`, { status: 'BLOCKED', blockerReason: 'manual hold' });
  const manualHold = await woGet(cncOrder.data.workOrders[0].id);
  check('manual blocker recorded as MANUAL', manualHold.blockType === 'MANUAL', manualHold.blockType);

  const repair = await call(mgr.token, 'POST', `/machines/${cncId}/events`, { eventType: 'REPAIR_COMPLETE', description: 'spindle bearing replaced' });
  expectStatus('manager confirms repair', repair, 201);
  check('machine-blocked work order released', (await woGet(wMill.id)).status === 'READY');
  check('manual-blocker work order NOT released by repair', (await woGet(cncOrder.data.workOrders[0].id)).status === 'BLOCKED');
  const evs = (await call(mgr.token, 'GET', '/machines')).data.find((m) => m.id === cncId).events;
  check('outage event closed with endTime + resolved', evs.some((e) => e.eventType === 'BREAKDOWN' && e.resolved && e.endTime));
  expectStatus('admin cannot decommission machine with open work', await call(admin.token, 'DELETE', `/machines/${cncId}`), 409);

  // ===================================================================== 7. DEPENDENCIES
  console.log('7. Dependencies');
  expectStatus('self dependency', await call(mgr.token, 'POST', `/work-orders/${wMill.id}/dependencies`, { dependsOnWorkOrderId: wMill.id }), 400);
  expectStatus('circular dependency refused', await call(mgr.token, 'POST', `/work-orders/${wCut.id}/dependencies`, { dependsOnWorkOrderId: wMill.id }), 409 /* completed WO */);
  const thirdOrd = await call(mgr.token, 'POST', '/production-orders', { productId: newProd.data.id, quantity: 1, deadline: future });
  const [t1, t2] = thirdOrd.data.workOrders;
  expectStatus('cycle t1 -> t2 -> t1 refused', await call(mgr.token, 'POST', `/work-orders/${t1.id}/dependencies`, { dependsOnWorkOrderId: t2.id }), 400);
  expectStatus('cross-order dependency refused', await call(mgr.token, 'POST', `/work-orders/${t1.id}/dependencies`, { dependsOnWorkOrderId: wMill.id }), 400);

  // ===================================================================== 8. LIFECYCLE
  console.log('8. Order lifecycle');
  const d1 = (await call(mgr.token, 'GET', '/production-orders')).data.find((o) => o.id === thirdOrd.data.id);
  expectStatus('manager adjusts deadline into the past -> DELAYED', await call(mgr.token, 'PATCH', `/production-orders/${thirdOrd.data.id}`, { deadline: '2020-01-01' }), 200);
  check('overdue order shows DELAYED', (await call(mgr.token, 'GET', '/production-orders')).data.find((o) => o.id === thirdOrd.data.id).status === 'DELAYED');
  const dash = await call(mgr.token, 'GET', '/analytics/dashboard');
  check('dashboard reports overdue orders', dash.data.summary.overdueOrders >= 1);
  check('dashboard flags overdue as bottleneck', dash.data.bottlenecks.some((b) => b.area.startsWith('Order Overdue')));
  check('manager sees activity feed', dash.data.recentLogs.length > 0);
  check('operator does NOT get activity feed', (await call(elena.token, 'GET', '/analytics/dashboard')).data.recentLogs.length === 0);

  expectStatus('manager manually setting COMPLETED refused', await call(mgr.token, 'PATCH', `/production-orders/${thirdOrd.data.id}`, { status: 'COMPLETED' }), 400);
  expectStatus('manager cancels order', await call(mgr.token, 'PATCH', `/production-orders/${thirdOrd.data.id}`, { status: 'CANCELLED' }), 200);
  check('cancelled order work orders leave the board', !(await call(mgr.token, 'GET', '/work-orders')).data.workOrders.some((x) => x.id === t1.id));
  expectStatus('cancelled work order cannot be modified', await call(mgr.token, 'PATCH', `/work-orders/${t1.id}`, { status: 'IN_PROGRESS' }), 400);
  expectStatus('manager cannot delete', await call(mgr.token, 'DELETE', `/production-orders/${thirdOrd.data.id}`), 403);
  expectStatus('admin can delete CANCELLED order', await call(admin.token, 'DELETE', `/production-orders/${thirdOrd.data.id}`), 200);

  // ===================================================================== 9. AGILE
  console.log('9. Agile');
  const sprints = (await call(mgr.token, 'GET', '/sprints')).data;
  const active = sprints.find((s) => s.status === 'ACTIVE');
  const completed = sprints.find((s) => s.status === 'COMPLETED');
  expectStatus('second ACTIVE sprint refused', await call(mgr.token, 'POST', '/sprints', { name: 'S15', goal: 'g', startDate: '2030-01-01', endDate: '2030-01-14', status: 'ACTIVE' }), 409);
  expectStatus('end before start refused', await call(mgr.token, 'POST', '/sprints', { name: 'S15', goal: 'g', startDate: '2030-01-14', endDate: '2030-01-01' }), 400);
  const s15 = await call(mgr.token, 'POST', '/sprints', { name: 'Sprint 15', goal: 'goal', startDate: '2030-01-01', endDate: '2030-01-14', capacityPoints: 8 });
  expectStatus('sprints default to PLANNED', s15, 201);
  check('default status is PLANNED', s15.data.status === 'PLANNED');
  expectStatus('cannot skip PLANNED -> COMPLETED', await call(mgr.token, 'PATCH', `/sprints/${s15.data.id}/status`, { status: 'COMPLETED' }), 400);

  const backlog = (await call(mgr.token, 'GET', '/backlog')).data;
  const ranks = backlog.map((b) => ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW'].indexOf(b.priority));
  check('backlog sorted by priority', ranks.every((r, i) => i === 0 || ranks[i - 1] <= r), ranks);
  const crit = backlog.find((b) => b.status === 'BACKLOG'); // CRITICAL 5pt
  const big = await call(elena.token, 'POST', '/backlog', { title: 'Big', description: 'd', acceptanceCriteria: 'ac', storyPoints: 8, priority: 'LOW' });
  expectStatus('operators can still propose backlog items', big, 201);
  expectStatus('invalid story points refused', await call(elena.token, 'POST', '/backlog', { title: 'x', description: 'd', storyPoints: 4 }), 400);
  expectStatus('pull 5pt into 8pt sprint', await call(mgr.token, 'POST', `/sprints/${s15.data.id}/items`, { backlogItemId: crit.id }), 201);
  const over = await call(mgr.token, 'POST', `/sprints/${s15.data.id}/items`, { backlogItemId: big.data.id });
  expectStatus('over-commit refused (5+8 > 8)', over, 400);
  check('over-commit flagged needsOverride', over.data.needsOverride === true);
  expectStatus('item already in sprint cannot be pulled again', await call(mgr.token, 'POST', `/sprints/${active.id}/items`, { backlogItemId: crit.id }), 409);
  expectStatus('manager confirms over-commit', await call(mgr.token, 'POST', `/sprints/${s15.data.id}/items`, { backlogItemId: big.data.id, override: true }), 201);
  expectStatus('item updates blocked until sprint ACTIVE', await call(elena.token, 'PATCH', `/sprint-items/${(await call(mgr.token, 'GET', '/sprints')).data.find((s) => s.id === s15.data.id).items[0].id}`, { sprintStatus: 'DONE' }), 409);
  expectStatus('admin cannot delete an in-sprint backlog item', await call(admin.token, 'DELETE', `/backlog/${crit.id}`), 409);

  expectStatus('retro refused for ACTIVE sprint', await call(mgr.token, 'POST', '/retrospectives', { sprintId: active.id, sprintResults: 'a', wentWell: 'b', needsImprovement: 'c' }), 409);
  expectStatus('duplicate retro refused', await call(mgr.token, 'POST', '/retrospectives', { sprintId: completed.id, sprintResults: 'a', wentWell: 'b', needsImprovement: 'c' }), 409);

  // completing the active sprint returns unfinished work to the backlog
  const activeItems = active.items.filter((i) => i.sprintStatus !== 'DONE').map((i) => i.backlogItemId);
  expectStatus('complete active sprint', await call(mgr.token, 'PATCH', `/sprints/${active.id}/status`, { status: 'COMPLETED' }), 200);
  const after = (await call(mgr.token, 'GET', '/backlog')).data;
  check('unfinished items returned to backlog', activeItems.every((id) => after.find((b) => b.id === id).status === 'BACKLOG'));
  expectStatus('now sprint 15 can start', await call(mgr.token, 'PATCH', `/sprints/${s15.data.id}/status`, { status: 'ACTIVE' }), 200);
  expectStatus('retro now allowed for the finished sprint', await call(mgr.token, 'POST', '/retrospectives', { sprintId: active.id, sprintResults: 'r', wentWell: 'w', needsImprovement: 'n', actions: [{ title: 'Fix X', owner: 'Dave' }] }), 201);

  // daily scrum
  expectStatus("operator cannot post standup for another employee", await call(elena.token, 'POST', '/daily-scrum', { employeeId: 2, yesterday: 'a', today: 'b' }), 403);
  expectStatus('seeded operator already posted today -> refused', await call(david.token, 'POST', '/daily-scrum', { yesterday: 'a', today: 'b' }), 409);
  await call(admin.token, 'POST', '/admin/users', { name: 'Stand Up', email: 'standup@productionflow.com', password: 'StandUpPass1' });
  const su = await login('standup@productionflow.com', 'StandUpPass1');
  const stand = await call(su.token, 'POST', '/daily-scrum', { yesterday: 'did stuff', today: 'more stuff' });
  expectStatus('operator posts own standup (employee inferred)', stand, 201);
  check('standup defaults to the active sprint', stand.data.sprintId === s15.data.id, stand.data.sprintId);
  expectStatus('second standup same day refused', await call(su.token, 'POST', '/daily-scrum', { yesterday: 'a', today: 'b' }), 409);
  expectStatus('admin (no employee profile) cannot post standup unless choosing an employee', await call(admin.token, 'POST', '/daily-scrum', { yesterday: 'a', today: 'b' }), 400);

  // ===================================================================== 10. MISC HARDENING
  console.log('10. Robustness');
  const bad = await fetch(`${BASE}/products`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${mgr.token}` }, body: '{bad json' });
  check('malformed JSON -> 400', bad.status === 400, bad.status);
  expectStatus('unknown endpoint -> JSON 404', await call(mgr.token, 'GET', '/nope'), 404);
  const audit = (await call(admin.token, 'GET', '/admin/audit-log?limit=500')).data;
  const actions = new Set(audit.map((a) => a.action));
  for (const a of ['LOGIN', 'LOGIN_FAILED', 'CREATE_USER', 'UPDATE_USER', 'RESET_PASSWORD', 'CHANGE_PASSWORD', 'CREATE_PRODUCTION_ORDER', 'CANCEL_PRODUCTION_ORDER', 'DELETE_PRODUCTION_ORDER', 'UPDATE_WORK_ORDER', 'MACHINE_EVENT', 'QUALITY_INSPECTION', 'ADD_SPRINT_ITEM', 'UPDATE_SPRINT', 'DAILY_STANDUP']) {
    check(`audit log records ${a}`, actions.has(a), a);
  }
  check('override is audit-logged', audit.some((a) => a.details.includes('MANAGER OVERRIDE')));

  console.log(`\n${passed} checks passed, ${failures.length} failed`);
  if (failures.length) {
    failures.forEach((f) => console.log('  FAIL:', f));
    process.exit(1);
  }
})().catch((e) => {
  console.error('Test crashed:', e);
  process.exit(2);
});
