// E2E complet du protocole « Architecte des offres » :
// import PUB-xx, protection des champs humains, contrôle final, validation,
// cascade, versions + restauration studyJson.
// Usage : node scripts/verify-offres-e2e.mjs [requestId]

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
  const login = await fetch(`${BASE}/api/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: 'admin@local.test', password: 'Admin123!' }),
  });
  if (!login.ok) throw new Error(`Login impossible (${login.status})`);
  const cookie = (login.headers.get('set-cookie') || '').split(';')[0];
  console.log('✓ Login');

  // 1. Import PUB-xx + classification + conclusions
  const imp = await api(`/api/requests/${ID}/offres-study`, cookie, {
    method: 'POST',
    body: JSON.stringify({
      action: 'import-ads',
      ad: {
        lien: 'https://www.facebook.com/ads/library/?id=123456789',
        annonceur: 'Concurrent Test',
        pays: 'Canada',
        dateDebut: '2026-05-01',
        accroche: 'Votre climatiseur est en panne ?',
        promesse: 'Diagnostic et réparation rapide',
        offre: 'Diagnostic complet avec soumission écrite avant travaux',
        bonus: '',
        garantie: 'Pièces et main-d’œuvre 1 an',
        attraction: 'Douleur / solution',
        appelALAction: 'Demander une soumission',
        visuel: 'Photo unité extérieure',
        difference: '',
        avatarCible: 'AV-01',
      },
    }),
  });
  console.log('import-ads:', imp.status, 'ads=', imp.data.state?.ads?.length,
    'pertinence=', imp.data.state?.ads?.[0]?.pertinence,
    'studyStatus=', imp.data.state?.studyStatus,
    'conclusions=', !!imp.data.state?.conclusions);
  if (!imp.ok) throw new Error('Échec import-ads');

  // 2. Human edit on O-01
  const els0 = await api(`/api/requests/${ID}/workflow/offres/elements`, cookie);
  const o1 = els0.data.elements.find((e) => e.stableId === 'O-01');
  const editedData = { ...o1.data, prixIncitatif: '[CONFIRMÉ] 149 $ taxes incluses, confirmé par le client le 2026-12-28.' };
  const edit = await api(`/api/requests/${ID}/workflow/offres/elements/${o1.id}`, cookie, {
    method: 'PATCH',
    body: JSON.stringify({ data: editedData }),
  });
  console.log('PATCH manuel:', edit.status, 'humanModified=', Object.keys(edit.data.element?.humanModified || {}).length,
    'status=', edit.data.element?.status);
  if (!edit.ok) throw new Error('Échec édition manuelle');

  // 3. Update on demand → protected human field + proposedData
  const upd = await api(`/api/requests/${ID}/offres-study`, cookie, {
    method: 'POST', body: JSON.stringify({ action: 'update-offers' }),
  });
  const els1 = await api(`/api/requests/${ID}/workflow/offres/elements`, cookie);
  const o1After = els1.data.elements.find((e) => e.stableId === 'O-01');
  console.log('update-offers:', upd.status, 'prix conservé=', o1After?.data?.prixIncitatif === editedData.prixIncitatif,
    'proposedData=', Object.keys(o1After?.proposedData || {}).join(','),
    'warning=', String(upd.data.warning || '').slice(0, 180));

  // 4. Validation gate avant contrôle final
  const badVal = await api(`/api/requests/${ID}/workflow/offres`, cookie, {
    method: 'PATCH', body: JSON.stringify({ validate: true }),
  });
  console.log('Validation avant contrôle:', badVal.status, badVal.data.error || '');
  if (badVal.status !== 400) throw new Error('Le verrou du contrôle final n’a pas bloqué la validation');

  // 5. Contrôle final OUI aux questions bloquantes + recommandation
  const ctrl = await api(`/api/requests/${ID}/offres-study`, cookie, {
    method: 'POST',
    body: JSON.stringify({
      action: 'set-control',
      controleFinal: { '1': 'OUI', '2': 'OUI', '5': 'OUI', '6': 'OUI', '7': 'OUI', '3': 'OUI', '4': 'OUI', '8': 'OUI' },
      recommandation: { offre: 'OF-001 — Diagnostic réparer ou remplacer', raison: 'Répond au problème documenté le plus fréquent, sans incitatif inventé.' },
    }),
  });
  console.log('set-control:', ctrl.status, 'controlBlocked=', ctrl.data.controlBlocked);

  // 6. Validation → cascade
  const val = await api(`/api/requests/${ID}/workflow/offres`, cookie, {
    method: 'PATCH', body: JSON.stringify({ validate: true }),
  });
  console.log('Validation:', val.status, 'statut=', val.data.step?.status, 'cascade=', (val.data.invalidated || []).map((x) => x.stepKey).join(','));
  if (!val.ok) throw new Error('Validation impossible après contrôle OK');

  // 7. Versions + restauration
  const vers = await api(`/api/requests/${ID}/workflow/offres/versions`, cookie);
  const list = vers.data.versions || [];
  console.log('Versions offres:', list.length, 'avec studyJson=', list.filter((v) => !!v.studyJson).length);
  const withStudy = list.find((v) => v.studyJson && JSON.parse(v.studyJson).ads?.length);
  if (withStudy) {
    // On modifie le ton puis on restaure la version contenant PUB-001
    await api(`/api/requests/${ID}/offres-study`, cookie, {
      method: 'POST', body: JSON.stringify({ action: 'set-tone', ton: 'Tutoiement' }),
    });
    const restored = await api(`/api/requests/${ID}/workflow/offres/versions`, cookie, {
      method: 'POST', body: JSON.stringify({ versionId: withStudy.id }),
    });
    const st = await api(`/api/requests/${ID}/offres-study`, cookie);
    console.log('Restauration version:', restored.status, 'ton=', st.data.state?.ton, 'ads=', st.data.state?.ads?.length);
  }

  console.log('✓ E2E OFFRES terminé');
}

main().catch((e) => { console.error(e); process.exit(1); });
