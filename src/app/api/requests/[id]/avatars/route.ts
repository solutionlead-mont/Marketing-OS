import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getSession } from '@/lib/auth';
import { ensureWorkflowSteps } from '@/lib/ai';
import { runMarketResearch } from '@/lib/market-research';
import { applyProfileDefaults, listElements, syncStepContentFromElements, type ElementData } from '@/lib/elements';

type Ctx = { params: Promise<{ id: string }> };

const PROFILE_STEP = 'profile';

/** Liste des avatars hérités (ancien format) de la demande. */
export async function GET(_req: NextRequest, { params }: Ctx) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: 'Non autorisé' }, { status: 401 });
  const { id } = await params;

  const avatars = await prisma.avatar.findMany({
    where: { requestId: id },
    orderBy: { order: 'asc' },
  });
  return NextResponse.json({ avatars });
}

/**
 * Déclenche l'étude de marché (bouton « Démarrer une étude de marché ») :
 * recherche Reddit + analyse IA, puis écrit les fiches avatars (éléments AV-xx)
 * directement dans l'interface. Les éléments sont la source de vérité.
 */
export async function POST(_req: NextRequest, { params }: Ctx) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: 'Non autorisé' }, { status: 401 });
  const { id } = await params;

  const request = await prisma.request.findUnique({
    where: { id },
    include: { services: { orderBy: { order: 'asc' } } },
  });
  if (!request) return NextResponse.json({ error: 'Introuvable' }, { status: 404 });
  if (request.services.length === 0) {
    return NextResponse.json(
      { error: 'Ajoutez au moins un service à la demande avant de démarrer l’étude de marché.' },
      { status: 400 },
    );
  }

  await ensureWorkflowSteps(id);

  const aiRun = await prisma.aiRun.create({
    data: {
      requestId: id,
      agentType: 'market_research',
      status: 'RUNNING',
      input: `Étude de marché — ${request.companyName} (${request.services.length} service(s))`,
      createdById: session.id,
    },
  });

  try {
    const result = await runMarketResearch({
      companyName: request.companyName,
      languages: request.languages,
      websiteUrl: request.websiteUrl,
      facebookUrl: request.facebookUrl,
      instagramUrl: request.instagramUrl,
      socialProofText: request.socialProofText,
      extraContext: request.extraContext,
      services: request.services,
    });

    // Écriture des fiches : remplace les éléments AV précédents.
    await prisma.workflowElement.deleteMany({ where: { requestId: id, stepKey: PROFILE_STEP } });
    const created: { stableId: string; order: number; data: ElementData }[] = [];
    for (const [index, raw] of result.avatars.entries()) {
      const stableId = `AV-${String(index + 1).padStart(2, '0')}`;
      created.push({ stableId, order: index, data: await applyProfileDefaults(id, stableId, raw) });
    }
    if (created.length) {
      await prisma.workflowElement.createMany({
        data: created.map((el) => ({
          requestId: id,
          stepKey: PROFILE_STEP,
          stableId: el.stableId,
          order: el.order,
          data: JSON.stringify(el.data),
          status: 'A_VALIDER', // édition agent → À valider par défaut
          source: 'agent',
        })),
      });
    }

    // Lignes héritées (ancien format) : les données vivent désormais dans les éléments.
    await prisma.avatar.deleteMany({ where: { requestId: id } });

    const step = await prisma.workflowStep.findUnique({
      where: { requestId_stepKey: { requestId: id, stepKey: PROFILE_STEP } },
    });

    let contentUpdated = false;
    if (step && step.status !== 'VALIDATED') {
      await prisma.workflowStep.update({
        where: { id: step.id },
        data: { content: result.content, status: 'GENERATED', humanNotes: null },
      });
      contentUpdated = true;
    }

    // Instantané des éléments (elementsJson) + version de l'étape + cascade
    // si l'étape était déjà validée (les fiches ont changé → suite à revalider).
    const synced = await syncStepContentFromElements(id, PROFILE_STEP, 'agent', session.id);

    await prisma.aiRun.update({
      where: { id: aiRun.id },
      data: {
        status: 'DONE',
        output: `${result.avatars.length} fiche(s) avatar — ${result.sourceHits} verbatim(s) collecté(s) sur ${result.sources.join(', ') || 'aucune source'}\n\n${result.content}${result.debug ? `\n\n--- Réponse brute IA (parsing échoué) ---\n${result.debug}` : ''}`,
      },
    });

    const elements = await listElements(id, PROFILE_STEP);

    return NextResponse.json({
      elements,
      elementCount: result.avatars.length,
      contentUpdated,
      invalidated: synced.invalidated,
      sourceHits: result.sourceHits,
      sources: result.sources,
      notes: result.notes,
      queries: result.queries,
      warning: result.warning,
    });
  } catch (error: any) {
    await prisma.aiRun.update({
      where: { id: aiRun.id },
      data: { status: 'ERROR', error: error?.message || 'Erreur étude de marché' },
    });
    return NextResponse.json({ error: error?.message || 'Erreur étude de marché' }, { status: 500 });
  }
}
