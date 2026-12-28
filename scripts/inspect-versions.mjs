import { PrismaClient } from '@prisma/client';
const p = new PrismaClient();
const ID = process.argv[2] || 'cmy1tc59l0001w3um7nhyni88';
const vs = await p.stepVersion.findMany({ where: { requestId: ID, stepKey: 'offres' }, orderBy: { version: 'asc' }, take: 40 });
for (const v of vs) {
  const s = v.studyJson ? JSON.parse(v.studyJson) : null;
  console.log(v.version, v.source, 'study=', !!s, 'ctrl=', s ? JSON.stringify(s.controleFinal) : '', 'ads=', s?.ads?.length, 'ton=', s?.ton, 'contentLen=', v.content?.length);
}
await p.$disconnect();
