const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { prisma, logActivity } = require('../utils/prisma');
const { loginLimiter } = require('../middleware/rateLimit');
const { handleError, wrap, badRequest, requireString, requirePassword } = require('../utils/errors');

const publicUser = (user, employee) => ({
  id: user.id,
  name: user.name,
  email: user.email,
  role: user.role,
  employeeId: employee?.id ?? null,
  mustChangePassword: Boolean(user.mustChangePassword)
});

exports.login = async (req, res) => {
  try {
    const email = requireString(req.body.email, 'Email').toLowerCase();
    const password = requireString(req.body.password, 'Password', { max: 200 });

    const user = await prisma.user.findUnique({ where: { email }, include: { employee: true } });

    // Same message for unknown user / wrong password / disabled account (no user enumeration).
    const valid = user && user.isActive && (await bcrypt.compare(password, user.passwordHash));
    if (!valid) {
      loginLimiter.recordFailure(req);
      await logActivity(user?.id, 'LOGIN_FAILED', 'User', `Failed login attempt for ${email}`);
      return res.status(401).json({ error: 'Invalid email or password.' });
    }

    loginLimiter.reset(req);
    const token = jwt.sign({ id: user.id, role: user.role }, process.env.JWT_SECRET, { expiresIn: '12h' });
    await logActivity(user.id, 'LOGIN', 'User', `${user.name} signed in`);

    res.json({ token, user: publicUser(user, user.employee) });
  } catch (err) {
    handleError(res, err);
  }
};

exports.getMe = wrap(async (req, res) => {
  const user = await prisma.user.findUnique({
    where: { id: req.user.id },
    include: { employee: true }
  });
  // NOTE: includes employeeId so the client keeps it after a page refresh.
  res.json({ ...publicUser(user, user.employee), employee: user.employee });
});

exports.changePassword = wrap(async (req, res) => {
  const current = requireString(req.body.currentPassword, 'Current password', { max: 200 });
  const next = requirePassword(req.body.newPassword);
  if (current === next) throw badRequest('New password must be different from the current one.');

  const user = await prisma.user.findUnique({ where: { id: req.user.id } });
  if (!(await bcrypt.compare(current, user.passwordHash))) {
    throw badRequest('Current password is incorrect.');
  }
  await prisma.user.update({
    where: { id: user.id },
    data: { passwordHash: await bcrypt.hash(next, 10), mustChangePassword: false }
  });
  await logActivity(user.id, 'CHANGE_PASSWORD', 'User', `${user.name} changed their password`);
  res.json({ message: 'Password updated.' });
});

// Lightweight directory (no admin-only data) used by manager pickers.
exports.getAllUsers = wrap(async (req, res) => {
  const users = await prisma.user.findMany({
    where: { isActive: true },
    select: { id: true, name: true, email: true, role: true },
    orderBy: { name: 'asc' }
  });
  res.json(users);
});
