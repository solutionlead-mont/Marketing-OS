import { NextRequest, NextResponse } from 'next/server';
import { getSession } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { restoreStepVersion } from '@/lib/versions';

type Ctx = { params: Promise<{ id: string; stepKey: string }> };

/** GET — liste des versions de l'étape (plus récente en premier). */
export async function GET(_req: NextRequest, { params }: Ctx) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: 'Non autorisé' }, { status: 401 });

  const { id, stepKey } = await params;
  const versions = await prisma.stepVersion.findMany({
    where: { requestId: id, stepKey },
    orderBy: { version: 'desc' },
    take: 50,
  });

  // Résolution des noms d'auteurs (relation directe sans jointure Prisma).
  const authorIds = [...new Set(versions.map((v) => v.createdById).filter((v): v is string => !!v))];
  const users = authorIds.length
    ? await prisma.user.findMany({ where: { id: { in: authorIds } }, select: { id: true, name: true } })
    : [];
  const names = new Map(users.map((u) => [u.id, u.name]));

  return NextResponse.json({
    versions: versions.map((v) => ({
      id: v.id,
      version: v.version,
      source: v.source,
      author: v.createdById ? names.get(v.createdById) || null : null,
      createdAt: v.createdAt,
      content: v.content,
      imagesJson: v.imagesJson,
      elementsJson: v.elementsJson,
      studyJson: v.studyJson,
      humanNotes: v.humanNotes,
    })),
  });
}

/** POST — restaure une version : { versionId }. */
export async function POST(req: NextRequest, { params }: Ctx) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: 'Non autorisé' }, { status: 401 });

  const { id, stepKey } = await params;
  const body = await req.json().catch(() => null);
  const versionId = typeof body?.versionId === 'string' ? body.versionId : null;
  if (!versionId) return NextResponse.json({ error: 'versionId manquant' }, { status: 400 });

  const result = await restoreStepVersion(id, stepKey, versionId, session.id);
  if (!result) return NextResponse.json({ error: 'Version introuvable' }, { status: 404 });

  return NextResponse.json({ step: result.step, invalidated: result.invalidated });
}
