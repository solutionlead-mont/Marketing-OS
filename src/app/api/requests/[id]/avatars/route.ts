import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getSession } from '@/lib/auth';
import { ensureWorkflowSteps } from '@/lib/ai';
import { runMarketResearch } from '@/lib/market-research';
import type { AvatarDraft } from '@/lib/avatars';

type Ctx = { params: Promise<{ id: string }> };

const PROFILE_STEP = 'profile';
const MAX_AVATARS = 8;

function str(value: unknown, max = 1000): string {
  return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '';
}

function multiline(value: unknown, max = 4000): string {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

/** Liste des avatars de la demande. */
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
 * recherche Reddit + analyse IA, puis écrit les avatars directement dans l'interface.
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

    // Écriture des avatars : remplace la liste précédente.
    await prisma.avatar.deleteMany({ where: { requestId: id } });
    if (result.avatars.length) {
      await prisma.avatar.createMany({
        data: result.avatars.map((a: AvatarDraft, index: number) => ({
          requestId: id,
          order: index + 1,
          name: a.name,
          demographics: a.demographics || null,
          problem: a.problem,
          situation: a.situation,
          psychology: a.psychology,
          targetService: a.targetService || null,
          verbatims: a.verbatims.length ? JSON.stringify(a.verbatims) : null,
        })),
      });
    }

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

    await prisma.aiRun.update({
      where: { id: aiRun.id },
      data: {
        status: 'DONE',
        output: `${result.avatars.length} avatar(s) — ${result.sourceHits} verbatim(s) collecté(s) sur ${result.sources.join(', ') || 'aucune source'}\n\n${result.content}${result.debug ? `\n\n--- Réponse brute IA (parsing échoué) ---\n${result.debug}` : ''}`,
      },
    });

    const avatars = await prisma.avatar.findMany({ where: { requestId: id }, orderBy: { order: 'asc' } });

    return NextResponse.json({
      avatars,
      contentUpdated,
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

/**
 * Enregistre les avatars modifiés manuellement dans l'interface
 * (ajout, édition, réordonnancement, suppression).
 */
export async function PUT(req: NextRequest, { params }: Ctx) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: 'Non autorisé' }, { status: 401 });
  const { id } = await params;

  const body = await req.json().catch(() => null);
  const list = Array.isArray(body?.avatars) ? body.avatars : null;
  if (!list) return NextResponse.json({ error: 'Données invalides' }, { status: 400 });
  if (list.length > MAX_AVATARS) {
    return NextResponse.json({ error: `Maximum ${MAX_AVATARS} avatars.` }, { status: 400 });
  }

  const request = await prisma.request.findUnique({ where: { id }, select: { id: true } });
  if (!request) return NextResponse.json({ error: 'Introuvable' }, { status: 404 });

  type Row = {
    id?: string;
    name: string;
    demographics: string;
    problem: string;
    situation: string;
    psychology: string;
    targetService: string;
    verbatims: string | null;
  };

  const rows: Row[] = [];
  for (const item of list) {
    const name = str(item?.name, 80);
    const problem = multiline(item?.problem, 700);
    if (!name || !problem) {
      return NextResponse.json(
        { error: 'Chaque avatar doit avoir un nom et un problème spécifique.' },
        { status: 400 },
      );
    }
    rows.push({
      id: typeof item?.id === 'string' && item.id ? item.id : undefined,
      name,
      demographics: str(item?.demographics, 400),
      problem,
      situation: multiline(item?.situation, 900),
      psychology: multiline(item?.psychology, 900),
      targetService: str(item?.targetService, 300),
      verbatims:
        Array.isArray(item?.verbatims) && item.verbatims.length
          ? JSON.stringify(
              item.verbatims
                .map((v: any) => ({
                  text: str(v?.text, 500),
                  source: str(v?.source, 160) || 'Reddit',
                  url: typeof v?.url === 'string' && v.url.startsWith('http') ? v.url : undefined,
                }))
                .filter((v: { text: string }) => v.text),
            )
          : null,
    });
  }

  const existing = await prisma.avatar.findMany({
    where: { requestId: id },
    select: { id: true },
  });
  const existingIds = new Set(existing.map((e) => e.id));
  const keptIds = rows.map((r) => r.id).filter((v): v is string => !!v && existingIds.has(v));

  // Supprime les avatars retirés de la liste.
  await prisma.avatar.deleteMany({
    where: { requestId: id, id: { notIn: keptIds } },
  });

  for (const [index, row] of rows.entries()) {
    const data = {
      order: index + 1,
      name: row.name,
      demographics: row.demographics || null,
      problem: row.problem,
      situation: row.situation,
      psychology: row.psychology,
      targetService: row.targetService || null,
      verbatims: row.verbatims,
    };
    if (row.id && existingIds.has(row.id)) {
      await prisma.avatar.update({ where: { id: row.id }, data });
    } else {
      await prisma.avatar.create({ data: { ...data, requestId: id } });
    }
  }

  const avatars = await prisma.avatar.findMany({ where: { requestId: id }, orderBy: { order: 'asc' } });
  return NextResponse.json({ avatars });
}
