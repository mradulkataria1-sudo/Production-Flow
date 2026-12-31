const { prisma, logActivity } = require('../utils/prisma');
const { wrap, badRequest, conflict, notFound, requireString, optionalString, requireInt } = require('../utils/errors');

function parseStages(stages) {
  if (!Array.isArray(stages) || stages.length === 0) {
    throw badRequest('A product needs at least one workflow stage.');
  }
  if (stages.length > 50) throw badRequest('A product can have at most 50 stages.');
  return stages.map((st, idx) => ({
    name: requireString(st.name, `Stage #${idx + 1} name`, { max: 120 }),
    sequenceOrder: idx + 1, // always re-numbered 1..n so routing order can never have gaps/duplicates
    estimatedMinutes: requireInt(st.estimatedMinutes ?? 60, `Stage #${idx + 1} estimated minutes`, { min: 1, max: 100000 }),
    requiredSkill: optionalString(st.requiredSkill, 'Required skill', { max: 100 }),
    machineType: optionalString(st.machineType, 'Machine type', { max: 100 })
  }));
}

exports.getProducts = wrap(async (req, res) => {
  const products = await prisma.product.findMany({
    include: {
      stages: { orderBy: { sequenceOrder: 'asc' } },
      _count: { select: { productionOrders: true } }
    },
    orderBy: { createdAt: 'desc' }
  });
  res.json(products);
});

exports.createProduct = wrap(async (req, res) => {
  const name = requireString(req.body.name, 'Product name', { max: 150 });
  const sku = requireString(req.body.sku, 'SKU', { max: 60 }).toUpperCase();
  const stages = parseStages(req.body.stages);

  const product = await prisma.product.create({
    data: {
      name,
      sku,
      category: optionalString(req.body.category, 'Category', { max: 80 }) || 'Industrial',
      description: optionalString(req.body.description, 'Description'),
      stages: { create: stages }
    },
    include: { stages: { orderBy: { sequenceOrder: 'asc' } } }
  });

  await logActivity(req.user.id, 'CREATE_PRODUCT', 'Product', `Created product ${name} (${sku})`);
  res.status(201).json(product);
});

exports.updateProduct = wrap(async (req, res) => {
  const id = Number(req.params.id);
  const existing = await prisma.product.findUnique({ where: { id } });
  if (!existing) throw notFound('Product not found.');

  const data = {};
  if (req.body.name !== undefined) data.name = requireString(req.body.name, 'Product name', { max: 150 });
  if (req.body.sku !== undefined) data.sku = requireString(req.body.sku, 'SKU', { max: 60 }).toUpperCase();
  if (req.body.category !== undefined) data.category = optionalString(req.body.category, 'Category', { max: 80 }) || 'Industrial';
  if (req.body.description !== undefined) data.description = optionalString(req.body.description, 'Description');
  const stages = req.body.stages !== undefined ? parseStages(req.body.stages) : null;

  // Product fields and routing are replaced atomically: a failure no longer leaves a product with no stages.
  const updated = await prisma.$transaction(async (tx) => {
    await tx.product.update({ where: { id }, data });
    if (stages) {
      await tx.productStage.deleteMany({ where: { productId: id } });
      await tx.productStage.createMany({ data: stages.map((s) => ({ ...s, productId: id })) });
    }
    return tx.product.findUnique({
      where: { id },
      include: { stages: { orderBy: { sequenceOrder: 'asc' } } }
    });
  });

  await logActivity(req.user.id, 'UPDATE_PRODUCT', 'Product', `Updated product ${updated.name} (${updated.sku})`);
  res.json(updated);
});

// ADMIN only (route-level). Products that already have orders cannot be deleted:
// previously this silently cascaded and wiped the orders, work orders and QA history.
exports.deleteProduct = wrap(async (req, res) => {
  const id = Number(req.params.id);
  const product = await prisma.product.findUnique({
    where: { id },
    include: { _count: { select: { productionOrders: true } } }
  });
  if (!product) throw notFound('Product not found.');
  if (product._count.productionOrders > 0) {
    throw conflict(
      `Cannot delete "${product.name}": it is used by ${product._count.productionOrders} production order(s). ` +
        `Order history must be preserved.`
    );
  }
  await prisma.product.delete({ where: { id } });
  await logActivity(req.user.id, 'DELETE_PRODUCT', 'Product', `Deleted product ${product.name} (${product.sku})`);
  res.json({ message: 'Product deleted successfully.' });
});
