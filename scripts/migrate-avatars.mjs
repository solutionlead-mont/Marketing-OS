// Migration : avatars hérités (table « Avatar », ancien format) → fiches structurées
// (WorkflowElement, stepKey 'profile', IDs stables AV-01, AV-02…).
// Idempotent : ignore les demandes qui ont déjà des fiches AV.
//
// Usage : node scripts/migrate-avatars.mjs
//
// Meilleur mapping possible, rien n'est perdu :
//   name + demographics → description      problem            → probleme
//   verbatims (tous)    → problemeFormule  situation          → histoire
//   psychology          → prejuges         targetService      → serviceCible (ou S-xx par défaut)
// Les champs non couverts (langue, conscience, hésitations…) restent vides :
// ils se complètent ou se régénèrent fiche par fiche dans l'interface.

import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

function pad2(n) {
  return String(n).padStart(2, '0');
}

function defaultLangue(languages) {
  const l = String(languages || '').toUpperCase();
  return l.includes('EN') && !l.includes('FR') ? 'Anglais' : 'Français';
}

async function main() {
  const requests = await prisma.request.findMany({
    include: {
      avatars: { orderBy: { order: 'asc' } },
      services: { orderBy: { order: 'asc' } },
    },
    orderBy: { createdAt: 'asc' },
  });

  let migrated = 0;
  for (const request of requests) {
    if (!request.avatars.length) continue;

    const existing = await prisma.workflowElement.count({
      where: { requestId: request.id, stepKey: 'profile' },
    });
    if (existing > 0) {
      console.log(`- ${request.companyName} : déjà migré (${existing} fiche(s)), ignoré.`);
      continue;
    }

    const serviceCount = request.services.length;
    const fiches = [];

    for (const [index, avatar] of request.avatars.entries()) {
      const stableId = `AV-${pad2(index + 1)}`;

      let verbatims = [];
      try {
        verbatims = avatar.verbatims ? JSON.parse(avatar.verbatims) : [];
      } catch {
        verbatims = [];
      }
      const quotes = verbatims
        .filter((v) => v && v.text)
        .map((v) => `« ${v.text} »${v.source ? ` — ${v.source}` : ''}`);

      const data = {};
      const description = [avatar.name, avatar.demographics].filter(Boolean).join(' — ');
      if (description) data.description = description;
      if (avatar.problem) data.probleme = avatar.problem;
      if (quotes.length) data.problemeFormule = quotes.join('\n');
      if (avatar.situation) data.histoire = avatar.situation;
      if (avatar.psychology) data.prejuges = avatar.psychology;

      data.langue = defaultLangue(request.languages);

      // Service ciblé : conservé s'il est déjà au format S-xx, sinon défaut
      // = numéro de l'élément (AV-03 → S-03), recadré au nombre de services.
      const target = String(avatar.targetService || '').trim();
      if (/^S-\d{1,2}$/i.test(target)) {
        data.serviceCible = `S-${pad2(parseInt(target.slice(2), 10))}`;
      } else {
        const n = Math.max(1, Math.min(index + 1, Math.max(serviceCount, 1)));
        data.serviceCible = `S-${pad2(n)}`;
      }

      fiches.push({ stableId, order: index, data });
    }

    await prisma.$transaction(async (tx) => {
      await tx.workflowElement.createMany({
        data: fiches.map((f) => ({
          requestId: request.id,
          stepKey: 'profile',
          stableId: f.stableId,
          order: f.order,
          data: JSON.stringify(f.data),
          status: 'A_VALIDER',
          source: 'human',
        })),
      });

      // Instantané des éléments sur l'étape + version de migration (consultable/restaurable).
      const step = await tx.workflowStep.findUnique({
        where: { requestId_stepKey: { requestId: request.id, stepKey: 'profile' } },
      });
      if (step) {
        const elementsJson = JSON.stringify(
          fiches.map((f) => ({
            stableId: f.stableId,
            order: f.order,
            data: f.data,
            status: 'A_VALIDER',
            source: 'human',
            previousData: null,
          })),
        );
        const updated = await tx.workflowStep.update({
          where: { id: step.id },
          data: { elementsJson },
        });
        const last = await tx.stepVersion.findFirst({
          where: { requestId: request.id, stepKey: 'profile' },
          orderBy: { version: 'desc' },
        });
        const unchanged =
          last &&
          last.content === updated.content &&
          last.imagesJson === updated.imagesJson &&
          last.elementsJson === updated.elementsJson &&
          last.humanNotes === updated.humanNotes;
        if (!unchanged) {
          await tx.stepVersion.create({
            data: {
              requestId: request.id,
              stepKey: 'profile',
              version: (last?.version || 0) + 1,
              content: updated.content,
              imagesJson: updated.imagesJson,
              elementsJson: updated.elementsJson,
              humanNotes: updated.humanNotes,
              source: 'manual',
            },
          });
        }
      }

      // Les données vivent désormais dans les éléments : la table héritée est vidée.
      await tx.avatar.deleteMany({ where: { requestId: request.id } });
    });

    migrated++;
    console.log(`✓ ${request.companyName} : ${fiches.length} fiche(s) migrée(s) (AV-01…AV-${pad2(fiches.length)}).`);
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
