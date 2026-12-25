import { NextRequest, NextResponse } from 'next/server';
import { getSession } from '@/lib/auth';
import { hasElements, regenerateElement } from '@/lib/elements';

type Ctx = { params: Promise<{ id: string; stepKey: string; elementId: string }> };

/**
 * POST — régénération ciblée d'un SEUL élément par l'IA.
 * Les autres éléments ne sont pas modifiés. Statut → « À valider »,
 * l'entrée actuelle devient « Entrée précédente ».
 */
export async function POST(_req: NextRequest, { params }: Ctx) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: 'Non autorisé' }, { status: 401 });

  const { id, stepKey, elementId } = await params;
  if (!hasElements(stepKey)) return NextResponse.json({ error: 'Étape sans éléments' }, { status: 400 });

  const result = await regenerateElement(id, stepKey, elementId);
  if (!result.element) return NextResponse.json({ error: result.error || 'Régénération impossible' }, { status: 400 });

  return NextResponse.json({ element: result.element, invalidated: result.invalidated || [] });
}
