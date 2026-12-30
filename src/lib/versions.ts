import { prisma } from '@/lib/prisma';
import { listElements, renderElementsMarkdown, type StructuredStepKey } from '@/lib/elements';

export type VersionSource = 'auto' | 'manual' | 'generate' | 'restore' | 'agent';

export type StepSnapshot = {
  content: string | null;
  imagesJson: string | null;
  elementsJson: string | null;
  studyJson?: string | null;
  humanNotes: string | null;
};

/**
 * Crée une version de l'étape si le contenu a changé depuis la dernière version.
 * Chaque sauvegarde (auto, manuelle, génération, restauration) doit passer par ici.
 */
export async function createStepVersion(
  requestId: string,
  stepKey: string,
  step: StepSnapshot,
  source: VersionSource,
  createdById?: string,
) {
  const last = await prisma.stepVersion.findFirst({
    where: { requestId, stepKey },
    orderBy: { version: 'desc' },
  });

  const unchanged =
    last &&
    last.content === step.content &&
    last.imagesJson === step.imagesJson &&
    last.elementsJson === step.elementsJson &&
    (last as any).studyJson === (step.studyJson ?? null) &&
    last.humanNotes === step.humanNotes;
  if (unchanged) return null;

  return prisma.stepVersion.create({
    data: {
      requestId,
      stepKey,
      version: (last?.version || 0) + 1,
      content: step.content,
      imagesJson: step.imagesJson,
      elementsJson: step.elementsJson,
      studyJson: step.studyJson ?? null,
      humanNotes: step.humanNotes,
      source,
      createdById,
    },
  });
}

/**
 * Invalidations en cascade : si une étape déjà validée est modifiée, toutes les
 * étapes suivantes qui étaient validées repassent en « À vérifier » (GENERATED).
 * Retourne la liste des étapes touchées pour afficher l'avertissement.
 */
export async function cascadeInvalidation(requestId: string, currentStepOrder: number) {
  const affected = await prisma.workflowStep.findMany({
    where: {
      requestId,
      stepOrder: { gt: currentStepOrder },
      status: 'VALIDATED',
    },
    orderBy: { stepOrder: 'asc' },
  });

  if (!affected.length) return [];

  await prisma.workflowStep.updateMany({
    where: { id: { in: affected.map((s) => s.id) } },
    data: { status: 'GENERATED', validatedAt: null },
  });

  return affected.map((s) => ({ stepKey: s.stepKey, title: s.title, stepOrder: s.stepOrder }));
}

/** Restaure une version d'étape (contenu + éléments) et crée une version « restore ». */
export async function restoreStepVersion(
  requestId: string,
  stepKey: string,
  versionId: string,
  createdById?: string,
) {
  const version = await prisma.stepVersion.findFirst({
    where: { id: versionId, requestId, stepKey },
  });
  if (!version) return null;

  const step = await prisma.workflowStep.findUnique({
    where: { requestId_stepKey: { requestId, stepKey } },
  });
  if (!step) return null;

  // Étapes structurées : les éléments sont la source de vérité — on restaure
  // l'instantané (IDs stables, données, statuts, entrées précédentes) stocké
  // dans la version, pour un retour en arrière réellement fidèle.
  let elementsRestored = false;
  if (version.elementsJson) {
    try {
      const parsed = JSON.parse(version.elementsJson);
      if (
        Array.isArray(parsed) &&
        parsed.length &&
        parsed.every((e: any) => e && typeof e.stableId === 'string' && e.data && typeof e.data === 'object')
      ) {
        await prisma.workflowElement.deleteMany({ where: { requestId, stepKey } });
        await prisma.workflowElement.createMany({
          data: parsed.map((e: any, i: number) => ({
            requestId,
            stepKey,
            stableId: String(e.stableId),
            order: typeof e.order === 'number' ? e.order : i,
            data: JSON.stringify(e.data),
            previousData: e.previousData ? JSON.stringify(e.previousData) : null,
            proposedData: e.proposedData ? JSON.stringify(e.proposedData) : null,
            humanModified: e.humanModified ? JSON.stringify(e.humanModified) : null,
            status: e.status === 'VALIDATED' ? 'VALIDATED' : 'A_VALIDER',
            source: String(e.source || 'agent'),
          })),
        });
        elementsRestored = true;
      }
    } catch {
      // Instantané non exploitable : on restaure le contenu seul.
    }
  }

  // Étude concurrentielle restaurée (étape Offres) : source de vérité pour le plan,
  // les PUB-xx, les conclusions, le contrôle final et les livrables.
  let studyJson: string | null = (version as any).studyJson ?? null;
  if (stepKey === 'offres' && studyJson) {
    try {
      const s = JSON.parse(studyJson);
      await prisma.offerStudyState.upsert({
        where: { requestId },
        create: {
          requestId,
          ton: s.ton === 'Tutoiement' ? 'Tutoiement' : 'Vouvoiement',
          inputSignature: String(s.inputSignature || ''),
          planJson: JSON.stringify(s.plan || []),
          adsJson: JSON.stringify(s.ads || []),
          conclusionsJson: JSON.stringify(s.conclusions || null),
          questionsJson: JSON.stringify(s.questions || []),
          controleJson: JSON.stringify(s.controleFinal || {}),
          recommandationJson: JSON.stringify(s.recommandation || {}),
          avertissementsJson: JSON.stringify(s.avertissements || []),
          studyStatus: String(s.studyStatus || 'NON_REALISEE'),
        },
        update: {
          ton: s.ton === 'Tutoiement' ? 'Tutoiement' : 'Vouvoiement',
          inputSignature: String(s.inputSignature || ''),
          planJson: JSON.stringify(s.plan || []),
          adsJson: JSON.stringify(s.ads || []),
          conclusionsJson: JSON.stringify(s.conclusions || null),
          questionsJson: JSON.stringify(s.questions || []),
          controleJson: JSON.stringify(s.controleFinal || {}),
          recommandationJson: JSON.stringify(s.recommandation || {}),
          avertissementsJson: JSON.stringify(s.avertissements || []),
          studyStatus: String(s.studyStatus || 'NON_REALISEE'),
        },
      });
    } catch {
      studyJson = null;
    }
  }

  // État de l'étude des captures restauré (signatures des offres, avertissement).
  if (stepKey === 'captures' && studyJson) {
    try {
      const s = JSON.parse(studyJson);
      await prisma.captureStudyState.upsert({
        where: { requestId },
        create: {
          requestId,
          inputSignature: String(s.inputSignature || ''),
          offerSignatures: JSON.stringify(s.offerSignatures || {}),
          controleJson: JSON.stringify(s.controleFinal || {}),
          warning: s.warning ? String(s.warning) : null,
        },
        update: {
          inputSignature: String(s.inputSignature || ''),
          offerSignatures: JSON.stringify(s.offerSignatures || {}),
          controleJson: JSON.stringify(s.controleFinal || {}),
          warning: s.warning ? String(s.warning) : null,
        },
      });
    } catch {
      studyJson = null;
    }
  }

  // État de l'étude des rédactions restauré (signatures des couples, contrôle
  // final 10 questions, compteurs de variantes H/B/C, avertissement).
  if (stepKey === 'redactions' && studyJson) {
    try {
      const s = JSON.parse(studyJson);
      await prisma.redactionStudyState.upsert({
        where: { requestId },
        create: {
          requestId,
          inputSignature: String(s.inputSignature || ''),
          pairSignatures: JSON.stringify(s.pairSignatures || {}),
          variantCounters: JSON.stringify(s.variantCounters || {}),
          controleJson: JSON.stringify(s.controleFinal || {}),
          warning: s.warning ? String(s.warning) : null,
        },
        update: {
          inputSignature: String(s.inputSignature || ''),
          pairSignatures: JSON.stringify(s.pairSignatures || {}),
          variantCounters: JSON.stringify(s.variantCounters || {}),
          controleJson: JSON.stringify(s.controleFinal || {}),
          warning: s.warning ? String(s.warning) : null,
        },
      });
    } catch {
      studyJson = null;
    }
  }

  // Éléments restaurés : le contenu est re-dérivé des éléments (cohérence garantie,
  // même si la version provient d'une sauvegarde manuelle au contenu obsolète).
  // Exceptions « profile », « offres », « captures » et « redactions » : le contenu
  // de la version inclut l'étude associée et reste la référence.
  let content = version.content;
  if (elementsRestored && stepKey !== 'profile' && stepKey !== 'offres' && stepKey !== 'captures' && stepKey !== 'redactions') {
    try {
      const els = await listElements(requestId, stepKey as StructuredStepKey);
      if (els.length) content = renderElementsMarkdown(stepKey as StructuredStepKey, els);
    } catch {
      /* repli : contenu de la version */
    }
  }

  const updated = await prisma.workflowStep.update({
    where: { id: step.id },
    data: {
      content,
      imagesJson: version.imagesJson,
      elementsJson: version.elementsJson,
      humanNotes: version.humanNotes,
    },
  });

  await createStepVersion(
    requestId,
    stepKey,
    {
      content: updated.content,
      imagesJson: updated.imagesJson,
      elementsJson: updated.elementsJson,
      studyJson,
      humanNotes: updated.humanNotes,
    },
    'restore',
    createdById,
  );

  // Restaurer modifie potentiellement une étape validée → cascade.
  const invalidated =
    step.status === 'VALIDATED'
      ? await cascadeInvalidation(requestId, step.stepOrder)
      : [];

  return { step: updated, invalidated };
}
