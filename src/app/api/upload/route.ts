import { NextRequest, NextResponse } from 'next/server';
import { getSession } from '@/lib/auth';
import { saveUpload } from '@/lib/upload';

export async function POST(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: 'Non autorisé' }, { status: 401 });
  const form = await req.formData();
  const file = form.get('file');
  const folder = String(form.get('folder') || 'misc');
  if (!(file instanceof File) || file.size === 0) {
    return NextResponse.json({ error: 'Fichier manquant' }, { status: 400 });
  }
  const path = await saveUpload(file, folder.replace(/[^a-zA-Z0-9_-]/g, ''));
  return NextResponse.json({ path });
}