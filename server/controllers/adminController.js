// Administration: user accounts and the audit trail. ADMIN only (enforced in routes).
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const { prisma, logActivity } = require('../utils/prisma');
const { ROLES } = require('../utils/constants');
const {
  wrap,
  badRequest,
  conflict,
  notFound,
  requireString,
  requireEmail,
  requireEnum,
  requirePassword
} = require('../utils/errors');

const ROLE_VALUES = Object.values(ROLES);
const generateTempPassword = () => crypto.randomBytes(9).toString('base64url'); // 12 chars

const userSelect = {
  id: true,
  name: true,
  email: true,
  role: true,
  isActive: true,
  mustChangePassword: true,
  createdAt: true,
  employee: { select: { id: true, position: true, team: { select: { name: true } } } }
};

async function assertNotLastAdmin(targetId) {
  const otherAdmins = await prisma.user.count({
    where: { role: ROLES.ADMIN, isActive: true, id: { not: targetId } }
  });
  if (otherAdmins === 0) {
    throw conflict('This is the last active Admin. Promote another admin first.');
  }
}

exports.listUsers = wrap(async (req, res) => {
  const users = await prisma.user.findMany({ select: userSelect, orderBy: [{ isActive: 'desc' }, { name: 'asc' }] });
  res.json(users);
});

exports.createUser = wrap(async (req, res) => {
  const name = requireString(req.body.name, 'Name', { max: 120 });
  const email = requireEmail(req.body.email);
  const role = requireEnum(req.body.role || ROLES.TEAM_MEMBER, ROLE_VALUES, 'Role');

  const generated = !req.body.password;
  const password = generated ? generateTempPassword() : requirePassword(req.body.password);
  const passwordHash = await bcrypt.hash(password, 10);

  if (await prisma.user.findUnique({ where: { email } })) throw conflict('Email already registered.');
  if (await prisma.employee.findUnique({ where: { email } })) {
    throw conflict('An employee profile with this email already exists. Use a different email.');
  }

  // User + employee profile are created atomically (previously a failure left an orphan user).
  const user = await prisma.$transaction(async (tx) => {
    const created = await tx.user.create({
      data: { name, email, passwordHash, role, mustChangePassword: true }
    });
    await tx.employee.create({
      data: {
        userId: created.id,
        name,
        email,
        position: (req.body.position || 'Production Operator').toString().slice(0, 120),
        teamId: req.body.teamId ? Number(req.body.teamId) : null
      }
    });
    return tx.user.findUnique({ where: { id: created.id }, select: userSelect });
  });

  await logActivity(req.user.id, 'CREATE_USER', 'User', `Created account for ${name} (${role})`);
  // The temporary password is shown exactly once and never stored in plain text.
  res.status(201).json({ user, ...(generated ? { temporaryPassword: password } : {}) });
});

exports.updateUser = wrap(async (req, res) => {
  const id = Number(req.params.id);
  const target = await prisma.user.findUnique({ where: { id } });
  if (!target) throw notFound('User not found.');

  const data = {};
  if (req.body.name !== undefined) data.name = requireString(req.body.name, 'Name', { max: 120 });
  if (req.body.role !== undefined) data.role = requireEnum(req.body.role, ROLE_VALUES, 'Role');
  if (req.body.isActive !== undefined) data.isActive = Boolean(req.body.isActive);

  const losingAdmin =
    target.role === ROLES.ADMIN && ((data.role && data.role !== ROLES.ADMIN) || data.isActive === false);
  if (losingAdmin) {
    if (target.id === req.user.id) throw badRequest('You cannot demote or deactivate your own account.');
    await assertNotLastAdmin(target.id);
  }
  if (target.id === req.user.id && data.isActive === false) {
    throw badRequest('You cannot deactivate your own account.');
  }

  const updated = await prisma.user.update({ where: { id }, data, select: userSelect });
  if (data.name) await prisma.employee.updateMany({ where: { userId: id }, data: { name: data.name } });

  const changes = Object.entries(data).map(([k, v]) => `${k}=${v}`).join(', ');
  await logActivity(req.user.id, 'UPDATE_USER', 'User', `Updated ${target.email}: ${changes}`);
  res.json(updated);
});

exports.resetPassword = wrap(async (req, res) => {
  const id = Number(req.params.id);
  const target = await prisma.user.findUnique({ where: { id } });
  if (!target) throw notFound('User not found.');

  const temporaryPassword = generateTempPassword();
  await prisma.user.update({
    where: { id },
    data: { passwordHash: await bcrypt.hash(temporaryPassword, 10), mustChangePassword: true }
  });
  await logActivity(req.user.id, 'RESET_PASSWORD', 'User', `Reset password for ${target.email}`);
  res.json({ temporaryPassword });
});

exports.getAuditLog = wrap(async (req, res) => {
  const limit = Math.min(Math.max(Number(req.query.limit) || 100, 1), 500);
  const where = {};
  if (req.query.entity) where.entity = String(req.query.entity);
  if (req.query.action) where.action = String(req.query.action);
  if (req.query.userId) where.userId = Number(req.query.userId);

  const logs = await prisma.activityLog.findMany({
    where,
    include: { user: { select: { name: true, role: true, email: true } } },
    orderBy: { createdAt: 'desc' },
    take: limit
  });
  res.json(logs);
});
