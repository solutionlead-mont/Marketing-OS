import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getSession } from '@/lib/auth';
import { servicesUpdateSchema } from '@/lib/validators';

type Ctx = { params: Promise<{ id: string }> };

/** Modifie les services et les zones d'une demande existante (sans en ajouter ni en supprimer). */
export async function PATCH(req: NextRequest, { params }: Ctx) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: 'Non autorisé' }, { status: 401 });
  const { id } = await params;
  const parsed = servicesUpdateSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message || 'Données invalides' }, { status: 400 });
  }

  const existing = await prisma.service.findMany({ where: { requestId: id }, select: { id: true } });
  const known = new Set(existing.map((s) => s.id));
  if (parsed.data.services.some((s) => !known.has(s.id))) {
    return NextResponse.json({ error: 'Service introuvable pour cette demande' }, { status: 404 });
  }

  await prisma.$transaction(
    parsed.data.services.map((s) =>
      prisma.service.update({
        where: { id: s.id },
        data: {
          description: s.description,
          serviceType: s.serviceType,
          coverageArea: s.coverageArea || null,
          extraContext: s.extraContext || null,
        },
      }),
    ),
  );

  const services = await prisma.service.findMany({ where: { requestId: id }, orderBy: { order: 'asc' } });
  return NextResponse.json({ services });
}
