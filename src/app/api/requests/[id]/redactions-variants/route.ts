import { NextRequest, NextResponse } from 'next/server';
import { getSession } from '@/lib/auth';
import { addVariant, deleteVariant } from '@/lib/redaction-study';

type Ctx = { params: Promise<{ id: string }> };

/** POST + HOOK / + BODY / + CTA et suppression d'un élément numéroté. */
export async function POST(req: NextRequest, { params }: Ctx) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: 'Non autorisé' }, { status: 401 });
  const { id } = await params;
  const body = await req.json().catch(() => ({}));
  const action = String(body?.action || '');
  const elementId = String(body?.elementId || '');
  const kind = String(body?.kind || '');
  if (!['hook', 'body', 'cta'].includes(kind)) {
    return NextResponse.json({ error: 'Type d’élément invalide (hook, body ou cta)' }, { status: 400 });
  }

  try {
    if (action === 'add') {
      const result = await addVariant(id, session.id, elementId, kind as 'hook' | 'body' | 'cta');
      if (result.error) return NextResponse.json(result, { status: 400 });
      return NextResponse.json(result);
    }
    if (action === 'delete') {
      const result = await deleteVariant(
        id,
        session.id,
        elementId,
        kind as 'hook' | 'body' | 'cta',
        String(body?.numero || ''),
        body?.replacement ? String(body.replacement) : undefined,
      );
      if (result.error) return NextResponse.json(result, { status: 409 });
      return NextResponse.json(result);
    }
    return NextResponse.json({ error: 'Action inconnue' }, { status: 400 });
  } catch (error: any) {
    return NextResponse.json({ error: error?.message || 'Erreur variantes' }, { status: 500 });
  }
}
