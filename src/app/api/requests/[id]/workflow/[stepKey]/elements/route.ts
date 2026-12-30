import { NextRequest, NextResponse } from 'next/server';
import { getSession } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import {
  ELEMENT_CONFIGS,
  ElementStepKey,
  applyCapturesDefaults,
  applyOffresDefaults,
  applyRedactionsDefaults,
  applyProfileDefaults,
  cleanElementData,
  hasElements,
  listElements,
  syncStepContentFromElements,
} from '@/lib/elements';

type Ctx = { params: Promise<{ id: string; stepKey: string }> };

/** GET — liste les éléments structurés de l'étape. */
export async function GET(_req: NextRequest, { params }: Ctx) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: 'Non autorisé' }, { status: 401 });

  const { id, stepKey } = await params;
  if (!hasElements(stepKey)) return NextResponse.json({ error: 'Étape sans éléments' }, { status: 400 });

  const elements = await listElements(id, stepKey);
  return NextResponse.json({ elements, fields: ELEMENT_CONFIGS[stepKey].fields });
}

/** POST — crée un élément manuellement (statut « Validé » par défaut : édition humaine). */
export async function POST(req: NextRequest, { params }: Ctx) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: 'Non autorisé' }, { status: 401 });

  const { id, stepKey } = await params;
  if (!hasElements(stepKey)) return NextResponse.json({ error: 'Étape sans éléments' }, { status: 400 });

  const body = await req.json().catch(() => null);
  const data = body?.data && typeof body.data === 'object' ? (body.data as Record<string, unknown>) : null;
  if (!data) return NextResponse.json({ error: 'Données manquantes' }, { status: 400 });

  const existing = await listElements(id, stepKey);
  const cfg = ELEMENT_CONFIGS[stepKey];
  const used = existing.map((e) => e.stableId);
  let n = 1;
  while (used.includes(`${cfg.prefix}-${String(n).padStart(2, '0')}`)) n++;
  const stableId = `${cfg.prefix}-${String(n).padStart(2, '0')}`;

  const cleaned = cleanElementData(stepKey, data);
  // Captures : CA-xxx / OF-xxx / O-xx alignés sur l'élément, appliqués AVANT
  // le contrôle de vide pour qu'un ajout vierge crée bien l'espace.
  if (stepKey === 'captures') {
    Object.assign(cleaned, applyCapturesDefaults(stableId, cleaned));
  }
  // Avatars : Service ciblé (AV-03 → S-03) + Langue, même logique « avant le vide ».
  if (stepKey === 'profile') {
    Object.assign(cleaned, await applyProfileDefaults(id, stableId, cleaned));
  }
  // Offres : « Avatar ciblé » aligné sur le numéro de l'élément (O-03 → AV-03).
  if (stepKey === 'offres') {
    Object.assign(cleaned, await applyOffresDefaults(id, stableId, cleaned));
  }
  // Rédactions : RE-001 / CA-xxx / CAP-xx / bouton Meta par défaut.
  if (stepKey === 'redactions') {
    Object.assign(cleaned, applyRedactionsDefaults(stableId, cleaned));
  }
  if (!Object.keys(cleaned).length) return NextResponse.json({ error: 'Élément vide' }, { status: 400 });

  const created = await prisma.workflowElement.create({
    data: {
      requestId: id,
      stepKey,
      stableId,
      order: existing.length,
      data: JSON.stringify(cleaned),
      humanModified: JSON.stringify(
        Object.fromEntries(Object.keys(cleaned).filter((k) => k !== 'contextePdf').map((k) => [k, true])),
      ),
      status: 'VALIDATED', // édition humaine → Validé par défaut
      source: 'human',
    },
  });

  const synced = await syncStepContentFromElements(id, stepKey, 'manual', session.id);
  return NextResponse.json(
    { element: { id: created.id, stableId, order: created.order, data: cleaned, previousData: null, status: created.status, source: created.source }, invalidated: synced.invalidated },
    { status: 201 },
  );
}
