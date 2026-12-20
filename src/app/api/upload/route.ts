import { NextRequest, NextResponse } from 'next/server';
import { getSession } from '@/lib/auth';
import { saveUpload } from '@/lib/upload';

export async function POST(req: NextRequest) {
  // Public upload allowed for the client request form (no sensitive data exposed).
  const form = await req.formData();
  const file = form.get('file');
  const folder = String(form.get('folder') || 'misc');
  if (!(file instanceof File) || file.size === 0) {
    return NextResponse.json({ error: 'Fichier manquant' }, { status: 400 });
  }
  const maxBytes = 10 * 1024 * 1024;
  if (file.size > maxBytes) {
    return NextResponse.json({ error: 'Fichier trop volumineux (max 10 Mo)' }, { status: 400 });
  }
  const path = await saveUpload(file, folder.replace(/[^a-zA-Z0-9_-]/g, ''));
  return NextResponse.json({ path });
}