# ProductionFlow — Agile Production and Resource Management System

ProductionFlow is a full-stack Manufacturing Execution System (MES) and Agile Shop-Floor Management platform built with React.js, Node.js, Express.js, Prisma ORM, and SQLite.

## Technology Stack
- **Frontend:** React.js (JavaScript), React Router v6, Fetch API, Chart.js, Plain CSS
- **Backend:** Node.js, Express.js, REST APIs, Prisma ORM
- **Database:** SQLite (zero-configuration local file database `dev.db`)
- **Authentication:** JWT and bcrypt role-based access control (`ADMIN`, `PRODUCTION_MANAGER`, `TEAM_MEMBER`)

## Quick Start Instructions (No Docker Required)

### Prerequisites
- Node.js (v18+ recommended) and npm installed locally.

### 1. Setup and start the backend server

```bash
cd server
cp .env.example .env        # then set JWT_SECRET (see below). Skip if server/.env already exists.
npm install
npm run prisma:setup        # creates the SQLite schema and seeds demo data
npm run dev
```

`JWT_SECRET` is **required** (32+ characters); the server refuses to start without it. Generate one with:

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```

The API starts at http://localhost:5005 (the Vite dev proxy expects this port).

### 2. Setup and start the frontend client

```bash
cd client
npm install
npm run dev
```

Open http://localhost:5173.

## Demo credentials

All pre-seeded accounts use the password `password123`. **Change these before any real use** (My Account page) - the login page only pre-fills them in development builds.

| Role | Email |
|---|---|
| Admin | `admin@productionflow.com` |
| Production Manager | `manager@productionflow.com` |
| Team Member (Elena, CNC/Laser) | `member@productionflow.com` |
| Team Member (David, Assembly/Testing) | `david@productionflow.com` |

## Roles and permissions

| Capability | Team Member | Production Manager | Admin |
|---|:--:|:--:|:--:|
| View dashboard, orders, Kanban, machines, backlog, sprints | yes | yes | yes |
| Move **their own** work orders; flag blockers; enter actual minutes | yes | any work order | any work order |
| Report a machine breakdown | yes | yes | yes |
| Record quality inspections | own name only | any inspector | any inspector |
| Post daily stand-up | own only | on behalf of others | on behalf of others |
| Propose backlog items / retro actions | yes | yes | yes |
| Create & edit products, production orders; reschedule / **cancel** orders | - | yes | yes |
| Assign operators / machines, set priority, manage dependencies, override skill/capacity checks | - | yes | yes |
| Manage employees, teams, skills, machines; log maintenance & repair sign-off | - | yes | yes |
| Plan sprints, edit backlog priority, hold retrospectives, convert retro actions | - | yes | yes |
| Recent-activity feed on the dashboard | - | yes | yes |
| **Create / deactivate users, change roles, reset passwords** | - | - | yes |
| **Full audit log** | - | - | yes |
| **Permanently delete** products, orders, backlog items, machines | - | - | yes |

Role changes and deactivations take effect immediately (the API re-checks the user on every request).

## Tests

```bash
cd server
npm test                    # unit tests for the business rules (no database needed)

# End-to-end API checks (re-seed first; the script changes data):
npm run prisma:setup && npm run dev      # terminal 1
npm run test:api                         # terminal 2
```

See [IMPROVEMENTS.md](IMPROVEMENTS.md) for the full list of limitations that were found and fixed.

## Project structure

- `server/` - Express API, Prisma schema, seed data, authentication, controllers, production services, tests.
- `client/` - React application, pages, components, API client, and stylesheet.

The SQLite database is created locally by Prisma during setup.
