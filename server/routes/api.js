const express = require('express');
const router = express.Router();
const { authenticateToken, authorizeRoles } = require('../middleware/auth');
const { loginLimiter } = require('../middleware/rateLimit');
const { MANAGERS, ADMIN_ONLY } = require('../utils/constants');

const authCtrl = require('../controllers/authController');
const adminCtrl = require('../controllers/adminController');
const productCtrl = require('../controllers/productController');
const orderCtrl = require('../controllers/orderController');
const resourceCtrl = require('../controllers/resourceController');
const agileCtrl = require('../controllers/agileController');
const analyticsCtrl = require('../controllers/analyticsController');

/*
 * ACCESS MODEL
 * ------------------------------------------------------------------
 *  TEAM_MEMBER         Executes work: moves *their own* work orders, reports breakdowns,
 *                      records inspections / standups under their own name, proposes backlog items.
 *  PRODUCTION_MANAGER  Plans & runs production: products, orders (create / edit / cancel),
 *                      assignments, dependencies, employees, machines, sprints, retrospectives.
 *  ADMIN               Everything a manager can do PLUS system administration and irreversible actions:
 *                      user accounts & roles, password resets, audit log, permanent deletes.
 */
const manager = authorizeRoles(...MANAGERS);
const admin = authorizeRoles(...ADMIN_ONLY);
const auth = authenticateToken;

// ---- Auth (public login, self-service account)
router.post('/auth/login', loginLimiter.middleware, authCtrl.login);
router.get('/auth/me', auth, authCtrl.getMe);
router.post('/auth/change-password', auth, authCtrl.changePassword);
router.get('/auth/users', auth, manager, authCtrl.getAllUsers);

// ---- Administration (ADMIN only)
router.get('/admin/users', auth, admin, adminCtrl.listUsers);
router.post('/admin/users', auth, admin, adminCtrl.createUser);
router.patch('/admin/users/:id', auth, admin, adminCtrl.updateUser);
router.post('/admin/users/:id/reset-password', auth, admin, adminCtrl.resetPassword);
router.get('/admin/audit-log', auth, admin, adminCtrl.getAuditLog);

// ---- Dashboard
router.get('/analytics/dashboard', auth, analyticsCtrl.getDashboardAnalytics);

// ---- Products (manager plans, admin deletes)
router.get('/products', auth, productCtrl.getProducts);
router.post('/products', auth, manager, productCtrl.createProduct);
router.put('/products/:id', auth, manager, productCtrl.updateProduct);
router.delete('/products/:id', auth, admin, productCtrl.deleteProduct);

// ---- Production orders (manager creates / edits / cancels, admin hard-deletes)
router.get('/production-orders', auth, orderCtrl.getProductionOrders);
router.post('/production-orders', auth, manager, orderCtrl.createProductionOrder);
router.patch('/production-orders/:id', auth, manager, orderCtrl.updateProductionOrder);
router.delete('/production-orders/:id', auth, admin, orderCtrl.deleteProductionOrder);

// ---- Work orders (operators may move their own; planning changes are manager-only - enforced in controller)
router.get('/work-orders', auth, orderCtrl.getWorkOrders);
router.patch('/work-orders/:id', auth, orderCtrl.updateWorkOrder);
router.post('/work-orders/:id/dependencies', auth, manager, orderCtrl.addWorkOrderDependency);
router.delete('/work-orders/:id/dependencies/:depId', auth, manager, orderCtrl.removeWorkOrderDependency);

// ---- Employees, teams & skills
router.get('/employees', auth, resourceCtrl.getEmployees);
router.post('/employees', auth, manager, resourceCtrl.createEmployee);
router.post('/employees/:id/skills', auth, manager, resourceCtrl.addEmployeeSkill);
router.delete('/employees/:id/skills/:skillId', auth, manager, resourceCtrl.removeEmployeeSkill);
router.post('/teams', auth, manager, resourceCtrl.createTeam);

// ---- Machines & events (event-type permissions enforced in controller)
router.get('/machines', auth, resourceCtrl.getMachines);
router.post('/machines', auth, manager, resourceCtrl.createMachine);
router.delete('/machines/:id', auth, admin, resourceCtrl.deleteMachine);
router.post('/machines/:id/events', auth, resourceCtrl.recordMachineEvent);

// ---- Quality
router.get('/inspections', auth, resourceCtrl.getInspections);
router.post('/inspections', auth, resourceCtrl.createInspection);

// ---- Agile
router.get('/backlog', auth, agileCtrl.getBacklog);
router.post('/backlog', auth, agileCtrl.createBacklogItem);
router.patch('/backlog/:id', auth, manager, agileCtrl.updateBacklogItem);
router.delete('/backlog/:id', auth, admin, agileCtrl.deleteBacklogItem);

router.get('/sprints', auth, agileCtrl.getSprints);
router.post('/sprints', auth, manager, agileCtrl.createSprint);
router.patch('/sprints/:id/status', auth, manager, agileCtrl.updateSprintStatus);
router.post('/sprints/:id/items', auth, manager, agileCtrl.addSprintItem);
router.delete('/sprints/:id/items/:itemId', auth, manager, agileCtrl.removeSprintItem);
router.patch('/sprint-items/:itemId', auth, agileCtrl.updateSprintItemStatus);

router.get('/daily-scrum', auth, agileCtrl.getDailyUpdates);
router.post('/daily-scrum', auth, agileCtrl.createDailyUpdate);

router.get('/retrospectives', auth, agileCtrl.getRetrospectives);
router.post('/retrospectives', auth, manager, agileCtrl.createRetrospective);
router.post('/retrospectives/:id/actions', auth, agileCtrl.addImprovementAction);
router.post('/improvement-actions/:actionId/convert', auth, manager, agileCtrl.convertActionToBacklog);

module.exports = router;
