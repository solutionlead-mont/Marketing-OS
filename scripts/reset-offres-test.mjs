// Remet l'étape OFFRES d'une demande de test à « À générer » (les anciennes
// versions restent conservées dans StepVersion). Usage : node scripts/reset-offres-test.mjs [requestId]
import { PrismaClient } from '@prisma/client';
const prisma = new PrismaClient();
const ID = process.argv[2] || 'cmy1tc59l0001w3um7nhyni88';
await prisma.workflowElement.deleteMany({ where: { requestId: ID, stepKey: 'offres' } });
await prisma.offerStudyState.deleteMany({ where: { requestId: ID } });
// Sécurité : le panneau contrôle final peut avoir été rempli par l'UI pendant les tests.
await prisma.offerStudyState.create({
  data: { requestId: ID, inputSignature: '', controleJson: '{}' },
});
await prisma.workflowStep.updateMany({
  where: { requestId: ID, stepKey: 'offres' },
  data: { content: '', elementsJson: null, status: 'PENDING', validatedAt: null },
});
console.log(`✓ ${ID} : étape OFFRES réinitialisée (versions conservées).`);
await prisma.$disconnect();
