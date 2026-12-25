import { NextRequest, NextResponse } from 'next/server';
import { getSession } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { ensureWorkflowSteps } from '@/lib/ai';

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_req: NextRequest, { params }: Ctx) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: 'Non autorisé' }, { status: 401 });
  const { id } = await params;
  const request = await prisma.request.findUnique({ where: { id } });
  if (!request) return NextResponse.json({ error: 'Introuvable' }, { status: 404 });
  await ensureWorkflowSteps(id);
  const steps = await prisma.workflowStep.findMany({ where: { requestId: id }, orderBy: { stepOrder: 'asc' } });
  return NextResponse.json({ steps });
}

export async function POST(_req: NextRequest, { params }: Ctx) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: 'Non autorisé' }, { status: 401 });
  const { id } = await params;
  const request = await prisma.request.findUnique({ where: { id } });
  if (!request) return NextResponse.json({ error: 'Introuvable' }, { status: 404 });
  await ensureWorkflowSteps(id);
  // « Traiter la demande » ne doit pas faire régresser une demande déjà traitée.
  if (request.status !== 'TRAITE') {
    await prisma.request.update({ where: { id }, data: { status: 'EN_COURS' } });
  }
  const steps = await prisma.workflowStep.findMany({ where: { requestId: id }, orderBy: { stepOrder: 'asc' } });
  return NextResponse.json({ ok: true, steps });
}
