// Single source of truth for roles and enum-like values.
// SQLite has no native enums, so these are validated in the application layer.

const ROLES = {
  ADMIN: 'ADMIN',
  PRODUCTION_MANAGER: 'PRODUCTION_MANAGER',
  TEAM_MEMBER: 'TEAM_MEMBER'
};

// Role groups used by route guards.
//  - MANAGERS: operational planning (admin is a superset of manager)
//  - ADMIN_ONLY: system administration and destructive / irreversible actions
const MANAGERS = [ROLES.ADMIN, ROLES.PRODUCTION_MANAGER];
const ADMIN_ONLY = [ROLES.ADMIN];

const PRIORITIES = ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'];
const PRIORITY_RANK = { CRITICAL: 0, HIGH: 1, MEDIUM: 2, LOW: 3 };

const WORK_ORDER_STATUSES = ['TO_DO', 'READY', 'IN_PROGRESS', 'BLOCKED', 'COMPLETED'];
const ORDER_STATUSES = ['PLANNED', 'IN_PROGRESS', 'COMPLETED', 'DELAYED', 'CANCELLED'];
const SPRINT_STATUSES = ['PLANNED', 'ACTIVE', 'COMPLETED'];
const SPRINT_ITEM_STATUSES = ['TO_DO', 'IN_PROGRESS', 'DONE'];
const MACHINE_EVENT_TYPES = ['BREAKDOWN', 'MAINTENANCE', 'REPAIR_COMPLETE'];
const BACKLOG_CATEGORIES = ['Process Improvement', 'Tooling', 'Safety', 'Quality'];
const STORY_POINT_VALUES = [1, 2, 3, 5, 8, 13];

module.exports = {
  ROLES,
  MANAGERS,
  ADMIN_ONLY,
  PRIORITIES,
  PRIORITY_RANK,
  WORK_ORDER_STATUSES,
  ORDER_STATUSES,
  SPRINT_STATUSES,
  SPRINT_ITEM_STATUSES,
  MACHINE_EVENT_TYPES,
  BACKLOG_CATEGORIES,
  STORY_POINT_VALUES
};
