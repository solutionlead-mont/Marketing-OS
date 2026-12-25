import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getSession } from '@/lib/auth';
import { requestSchema, statusSchema } from '@/lib/validators';

const requestInclude = {
  createdBy: { select: { name: true, email: true } },
  companyImages: { orderBy: { createdAt: 'asc' as const } },
  socialProofImages: { orderBy: { createdAt: 'asc' as const } },
  services: { orderBy: { order: 'asc' as const } },
};

export async function GET() {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: 'Non autorisé' }, { status: 401 });
  const requests = await prisma.request.findMany({
    orderBy: { createdAt: 'desc' },
    include: { ...requestInclude, _count: { select: { aiRuns: true } } },
  });
  return NextResponse.json({ requests });
}

export async function POST(req: NextRequest) {
  const session = await getSession();
  const body = await req.json().catch(() => null);
  const parsed = requestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Données invalides', details: parsed.error.flatten() }, { status: 400 });
  }
  const data = parsed.data;
  const created = await prisma.request.create({
    data: {
      companyName: data.companyName,
      languages: data.languages,
      websiteUrl: data.websiteUrl || null,
      facebookUrl: data.facebookUrl || null,
      instagramUrl: data.instagramUrl || null,
      socialProofText: data.socialProofText || null,
      extraContext: data.extraContext || null,
      mainTypography: data.mainTypography,
      secondaryTypography: data.secondaryTypography || null,
      primaryColor: data.primaryColor,
      secondaryColor: data.secondaryColor || null,
      logoPath: data.logoPath,
      extraDocPath: data.extraDocPath || null,
      createdById: session?.id ?? null,
      companyImages: {
        create: data.companyImages.map((img) => ({ path: img.path, label: img.label })),
      },
      socialProofImages: {
        create: data.socialProofImages.map((path) => ({ path })),
      },
      services: {
        create: data.services.map((svc, index) => ({
          order: index + 1,
          description: svc.description,
          serviceType: svc.serviceType,
          salesStructure: svc.salesStructure || null,
          coverageArea: svc.coverageArea || null,
          languages: svc.languages,
          activity: svc.activity,
          activeMonths: svc.activity === 'SAISONNIERE' ? svc.activeMonths.join(',') : null,
          extraContext: svc.extraContext || null,
          extraDocPath: svc.extraDocPath || null,
        })),
      },
    },
    include: requestInclude,
  });
  return NextResponse.json({ request: created }, { status: 201 });
}
