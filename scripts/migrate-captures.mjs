// Migration : architectures de capture générées sous l'ancien protocole →
// réinitialisation propre pour « Architecte des captures » (une architecture
// par offre validée, CA-xxx / OF-xxx / O-xx, textes par langue, VSL 10 étapes).
// Les anciennes versions restent consultables/restaurables dans StepVersion.
// Idempotent : ne touche que les demandes dont les captures n'ont pas `codeArchitecture`.
//
// Usage : node scripts/migrate-captures.mjs

import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

async function main() {
  const requests = await prisma.request.findMany({ orderBy: { createdAt: 'asc' } });
  let migrated = 0;

  for (const request of requests) {
    const elements = await prisma.workflowElement.findMany({
      where: { requestId: request.id, stepKey: 'captures' },
      orderBy: { order: 'asc' },
    });
    const old = elements.filter((el) => {
      try {
        const d = JSON.parse(el.data || '{}');
        return !d.codeArchitecture;
      } catch {
        return true;
      }
    });
    if (!old.length) {
      if (elements.length) console.log(`- ${request.companyName} : déjà au nouveau protocole (${elements.length} architecture(s)), ignoré.`);
      continue;
    }

    await prisma.$transaction(async (tx) => {
      const step = await tx.workflowStep.findUnique({
        where: { requestId_stepKey: { requestId: request.id, stepKey: 'captures' } },
      });
      if (step && step.content) {
        const last = await tx.stepVersion.findFirst({
          where: { requestId: request.id, stepKey: 'captures' },
          orderBy: { version: 'desc' },
        });
        const unchanged =
          last &&
          last.content === step.content &&
          last.elementsJson === step.elementsJson &&
          last.studyJson === null &&
          last.humanNotes === step.humanNotes;
        if (!unchanged) {
          await tx.stepVersion.create({
            data: {
              requestId: request.id,
              stepKey: 'captures',
              version: (last?.version || 0) + 1,
              content: step.content,
              imagesJson: step.imagesJson,
              elementsJson: step.elementsJson,
              humanNotes: step.humanNotes,
              source: 'manual',
            },
          });
        }
      }
      await tx.workflowElement.deleteMany({ where: { requestId: request.id, stepKey: 'captures' } });
      await tx.captureStudyState.deleteMany({ where: { requestId: request.id } });
      if (step) {
        await tx.workflowStep.update({
          where: { id: step.id },
          data: { content: '', elementsJson: null, status: 'PENDING', validatedAt: null },
        });
      }
    });

    migrated++;
    console.log(`✓ ${request.companyName} : ${old.length} ancienne(s) architecture(s) archivée(s) en version ; étape remise à « À générer ».`);
  }

  if (!migrated) console.log('Aucune migration nécessaire.');
  else console.log(`Migration terminée : ${migrated} demande(s).`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
