import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getSession } from '@/lib/auth';
import { statusSchema } from '@/lib/validators';

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_req: NextRequest, { params }: Ctx) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: 'Non autorisé' }, { status: 401 });
  const { id } = await params;
  const request = await prisma.request.findUnique({
    where: { id },
    include: {
      createdBy: { select: { name: true, email: true } },
      aiRuns: { orderBy: { createdAt: 'desc' } },
      companyImages: { orderBy: { createdAt: 'asc' } },
      socialProofImages: { orderBy: { createdAt: 'asc' } },
      services: { orderBy: { order: 'asc' } },
      avatars: { orderBy: { order: 'asc' } },
    },
  });
  if (!request) return NextResponse.json({ error: 'Introuvable' }, { status: 404 });
  return NextResponse.json({ request });
}

export async function PATCH(req: NextRequest, { params }: Ctx) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: 'Non autorisé' }, { status: 401 });
  const { id } = await params;
  const body = await req.json().catch(() => null);
  const parsed = statusSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: 'Données invalides' }, { status: 400 });
  const updated = await prisma.request.update({ where: { id }, data: { status: parsed.data.status } });
  return NextResponse.json({ request: updated });
}