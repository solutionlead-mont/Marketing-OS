import { PrismaClient } from '@prisma/client';
const p = new PrismaClient();
const ID = process.argv[2] || 'cmy1tc59l0001w3um7nhyni88';
const r = await p.workflowElement.findMany({ where: { stepKey: 'profile', requestId: ID }, orderBy: { order: 'asc' } });
const a1 = JSON.parse(r[0].data);
const a3 = JSON.parse(r[2].data);
for (const k of Object.keys(a1)) {
  if (JSON.stringify(a1[k]) !== JSON.stringify(a3[k])) console.log(k, '\n  FR:', JSON.stringify(a1[k]).slice(0, 220), '\n  EN:', JSON.stringify(a3[k]).slice(0, 220));
}
await p.$disconnect();
