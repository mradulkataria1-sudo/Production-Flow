// Run with: node --test tests/
const test = require('node:test');
const assert = require('node:assert');
const r = require('../services/workOrderRules');

test('transitions: cannot skip steps', () => {
  assert.ok(r.canTransition('READY', 'IN_PROGRESS'));
  assert.ok(!r.canTransition('TO_DO', 'COMPLETED'));
  assert.ok(!r.canTransition('READY', 'COMPLETED'));
  assert.ok(!r.canTransition('COMPLETED', 'TO_DO'));
  assert.ok(r.canTransition('COMPLETED', 'IN_PROGRESS')); // reopen (manager check happens elsewhere)
});

test('operators only act on their own work orders', () => {
  const wo = { assignedToId: 7 };
  assert.ok(r.canActOnWorkOrder({ role: 'TEAM_MEMBER', employeeId: 7 }, wo));
  assert.ok(!r.canActOnWorkOrder({ role: 'TEAM_MEMBER', employeeId: 8 }, wo));
  assert.ok(!r.canActOnWorkOrder({ role: 'TEAM_MEMBER', employeeId: null }, { assignedToId: null }));
  assert.ok(r.canActOnWorkOrder({ role: 'PRODUCTION_MANAGER' }, wo));
  assert.ok(r.canActOnWorkOrder({ role: 'ADMIN' }, wo));
});

test('cycle detection', () => {
  const edges = [{ workOrderId: 2, dependsOnWorkOrderId: 1 }, { workOrderId: 3, dependsOnWorkOrderId: 2 }];
  assert.ok(r.wouldCreateCycle(edges, 1, 3)); // 1 -> 3 -> 2 -> 1
  assert.ok(r.wouldCreateCycle(edges, 1, 2));
  assert.ok(!r.wouldCreateCycle(edges, 3, 1)); // redundant but acyclic
  assert.ok(!r.wouldCreateCycle(edges, 4, 1));
});

test('order status derivation', () => {
  const future = new Date(Date.now() + 86400000);
  const past = new Date(Date.now() - 86400000);
  const wo = (status, startedAt) => ({ status, startedAt });
  assert.equal(r.deriveOrderStatus({ currentStatus: 'PLANNED', workOrders: [wo('READY'), wo('TO_DO')], deadline: future }), 'PLANNED');
  assert.equal(r.deriveOrderStatus({ currentStatus: 'PLANNED', workOrders: [wo('IN_PROGRESS'), wo('TO_DO')], deadline: future }), 'IN_PROGRESS');
  assert.equal(r.deriveOrderStatus({ currentStatus: 'IN_PROGRESS', workOrders: [wo('COMPLETED'), wo('COMPLETED')], deadline: past }), 'COMPLETED');
  assert.equal(r.deriveOrderStatus({ currentStatus: 'IN_PROGRESS', workOrders: [wo('IN_PROGRESS')], deadline: past }), 'DELAYED');
  assert.equal(r.deriveOrderStatus({ currentStatus: 'CANCELLED', workOrders: [wo('COMPLETED')], deadline: future }), 'CANCELLED');
});

test('operator pick: needs the skill, prefers lowest utilisation', () => {
  const emps = [
    { id: 1, maxCapacity: 40, openMinutes: 1800, skills: [{ skillName: 'CNC Milling', proficiency: 'Expert' }] },
    { id: 2, maxCapacity: 40, openMinutes: 60, skills: [{ skillName: 'cnc milling', proficiency: 'Beginner' }] },
    { id: 3, maxCapacity: 40, openMinutes: 0, skills: [{ skillName: 'Welding', proficiency: 'Expert' }] }
  ];
  assert.equal(r.pickBestEmployee(emps, 'CNC Milling').id, 2);
  assert.equal(r.pickBestEmployee(emps, 'TIG Welding'), null);
  assert.equal(r.pickBestEmployee(emps, null), null);
});

test('machine pick: avoids broken machines, prefers idle', () => {
  const ms = [
    { id: 1, status: 'BREAKDOWN', queued: 0 },
    { id: 2, status: 'IN_USE', queued: 0 },
    { id: 3, status: 'AVAILABLE', queued: 2 }
  ];
  assert.equal(r.pickBestMachine(ms).id, 3);
  assert.equal(r.pickBestMachine([ms[0]]).id, 1); // fallback so planning is not silently dropped
  assert.equal(r.pickBestMachine([]), null);
});
