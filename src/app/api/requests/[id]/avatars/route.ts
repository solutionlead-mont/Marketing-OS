import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getSession } from '@/lib/auth';
import { ensureWorkflowSteps } from '@/lib/ai';
import { buildAvatarsFromProblems, runMarketResearch, type EvidenceRow, type ProblemRow } from '@/lib/market-research';
import { applyProfileDefaults, listElements, syncStepContentFromElements, type ElementData } from '@/lib/elements';
import { createStepVersion } from '@/lib/versions';

type Ctx = { params: Promise<{ id: string }> };

const PROFILE_STEP = 'profile';

function parseJson<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

/** Liste des avatars hérités (ancien format) + état de l'étude phases 1-4. */
export async function GET(_req: NextRequest, { params }: Ctx) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: 'Non autorisé' }, { status: 401 });
  const { id } = await params;

  const [avatars, state] = await Promise.all([
    prisma.avatar.findMany({ where: { requestId: id }, orderBy: { order: 'asc' } }),
    prisma.researchState.findUnique({ where: { requestId: id } }),
  ]);

  const research = state
    ? {
        report: state.report,
        problems: parseJson<ProblemRow[]>(state.problemsJson, []),
        evidence: parseJson<EvidenceRow[]>(state.evidenceJson, []),
        keywords: parseJson<string[]>(state.keywordsJson, []),
        sources: parseJson<string[]>(state.sourcesJson, []),
        notes: parseJson<string[]>(state.notesJson, []),
        queries: parseJson<string[]>(state.queriesJson, []),
        sourceHits: state.sourceHits,
        warning: state.warning,
        updatedAt: state.updatedAt,
      }
    : null;

  return NextResponse.json({ avatars, research });
}

/**
 * Étape « Services & avatars » — protocole en 6 phases :
 * - mode "research" (défaut) : phases 1-4 → rapport + problèmes scorés + preuves.
 *   ARRÊT OBLIGATOIRE : AUCUN avatar n'est créé avant la sélection humaine.
 * - mode "avatars" : phases 5-6 → construction des fiches AV-xx pour les
 *   problèmes retenus, dans les langues ciblées, puis vérification/validation.
 */
export async function POST(req: NextRequest, { params }: Ctx) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: 'Non autorisé' }, { status: 401 });
  const { id } = await params;
  const body = await req.json().catch(() => ({}));
  const mode = body?.mode === 'avatars' ? 'avatars' : 'research';

  const request = await prisma.request.findUnique({
    where: { id },
    include: { services: { orderBy: { order: 'asc' } } },
  });
  if (!request) return NextResponse.json({ error: 'Introuvable' }, { status: 404 });
  if (request.services.length === 0) {
    return NextResponse.json(
      { error: 'Ajoutez au moins un service à la demande avant de démarrer l’étude client.' },
      { status: 400 },
    );
  }

  await ensureWorkflowSteps(id);
  const step = await prisma.workflowStep.findUnique({
    where: { requestId_stepKey: { requestId: id, stepKey: PROFILE_STEP } },
  });

  const aiRun = await prisma.aiRun.create({
    data: {
      requestId: id,
      agentType: mode === 'avatars' ? 'avatar_build' : 'market_research',
      status: 'RUNNING',
      input:
        mode === 'avatars'
          ? `Construction des avatars — problèmes retenus : ${Array.isArray(body?.selected) ? body.selected.join(', ') : ''}`
          : `Étude client (phases 1-4) — ${request.companyName} (${request.services.length} service(s))`,
      createdById: session.id,
    },
  });

  try {
    /* ---------- PHASES 1-4 : rapport + problèmes scorés (arrêt obligatoire) ---------- */
    if (mode === 'research') {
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

      await prisma.researchState.upsert({
        where: { requestId: id },
        create: {
          requestId: id,
          report: result.content,
          problemsJson: JSON.stringify(result.problems),
          evidenceJson: JSON.stringify(result.evidence),
          keywordsJson: JSON.stringify(result.keywords),
          sourcesJson: JSON.stringify(result.sources),
          notesJson: JSON.stringify(result.notes),
          queriesJson: JSON.stringify(result.queries),
          sourceHits: result.sourceHits,
          warning: result.warning,
        },
        update: {
          report: result.content,
          problemsJson: JSON.stringify(result.problems),
          evidenceJson: JSON.stringify(result.evidence),
          keywordsJson: JSON.stringify(result.keywords),
          sourcesJson: JSON.stringify(result.sources),
          notesJson: JSON.stringify(result.notes),
          queriesJson: JSON.stringify(result.queries),
          sourceHits: result.sourceHits,
          warning: result.warning,
        },
      });

      // L'étape validée n'est pas écrasée : seul l'état de recherche (ResearchState)
      // évolue jusqu'à la construction des avatars (phases 5-6).
      let contentUpdated = false;
      if (step && step.status !== 'VALIDATED') {
        const updated = await prisma.workflowStep.update({
          where: { id: step.id },
          data: {
            content: result.content,
            status: step.status === 'PENDING' ? 'GENERATED' : step.status,
            humanNotes: null,
          },
        });
        contentUpdated = true;
        await createStepVersion(id, PROFILE_STEP, updated, 'agent', session.id);
      }

      await prisma.aiRun.update({
        where: { id: aiRun.id },
        data: {
          status: 'DONE',
          output:
            `Phases 1-4 — ${result.problems.length} problème(s) scoré(s), ${result.evidence.length} preuve(s) P-xx, ${result.sourceHits} verbatim(s) sur ${result.sources.join(', ') || 'aucune source'}.\n\nARRÊT OBLIGATOIRE : aucun avatar créé avant sélection humaine.\n\n${result.content}${result.debug ? `\n\n--- Réponse brute IA (parsing échoué) ---\n${result.debug}` : ''}`,
        },
      });

      return NextResponse.json({
        mode: 'research',
        content: result.content,
        contentUpdated,
        problems: result.problems,
        evidence: result.evidence,
        keywords: result.keywords,
        sources: result.sources,
        notes: result.notes,
        queries: result.queries,
        sourceHits: result.sourceHits,
        warning: result.warning,
        debug: result.debug,
        invalidated: [],
      });
    }

    /* ---------- PHASES 5-6 : avatars après sélection humaine ---------- */
    const state = await prisma.researchState.findUnique({ where: { requestId: id } });
    if (!state) {
      await prisma.aiRun.update({
        where: { id: aiRun.id },
        data: { status: 'ERROR', error: 'Étude client (phases 1-4) absente' },
      });
      return NextResponse.json(
        { error: 'Lancez d’abord l’étude client (phases 1-4) avant de construire les avatars.' },
        { status: 400 },
      );
    }
    const selected = Array.isArray(body?.selected)
      ? body.selected.map((v: unknown) => String(v).trim()).filter(Boolean)
      : [];
    if (!selected.length) {
      await prisma.aiRun.update({
        where: { id: aiRun.id },
        data: { status: 'ERROR', error: 'Aucun problème retenu' },
      });
      return NextResponse.json({ error: 'Sélectionnez au moins un problème à garder.' }, { status: 400 });
    }

    const result = await buildAvatarsFromProblems(
      {
        companyName: request.companyName,
        languages: request.languages,
        websiteUrl: request.websiteUrl,
        facebookUrl: request.facebookUrl,
        instagramUrl: request.instagramUrl,
        socialProofText: request.socialProofText,
        extraContext: request.extraContext,
        services: request.services,
      },
      state.report,
      parseJson<ProblemRow[]>(state.problemsJson, []),
      selected,
      parseJson<EvidenceRow[]>(state.evidenceJson, []),
    );

    if (!result.avatars.length) {
      await prisma.aiRun.update({
        where: { id: aiRun.id },
        data: { status: 'ERROR', error: result.warning || 'Aucune fiche avatar construite.' },
      });
      return NextResponse.json({ error: result.warning || 'Aucune fiche avatar construite.', debug: result.debug }, { status: 400 });
    }

    // Remplacement des fiches AV : IDs stables AV-01… attribués par le serveur.
    await prisma.workflowElement.deleteMany({ where: { requestId: id, stepKey: PROFILE_STEP } });
    const created: { stableId: string; order: number; data: ElementData }[] = [];
    for (const [index, raw] of result.avatars.entries()) {
      const stableId = `AV-${String(index + 1).padStart(2, '0')}`;
      created.push({ stableId, order: index, data: await applyProfileDefaults(id, stableId, raw) });
    }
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

    // Lignes héritées (ancien format) : les données vivent désormais dans les éléments.
    await prisma.avatar.deleteMany({ where: { requestId: id } });

    let contentUpdated = false;
    if (step && step.status !== 'VALIDATED' && result.content) {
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
        output:
          `Phases 5-6 — ${created.length} fiche(s) avatar construite(s) pour ${selected.length} problème(s) retenu(s).\n` +
          `Vérification : ${result.verification}\nRecommandation : ${result.recommendedAvatar}\n\n${result.content}${result.debug ? `\n\n--- Réponse brute IA (parsing échoué) ---\n${result.debug}` : ''}`,
      },
    });

    const elements = await listElements(id, PROFILE_STEP);

    return NextResponse.json({
      mode: 'avatars',
      elements,
      elementCount: created.length,
      contentUpdated,
      verification: result.verification,
      recommendedAvatar: result.recommendedAvatar,
      invalidated: synced.invalidated,
      warning: result.warning,
      debug: result.debug,
    });
  } catch (error: any) {
    await prisma.aiRun.update({
      where: { id: aiRun.id },
      data: { status: 'ERROR', error: error?.message || 'Erreur étude de marché' },
    });
    return NextResponse.json({ error: error?.message || 'Erreur étude de marché' }, { status: 500 });
  }
}
