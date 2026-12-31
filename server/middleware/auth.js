const jwt = require('jsonwebtoken');
const { prisma } = require('../utils/prisma');

/**
 * Verifies the JWT and then loads the *current* user from the database.
 * This means role changes and account deactivation take effect immediately
 * instead of waiting for the 24h token to expire.
 */
async function authenticateToken(req, res, next) {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];

  if (!token) {
    return res.status(401).json({ error: 'Authentication required. Please log in.' });
  }

  let decoded;
  try {
    decoded = jwt.verify(token, process.env.JWT_SECRET);
  } catch (err) {
    return res.status(401).json({ error: 'Invalid or expired token. Please log in again.' });
  }

  try {
    const user = await prisma.user.findUnique({
      where: { id: decoded.id },
      include: { employee: { select: { id: true } } }
    });
    if (!user || !user.isActive) {
      return res.status(401).json({ error: 'This account no longer exists or has been deactivated.' });
    }
    req.user = {
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      employeeId: user.employee?.id ?? null,
      mustChangePassword: user.mustChangePassword
    };
    next();
  } catch (err) {
    console.error('Auth lookup failed:', err);
    res.status(500).json({ error: 'Internal server error.' });
  }
}

function authorizeRoles(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user || !allowedRoles.includes(req.user.role)) {
      return res.status(403).json({
        error: `Access denied. Required role: ${allowedRoles.join(' or ')}.`
      });
    }
    next();
  };
}

module.exports = { authenticateToken, authorizeRoles };
