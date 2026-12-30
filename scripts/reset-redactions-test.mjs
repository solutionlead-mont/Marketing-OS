// Remet l'étape RÉDACTIONS d'une demande de test à « À générer » (les anciennes
// versions restent conservées dans StepVersion). Usage : node scripts/reset-redactions-test.mjs [requestId]
import { PrismaClient } from '@prisma/client';
const prisma = new PrismaClient();
const ID = process.argv[2] || 'cmy1tc59l0001w3um7nhyni88';
await prisma.workflowElement.deleteMany({ where: { requestId: ID, stepKey: 'redactions' } });
await prisma.redactionStudyState.deleteMany({ where: { requestId: ID } });
await prisma.workflowStep.updateMany({
  where: { requestId: ID, stepKey: 'redactions' },
  data: { content: '', elementsJson: null, status: 'PENDING', validatedAt: null },
});
console.log(`✓ ${ID} : étape RÉDACTIONS réinitialisée (versions conservées).`);
await prisma.$disconnect();
