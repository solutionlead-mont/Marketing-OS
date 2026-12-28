import { PrismaClient } from '@prisma/client';
const p = new PrismaClient();
const ID = process.argv[2] || 'cmy1tc59l0001w3um7nhyni88';
const row = await p.offerStudyState.findUnique({ where: { requestId: ID } });
console.log('controleJson:', row?.controleJson, 'ton:', row?.ton, 'studyStatus:', row?.studyStatus, 'ads:', row?.adsJson?.length);
await p.$disconnect();
