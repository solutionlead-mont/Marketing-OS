import { PrismaClient } from '@prisma/client';
const prisma = new PrismaClient();
const ID = process.argv[2] || 'cmy1tc59l0001w3um7nhyni88';
const els = await prisma.workflowElement.findMany({ where: { requestId: ID, stepKey: 'offres' }, orderBy: { order: 'asc' } });
for (const el of els) {
  const d = JSON.parse(el.data);
  for (const [lang, val] of Object.entries(d.messageGlobalParLangue || {})) {
    const txt = typeof val === 'string' ? val : val?.messageGlobal || '';
    console.log(el.stableId, lang, 'MG words:', txt.trim().split(/\s+/).length, 'chars:', txt.length);
  }
  console.log(el.stableId, 'benefices:', (d.benefices || []).map((b) => `${String(b).trim().split(/\s+/).length}m`));
}
await prisma.$disconnect();
