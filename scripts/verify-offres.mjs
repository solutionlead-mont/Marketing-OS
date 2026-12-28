// Vérification E2E du protocole « Architecte des offres » (étape 3).
// Usage : node scripts/verify-offres.mjs

const BASE = 'http://localhost:3000';
const ID = process.argv[2] || 'cmy1tc59l0001w3um7nhyni88';

async function api(path, cookie, opts = {}) {
  const res = await fetch(`${BASE}${path}`, {
    ...opts,
    headers: { 'content-type': 'application/json', cookie, ...(opts.headers || {}) },
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, ok: res.ok, data };
}

async function main() {
  const login = await api('/api/auth/login', '', {
    method: 'POST',
    body: JSON.stringify({ email: 'admin@local.test', password: 'Admin123!' }),
  });
  if (!login.ok) throw new Error(`Login impossible (${login.status})`);
  const cookie = (login.data.cookie || login.data.token || (await fetch(`${BASE}/api/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: 'admin@local.test', password: 'Admin123!' }),
  }).then((r) => r.headers.get('set-cookie') || '')).split(';')[0]);
  console.log('✓ Login');

  const av = await api(`/api/requests/${ID}/workflow/profile/elements`, cookie);
  console.log(`✓ Avatars : ${av.data.elements?.length || 0} fiches (${(av.data.elements || []).map((e) => e.stableId).join(', ')})`);

  const initial = await api(`/api/requests/${ID}/offres-study`, cookie, {
    method: 'POST', body: JSON.stringify({ action: 'initial' }),
  });
  console.log('initial:', initial.status, JSON.stringify({
    skipped: initial.data.skipped,
    offersCount: initial.data.offersCount,
    plan: initial.data.state?.plan?.length,
    ads: initial.data.state?.ads?.length,
    warning: initial.data.warning,
    apiError: initial.data.apiError,
    dataChanged: initial.data.dataChanged,
    invalidated: initial.data.invalidated?.length,
  }));

  const again = await api(`/api/requests/${ID}/offres-study`, cookie, {
    method: 'POST', body: JSON.stringify({ action: 'initial' }),
  });
  console.log('second open:', again.status, 'skipped =', again.data.skipped, 'notice =', again.data.notice || '—');

  const els = await api(`/api/requests/${ID}/workflow/offres/elements`, cookie);
  console.log(`✓ Offres : ${els.data.elements?.length || 0} éléments, champs = ${els.data.fields?.length}`);
  for (const e of els.data.elements || []) {
    console.log(`  ${e.stableId} | ${e.data.numeroOffre} | avatars=${JSON.stringify(e.data.avatarsCibles)} | langues=${e.data.langues} | composants=${(e.data.garanties || []).length + (e.data.bonus || []).length + (e.data.leadMagnets || []).length + (e.data.raretes || []).length + (e.data.urgences || []).length} | variantes=${(e.data.variantes || []).length} | MG=${Object.keys(e.data.messageGlobalParLangue || {}).join(',')}`);
  }
  const step = await api(`/api/requests/${ID}/workflow`, cookie);
  const offresStep = (step.data.steps || []).find((s) => s.stepKey === 'offres');
  console.log(`✓ Document offres : ${offresStep?.content?.length || 0} caractères, statut=${offresStep?.status}`);
  console.log('  extrait:', (offresStep?.content || '').slice(0, 320).replace(/\n/g, ' | '));
}

main().catch((e) => { console.error(e); process.exit(1); });
