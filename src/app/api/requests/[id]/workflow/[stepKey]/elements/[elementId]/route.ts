import { NextRequest, NextResponse } from 'next/server';
import { getSession } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import {
  ELEMENT_CONFIGS,
  ElementStepKey,
  applyProfileDefaults,
  isFieldVisible,
  hasElements,
  listElements,
  syncStepContentFromElements,
} from '@/lib/elements';

type Ctx = { params: Promise<{ id: string; stepKey: string; elementId: string }> };

function cleanData(stepKey: ElementStepKey, raw: Record<string, unknown>): Record<string, unknown> {
  const cfg = ELEMENT_CONFIGS[stepKey];
  const cleaned: Record<string, unknown> = {};
  for (const f of cfg.fields) {
    const value = raw[f.key];
    if (value === undefined || value === null || value === '') continue;
    cleaned[f.key] = f.type === 'list'
      ? (Array.isArray(value) ? value : String(value).split(/[,;]+/)).map((v) => String(v).trim()).filter(Boolean)
      : String(value).trim();
  }
  for (const f of cfg.fields) {
    if (f.visibleWhen && !isFieldVisible(f, cleaned)) delete cleaned[f.key];
  }
  return cleaned;
}

/**
 * PATCH — modification humaine d'un élément.
 * L'entrée actuelle devient « Entrée précédente », statut → Validé.
 */
export async function PATCH(req: NextRequest, { params }: Ctx) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: 'Non autorisé' }, { status: 401 });

  const { id, stepKey, elementId } = await params;
  if (!hasElements(stepKey)) return NextResponse.json({ error: 'Étape sans éléments' }, { status: 400 });

  const element = await prisma.workflowElement.findFirst({ where: { id: elementId, requestId: id, stepKey } });
  if (!element) return NextResponse.json({ error: 'Élément introuvable' }, { status: 404 });

  const body = await req.json().catch(() => null);
  const data = body?.data && typeof body.data === 'object' ? (body.data as Record<string, unknown>) : null;
  if (!data) return NextResponse.json({ error: 'Données manquantes' }, { status: 400 });

  const cleaned = cleanData(stepKey, data);
  // Captures : défauts conservés même si l'édition vide tout (espace toujours exploitable).
  if (stepKey === 'captures' && !cleaned.offreCible) {
    cleaned.offreCible = element.stableId.replace(/^CAP-/, 'O-');
    if (!cleaned.type) cleaned.type = 'Facebook Lead Form';
  }
  // Avatars : Service ciblé / Langue jamais perdus, même si l'édition vide tout.
  if (stepKey === 'profile') {
    Object.assign(cleaned, await applyProfileDefaults(id, element.stableId, cleaned));
  }
  if (!Object.keys(cleaned).length) return NextResponse.json({ error: 'Élément vide' }, { status: 400 });

  const updated = await prisma.workflowElement.update({
    where: { id: element.id },
    data: {
      data: JSON.stringify(cleaned),
      previousData: element.data, // l'entrée actuelle est conservée
      status: 'VALIDATED', // édition humaine → Validé par défaut
      source: 'human',
    },
  });

  const synced = await syncStepContentFromElements(id, stepKey, 'manual', session.id);
  return NextResponse.json({
    element: {
      id: updated.id,
      stableId: updated.stableId,
      order: updated.order,
      data: cleaned,
      previousData: element.data ? JSON.parse(element.data) : null,
      status: updated.status,
      source: updated.source,
    },
    invalidated: synced.invalidated,
  });
}

/** DELETE — supprime un élément (les autres ne sont pas touchés). */
export async function DELETE(_req: NextRequest, { params }: Ctx) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: 'Non autorisé' }, { status: 401 });

  const { id, stepKey, elementId } = await params;
  if (!hasElements(stepKey)) return NextResponse.json({ error: 'Étape sans éléments' }, { status: 400 });

  const element = await prisma.workflowElement.findFirst({ where: { id: elementId, requestId: id, stepKey } });
  if (!element) return NextResponse.json({ error: 'Élément introuvable' }, { status: 404 });

  await prisma.workflowElement.delete({ where: { id: element.id } });
  const synced = await syncStepContentFromElements(id, stepKey, 'manual', session.id);
  return NextResponse.json({ ok: true, invalidated: synced.invalidated });
}
