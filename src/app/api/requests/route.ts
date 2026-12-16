import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getSession } from '@/lib/auth';
import { requestSchema, statusSchema } from '@/lib/validators';

export async function GET() {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: 'Non autorisé' }, { status: 401 });
  const requests = await prisma.request.findMany({
    orderBy: { createdAt: 'desc' },
    include: { createdBy: { select: { name: true, email: true } }, _count: { select: { aiRuns: true } } },
  });
  return NextResponse.json({ requests });
}

export async function POST(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: 'Non autorisé' }, { status: 401 });
  const body = await req.json().catch(() => null);
  const parsed = requestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Données invalides', details: parsed.error.flatten() }, { status: 400 });
  }
  const data = parsed.data;
  const created = await prisma.request.create({
    data: {
      companyName: data.companyName,
      service: data.service,
      region: data.region,
      extraContext: data.extraContext || null,
      mainTypography: data.mainTypography || null,
      secondaryTypography: data.secondaryTypography || null,
      primaryColor: data.primaryColor || null,
      secondaryColor: data.secondaryColor || null,
      logoPath: data.logoPath || null,
      extraDocPath: data.extraDocPath || null,
      createdById: session.id,
    },
  });
  return NextResponse.json({ request: created }, { status: 201 });
}
