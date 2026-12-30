import { NextRequest, NextResponse } from 'next/server';
import { getSession } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import {
  applyCapturesDefaults,
  applyOffresDefaults,
  applyRedactionsDefaults,
  applyProfileDefaults,
  cleanElementData,
  diffHumanModifiedFields,
  hasElements,
  syncStepContentFromElements,
} from '@/lib/elements';
import { loadOfferStudy } from '@/lib/offer-study';
import { offreControleMessage, offreControleValide } from '@/lib/offer-document';
import { captureControleValide, loadCaptureStudy } from '@/lib/capture-study';
import { loadRedactionStudy, redactionControleMessage, redactionControleValide, withAssembledVersion } from '@/lib/redaction-study';

type Ctx = { params: Promise<{ id: string; stepKey: string; elementId: string }> };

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

  const cleaned = cleanElementData(stepKey, data);
  // Captures : défauts conservés même si l'édition vide tout (espace toujours exploitable).
  if (stepKey === 'captures') {
    Object.assign(cleaned, applyCapturesDefaults(element.stableId, cleaned));
  }
  // Avatars : Service ciblé / Langue jamais perdus, même si l'édition vide tout.
  if (stepKey === 'profile') {
    Object.assign(cleaned, await applyProfileDefaults(id, element.stableId, cleaned));
  }
  // Offres : « Avatar ciblé » jamais perdu, même si l'édition vide tout.
  if (stepKey === 'offres') {
    Object.assign(cleaned, await applyOffresDefaults(id, element.stableId, cleaned));
  }
  // Rédactions : défauts conservés + version assemblée recalculée.
  if (stepKey === 'redactions') {
    Object.assign(cleaned, applyRedactionsDefaults(element.stableId, cleaned));
    Object.assign(cleaned, withAssembledVersion(cleaned));
  }
  if (!Object.keys(cleaned).length) return NextResponse.json({ error: 'Élément vide' }, { status: 400 });

  // Une offre ne peut passer « Validée » que si le contrôle final bloque tout
  // NON / À CONFIRMER aux questions 1, 2, 5, 6 et 7.
  if (stepKey === 'offres' && cleaned.statutOffre === 'Validée') {
    const { state } = await loadOfferStudy(id);
    if (!offreControleValide(state.controleFinal)) {
      return NextResponse.json(
        { error: offreControleMessage(state.controleFinal) },
        { status: 400 },
      );
    }
  }
  if (stepKey === 'captures' && cleaned.statutArchitecture === 'Validée') {
    const { state } = await loadCaptureStudy(id);
    if (!captureControleValide(state.controleFinal)) {
      return NextResponse.json(
        { error: 'Statut « Validée » impossible : les 10 questions du contrôle final des captures doivent répondre OUI.' },
        { status: 400 },
      );
    }
  }
  if (stepKey === 'redactions' && cleaned.statutPublicite === 'Validée') {
    const { state } = await loadRedactionStudy(id);
    if (!redactionControleValide(state.controleFinal)) {
      return NextResponse.json({ error: redactionControleMessage(state.controleFinal) }, { status: 400 });
    }
  }

  const before = element.data ? JSON.parse(element.data) : {};
  const previousModified = element.humanModified ? JSON.parse(element.humanModified) : {};
  const modified = { ...previousModified, ...diffHumanModifiedFields(stepKey, before, cleaned) };

  const updated = await prisma.workflowElement.update({
    where: { id: element.id },
    data: {
      data: JSON.stringify(cleaned),
      previousData: element.data, // l'entrée actuelle est conservée
      proposedData: null, // l'humain a tranché : la proposition IA n'est plus en attente
      humanModified: JSON.stringify(modified),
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
      proposedData: null,
      humanModified: modified,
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
