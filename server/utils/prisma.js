const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

async function logActivity(userId, action, entity, details) {
  try {
    await prisma.activityLog.create({
      data: { userId: userId || null, action, entity, details }
    });
  } catch (err) {
    console.error('Activity log error:', err.message);
  }
}

module.exports = { prisma, logActivity };
