// Vérification des fiches avatars (AV-xx) + restauration du statut « Traité »
// régressé par l'ancien bug de « Traiter la demande » (avant le correctif).
// Usage : node scripts/verify-avatars.mjs

import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();
const BASE = 'http://localhost:3000';
const IDS = ['cmy1tc59l0001w3um7nhyni88', 'cmy3g93ux004g7daskgu9h24c'];

async function main() {
  // 1. Restauration du statut : toutes les étapes validées → TRAITE.
  const requests = await prisma.request.findMany({
    include: { workflowSteps: { select: { stepKey: true, status: true } } },
  });
  for (const r of requests) {
    const steps = r.workflowSteps;
    const allValidated = steps.length > 0 && steps.every((s) => s.status === 'VALIDATED');
    if (allValidated && r.status !== 'TRAITE') {
      await prisma.request.update({ where: { id: r.id }, data: { status: 'TRAITE' } });
      console.log(`✓ ${r.companyName} : statut restauré → TRAITE (${steps.length}/${steps.length} étapes validées).`);
    } else if (!allValidated) {
      const pending = steps.filter((s) => s.status !== 'VALIDATED').map((s) => `${s.stepKey}(${s.status})`);
      console.log(`- ${r.companyName} : ${steps.filter((s) => s.status === 'VALIDATED').length}/${steps.length} étapes validées [en attente : ${pending.join(', ')}], statut ${r.status} inchangé.`);
    } else {
      console.log(`- ${r.companyName} : déjà TRAITE.`);
    }
  }

  // 2. Contrôle HTTP de l'API des fiches (login + GET elements profile).
  const login = await fetch(`${BASE}/api/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: 'admin@local.test', password: 'Admin123!' }),
  });
  const cookie = (login.headers.get('set-cookie') || '').split(';')[0];
  if (!login.ok) throw new Error(`Login impossible (${login.status})`);
  console.log('✓ Login OK.');

  for (const id of IDS) {
    const res = await fetch(`${BASE}/api/requests/${id}/workflow/profile/elements`, {
      headers: { cookie },
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      console.log(`✗ ${id} : GET elements → ${res.status} ${data.error || ''}`);
      continue;
    }
    const els = data.elements || [];
    const fields = data.fields || [];
    const req = await prisma.request.findUnique({ where: { id }, select: { companyName: true } });
    console.log(
      `✓ ${req?.companyName} : ${els.length} fiche(s) [${els.map((e) => e.stableId).join(', ')}] — ${fields.length} champs configurés.`,
    );
    if (els.length) {
      const raw = els[0].data;
      const first = typeof raw === 'string' ? JSON.parse(raw) : (raw || {});
      const keys = Object.keys(first);
      console.log(`  Première fiche (${els[0].stableId}) : ${keys.length} champs remplis — ${keys.slice(0, 6).join(', ')}…`);
      console.log(`  serviceCible=${first.serviceCible || '?'} langue=${first.langue || '?'} probleme=${String(first.probleme || '').slice(0, 60)}…`);
    }
  }
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
