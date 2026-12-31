const { PrismaClient } = require('@prisma/client');
const bcrypt = require('bcryptjs');

const prisma = new PrismaClient();

async function main() {
  console.log('Cleaning existing database records...');
  await prisma.activityLog.deleteMany();
  await prisma.qualityInspection.deleteMany();
  await prisma.improvementAction.deleteMany();
  await prisma.retrospective.deleteMany();
  await prisma.dailyUpdate.deleteMany();
  await prisma.sprintItem.deleteMany();
  await prisma.sprint.deleteMany();
  await prisma.backlogItem.deleteMany();
  await prisma.machineEvent.deleteMany();
  await prisma.workOrderDependency.deleteMany();
  await prisma.workOrder.deleteMany();
  await prisma.productionOrder.deleteMany();
  await prisma.productStage.deleteMany();
  await prisma.product.deleteMany();
  await prisma.employeeSkill.deleteMany();
  await prisma.employee.deleteMany();
  await prisma.team.deleteMany();
  await prisma.machine.deleteMany();
  await prisma.user.deleteMany();

  const passwordHash = await bcrypt.hash('password123', 10);

  // 1. Users
  const adminUser = await prisma.user.create({
    data: { name: 'Sarah Connor (Admin)', email: 'admin@productionflow.com', passwordHash, role: 'ADMIN' }
  });
  const managerUser = await prisma.user.create({
    data: { name: 'Marcus Wright (Manager)', email: 'manager@productionflow.com', passwordHash, role: 'PRODUCTION_MANAGER' }
  });
  const memberUser1 = await prisma.user.create({
    data: { name: 'Elena Rostova', email: 'member@productionflow.com', passwordHash, role: 'TEAM_MEMBER' }
  });
  const memberUser2 = await prisma.user.create({
    data: { name: 'David Chen', email: 'david@productionflow.com', passwordHash, role: 'TEAM_MEMBER' }
  });

  // 2. Teams
  const teamAlpha = await prisma.team.create({
    data: { name: 'Alpha Precision Fabrication', description: 'CNC machining and laser cutting cell', shift: 'Morning (06:00 - 14:00)' }
  });
  const teamBeta = await prisma.team.create({
    data: { name: 'Beta Assembly & QA', description: 'Electro-mechanical assembly and final testing', shift: 'Day (08:00 - 16:00)' }
  });

  // 3. Employees & Skills
  const empElena = await prisma.employee.create({
    data: {
      userId: memberUser1.id,
      name: 'Elena Rostova',
      email: 'member@productionflow.com',
      position: 'Senior CNC Operator',
      teamId: teamAlpha.id,
      maxCapacity: 40,
      skills: {
        create: [
          { skillName: 'CNC Milling', proficiency: 'Expert' },
          { skillName: 'Laser Cutting', proficiency: 'Intermediate' }
        ]
      }
    }
  });

  const empDavid = await prisma.employee.create({
    data: {
      userId: memberUser2.id,
      name: 'David Chen',
      email: 'david@productionflow.com',
      position: 'Lead Assembly Technician',
      teamId: teamBeta.id,
      maxCapacity: 40,
      skills: {
        create: [
          { skillName: 'Precision Assembly', proficiency: 'Expert' },
          { skillName: 'Hydraulic Testing', proficiency: 'Expert' }
        ]
      }
    }
  });

  const empCarlos = await prisma.employee.create({
    data: {
      name: 'Carlos Rivera',
      email: 'carlos@productionflow.com',
      position: 'Quality Assurance Specialist',
      teamId: teamBeta.id,
      maxCapacity: 35,
      skills: {
        create: [
          { skillName: 'Quality Inspection', proficiency: 'Expert' },
          { skillName: 'Surface Anodizing', proficiency: 'Intermediate' }
        ]
      }
    }
  });

  // 4. Machines & Events
  const macCNC = await prisma.machine.create({
    data: { name: 'Haas VF-4 5-Axis CNC', code: 'MCH-CNC-01', type: 'CNC Mill', status: 'AVAILABLE', location: 'Bay A1' }
  });
  const macLaser = await prisma.machine.create({
    data: { name: 'Trumpf Fiber Laser 3030', code: 'MCH-LSR-02', type: 'Laser Cutter', status: 'AVAILABLE', location: 'Bay A2' }
  });
  const macBench = await prisma.machine.create({
    data: { name: 'Automated Torque Station', code: 'MCH-ASM-01', type: 'Assembly Rig', status: 'IN_USE', location: 'Bay B1' }
  });
  const macHyd = await prisma.machine.create({
    data: {
      name: 'High-Pressure Test Bench',
      code: 'MCH-TST-01',
      type: 'Test Bench',
      status: 'BREAKDOWN',
      location: 'Bay B2',
      events: {
        create: [
          {
            eventType: 'BREAKDOWN',
            description: 'Main pressure relief valve seal blown during 300-bar test cycle',
            startTime: new Date(Date.now() - 185 * 60000),
            downtimeMin: 185,
            resolved: false
          }
        ]
      }
    }
  });

  // 5. Products & Stages
  const prodActuator = await prisma.product.create({
    data: {
      name: 'AeroValve Hydraulic Actuator X200',
      sku: 'PRD-HYD-200',
      category: 'Hydraulics',
      description: 'High-response servo hydraulic actuator for industrial robotics.',
      stages: {
        create: [
          { name: 'CNC Housing Machining', sequenceOrder: 1, estimatedMinutes: 120, requiredSkill: 'CNC Milling', machineType: 'CNC Mill' },
          { name: 'Core Seal & Piston Assembly', sequenceOrder: 2, estimatedMinutes: 90, requiredSkill: 'Precision Assembly', machineType: 'Assembly Rig' },
          { name: 'High-Pressure Calibration Test', sequenceOrder: 3, estimatedMinutes: 60, requiredSkill: 'Hydraulic Testing', machineType: 'Test Bench' },
          { name: 'Final Ultrasonic QA Check', sequenceOrder: 4, estimatedMinutes: 45, requiredSkill: 'Quality Inspection', machineType: 'Test Bench' }
        ]
      }
    },
    include: { stages: true }
  });

  const prodGearbox = await prisma.product.create({
    data: {
      name: 'Planetary Robotics Gearbox G9',
      sku: 'PRD-GRB-009',
      category: 'Drivetrain',
      description: 'Zero-backlash planetary reducer for heavy automation arms.',
      stages: {
        create: [
          { name: 'Laser Blank Cutting', sequenceOrder: 1, estimatedMinutes: 60, requiredSkill: 'Laser Cutting', machineType: 'Laser Cutter' },
          { name: 'Gear Tooth CNC Hobbing', sequenceOrder: 2, estimatedMinutes: 150, requiredSkill: 'CNC Milling', machineType: 'CNC Mill' },
          { name: 'Carrier Bearing Assembly', sequenceOrder: 3, estimatedMinutes: 80, requiredSkill: 'Precision Assembly', machineType: 'Assembly Rig' }
        ]
      }
    },
    include: { stages: true }
  });

  // 6. Production Orders & Work Orders
  const order1 = await prisma.productionOrder.create({
    data: {
      orderNumber: 'PO-2026-101',
      productId: prodActuator.id,
      quantity: 25,
      priority: 'HIGH',
      status: 'IN_PROGRESS',
      deadline: new Date(Date.now() + 5 * 86400000)
    }
  });

  const stages1 = prodActuator.stages.sort((a, b) => a.sequenceOrder - b.sequenceOrder);

  const wo1 = await prisma.workOrder.create({
    data: {
      productionOrderId: order1.id,
      stageId: stages1[0].id,
      title: `${order1.orderNumber} - Stage 1: ${stages1[0].name}`,
      status: 'COMPLETED',
      priority: 'HIGH',
      assignedToId: empElena.id,
      machineId: macCNC.id,
      estimatedMinutes: 120,
      actualMinutes: 115,
      startedAt: new Date(Date.now() - 2 * 86400000),
      completedAt: new Date(Date.now() - 1 * 86400000)
    }
  });

  const wo2 = await prisma.workOrder.create({
    data: {
      productionOrderId: order1.id,
      stageId: stages1[1].id,
      title: `${order1.orderNumber} - Stage 2: ${stages1[1].name}`,
      status: 'IN_PROGRESS',
      priority: 'HIGH',
      assignedToId: empDavid.id,
      machineId: macBench.id,
      estimatedMinutes: 90,
      startedAt: new Date(Date.now() - 4 * 3600000)
    }
  });

  const wo3 = await prisma.workOrder.create({
    data: {
      productionOrderId: order1.id,
      stageId: stages1[2].id,
      title: `${order1.orderNumber} - Stage 3: ${stages1[2].name}`,
      status: 'BLOCKED',
      priority: 'HIGH',
      assignedToId: empDavid.id,
      machineId: macHyd.id,
      isBlocked: true,
      blockType: 'MACHINE',
      blockerReason: 'Machine BREAKDOWN: High-Pressure Test Bench (Main pressure relief valve seal blown during 300-bar test cycle)',
      estimatedMinutes: 60
    }
  });

  const wo4 = await prisma.workOrder.create({
    data: {
      productionOrderId: order1.id,
      stageId: stages1[3].id,
      title: `${order1.orderNumber} - Stage 4: ${stages1[3].name}`,
      status: 'TO_DO',
      priority: 'HIGH',
      assignedToId: empCarlos.id,
      estimatedMinutes: 45
    }
  });

  // Link Sequential Dependencies
  await prisma.workOrderDependency.createMany({
    data: [
      { workOrderId: wo2.id, dependsOnWorkOrderId: wo1.id },
      { workOrderId: wo3.id, dependsOnWorkOrderId: wo2.id },
      { workOrderId: wo4.id, dependsOnWorkOrderId: wo3.id }
    ]
  });

  // Second Production Order
  const order2 = await prisma.productionOrder.create({
    data: {
      orderNumber: 'PO-2026-102',
      productId: prodGearbox.id,
      quantity: 40,
      priority: 'MEDIUM',
      status: 'PLANNED',
      deadline: new Date(Date.now() + 10 * 86400000)
    }
  });

  const stages2 = prodGearbox.stages.sort((a, b) => a.sequenceOrder - b.sequenceOrder);
  const wo5 = await prisma.workOrder.create({
    data: {
      productionOrderId: order2.id,
      stageId: stages2[0].id,
      title: `${order2.orderNumber} - Stage 1: ${stages2[0].name}`,
      status: 'READY',
      priority: 'MEDIUM',
      assignedToId: empElena.id,
      machineId: macLaser.id,
      estimatedMinutes: 60
    }
  });

  const wo6 = await prisma.workOrder.create({
    data: {
      productionOrderId: order2.id,
      stageId: stages2[1].id,
      title: `${order2.orderNumber} - Stage 2: ${stages2[1].name}`,
      status: 'TO_DO',
      priority: 'MEDIUM',
      assignedToId: empElena.id,
      machineId: macCNC.id,
      estimatedMinutes: 150
    }
  });

  await prisma.workOrderDependency.create({
    data: { workOrderId: wo6.id, dependsOnWorkOrderId: wo5.id }
  });

  // 7. Quality Inspections
  await prisma.qualityInspection.createMany({
    data: [
      {
        workOrderId: wo1.id,
        inspectorId: empCarlos.id,
        result: 'PASS',
        defectCount: 0,
        notes: 'All 25 actuator housings within +-0.005mm bore tolerance.'
      },
      {
        workOrderId: wo2.id,
        inspectorId: empCarlos.id,
        result: 'FAIL',
        defectType: 'O-Ring Pinch',
        defectCount: 2,
        notes: '2 units showed minor seal pinch during pre-check; sent for re-seating.',
        inspectedAt: new Date(Date.now() - 3 * 3600000)
      },
      {
        workOrderId: wo2.id,
        inspectorId: empCarlos.id,
        result: 'PASS',
        defectCount: 0,
        notes: 'Re-inspected after re-seating: all seals seated correctly, no pinch.',
        inspectedAt: new Date(Date.now() - 1 * 3600000)
      }
    ]
  });

  // 8. Agile Backlog, Sprint, Daily Scrum & Retrospective
  const bg1 = await prisma.backlogItem.create({
    data: {
      title: 'Quick-Change Zero-Point Fixture for Haas VF-4',
      description: 'Install pneumatic zero-point clamping system to reduce CNC setup changeovers by 40%.',
      category: 'Tooling',
      priority: 'HIGH',
      acceptanceCriteria: 'Setup time under 12 minutes verified across 5 consecutive batches.',
      storyPoints: 8,
      status: 'IN_SPRINT'
    }
  });

  const bg2 = await prisma.backlogItem.create({
    data: {
      title: 'Standardize 5S Shadow Boards in Bay B1',
      description: 'Create foam tool cutouts for torque wrenches and seal picks at assembly benches.',
      category: 'Process Improvement',
      priority: 'MEDIUM',
      acceptanceCriteria: 'All 4 benches audited with zero missing hand tools at shift handover.',
      storyPoints: 5,
      status: 'DONE'
    }
  });

  const bg3 = await prisma.backlogItem.create({
    data: {
      title: 'Automated Pressure Sensor Calibration Script',
      description: 'Write PLC routine to auto-zero hydraulic sensors prior to 300-bar test run.',
      category: 'Quality',
      priority: 'CRITICAL',
      acceptanceCriteria: 'Zero drift errors logged over 50 pressure test cycles.',
      storyPoints: 5,
      status: 'BACKLOG'
    }
  });

  // Sprint 13 is finished (a retrospective is only valid for a COMPLETED sprint)
  const sprint0 = await prisma.sprint.create({
    data: {
      name: 'Sprint 13 — Workplace Organization',
      goal: 'Standardize tool storage and visual management in the assembly bays.',
      startDate: new Date(Date.now() - 21 * 86400000),
      endDate: new Date(Date.now() - 7 * 86400000),
      capacityPoints: 20,
      status: 'COMPLETED',
      items: { create: [{ backlogItemId: bg2.id, sprintStatus: 'DONE' }] }
    }
  });

  // Sprint 14 is the single ACTIVE sprint
  const sprint1 = await prisma.sprint.create({
    data: {
      name: 'Sprint 14 — Cell Efficiency & Setup Reduction',
      goal: 'Cut Bay A changeover time by 25% and eliminate tool search delays in Bay B.',
      startDate: new Date(Date.now() - 7 * 86400000),
      endDate: new Date(Date.now() + 7 * 86400000),
      capacityPoints: 25,
      status: 'ACTIVE',
      items: { create: [{ backlogItemId: bg1.id, sprintStatus: 'IN_PROGRESS' }] }
    }
  });

  await prisma.dailyUpdate.createMany({
    data: [
      {
        sprintId: sprint1.id,
        employeeId: empElena.id,
        yesterday: 'Completed CNC machining for PO-2026-101 Stage 1 (25 units) and test-fitted zero-point baseplate.',
        today: 'Start Laser Blank Cutting for PO-2026-102 and finish pneumatic air-line routing on Haas VF-4.',
        blockers: 'Waiting on M12 hardened dowel pins from tool crib.'
      },
      {
        sprintId: sprint1.id,
        employeeId: empDavid.id,
        yesterday: 'Finished 5S shadow boards in Bay B1 and assembled 18/25 cores for PO-2026-101.',
        today: 'Complete remaining 7 actuator core assemblies.',
        blockers: 'High-Pressure Test Bench MCH-TST-01 is down with a blown relief valve seal.'
      }
    ]
  });

  await prisma.retrospective.create({
    data: {
      sprintId: sprint0.id,
      sprintResults: '5S shadow boards completed ahead of schedule across all four benches.',
      wentWell: 'Cross-training between CNC and Laser operators prevented bottlenecks during shift handover.',
      needsImprovement: 'Preventive maintenance on hydraulic test benches was deferred twice, leading to an unplanned breakdown.',
      actions: {
        create: [
          {
            title: 'Implement Weekly Seal & Pressure Check on Test Bench MCH-TST-01',
            owner: 'David Chen',
            priority: 'HIGH',
            storyPoints: 3,
            converted: false
          }
        ]
      }
    }
  });

  await prisma.activityLog.create({
    data: {
      userId: adminUser.id,
      action: 'SYSTEM_SEED',
      entity: 'Database',
      details: 'Initialized ProductionFlow with sample manufacturing and Agile sprint data.'
    }
  });

  console.log('Seed completed successfully!');
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
