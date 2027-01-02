import { NextRequest, NextResponse } from 'next/server';
import { getSession } from '@/lib/auth';
import { buildProductionPack, loadProduction } from '@/lib/production';

type Ctx = { params: Promise<{ id: string }> };

/** GET — publicités finies ; avec ?pack=1, archive ZIP (visuels en 3 formats + textes). */
export async function GET(req: NextRequest, { params }: Ctx) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: 'Non autorisé' }, { status: 401 });
  const { id } = await params;
  try {
    if (!req.nextUrl.searchParams.has('pack')) return NextResponse.json(await loadProduction(id));
    const { filename, zip } = await buildProductionPack(id);
    return new NextResponse(new Uint8Array(zip), {
      headers: {
        'Content-Type': 'application/zip',
        'Cache-Control': 'no-store',
        'Content-Disposition': `attachment; filename="${filename}"`,
      },
    });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Assemblage impossible' }, { status: 500 });
  }
}
