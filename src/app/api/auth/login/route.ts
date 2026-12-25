import { NextRequest, NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';
import { prisma } from '@/lib/prisma';
import { createSession } from '@/lib/auth';
import { loginSchema } from '@/lib/validators';

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null);
  const parsed = loginSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Données invalides' }, { status: 400 });
  }
  const { email, password } = parsed.data;
  const user = await prisma.user.findUnique({ where: { email: email.toLowerCase() } });
  if (!user) return NextResponse.json({ error: 'Identifiants invalides' }, { status: 401 });
  const ok = await bcrypt.compare(password, user.passwordHash);
  if (!ok) return NextResponse.json({ error: 'Identifiants invalides' }, { status: 401 });
  const role = user.role === 'SUPER_ADMIN' ? 'SUPER_ADMIN' : 'CONSULTANT';
  await createSession({ id: user.id, email: user.email, name: user.name, role });
  return NextResponse.json({ ok: true, user: { id: user.id, email: user.email, name: user.name, role } });
}
