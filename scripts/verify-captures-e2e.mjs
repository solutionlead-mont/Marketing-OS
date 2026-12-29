// E2E complet du protocole « Architecte des captures » :
// génération initiale par offre, idempotence, offre ajoutée → architecture manquante,
// offre modifiée → avertissement + acquittement, protection des champs humains,
// contrôle final (10 questions), validation, versions + restauration studyJson.
// Usage : node scripts/verify-captures-e2e.mjs [requestId]

const BASE = 'http://localhost:3000';
const ID = process.argv[2] || 'cmy1tc59l0001w3um7nhyni88';

async function api(path, cookie, opts = {}) {
  const res = await fetch(`${BASE}${path}`, {
    ...opts,
    // 4 appels Claude×~2-3 min : laisser une marge large au scénario complet.
    signal: AbortSignal.timeout(1800000),
    headers: { 'content-type': 'application/json', cookie, ...(opts.headers || {}) },
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, ok: res.ok, data };
}

function assert(cond, msg) {
  if (!cond) throw new Error(`ASSERTION ÉCHOUÉE : ${msg}`);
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

  const elsOffres = await api(`/api/requests/${ID}/workflow/offres/elements`, cookie);
  assert(elsOffres.ok, 'Liste des offres');
  const offersBefore = elsOffres.data.elements;
  console.log('Offres existantes :', offersBefore.map((o) => `${o.stableId}/${o.data.numeroOffre}`).join(', '));

  // 1. Première ouverture : une architecture par offre validée
  const initial = await api(`/api/requests/${ID}/captures-study`, cookie, {
    method: 'POST', body: JSON.stringify({ action: 'initial' }),
  });
  console.log('initial:', initial.status, 'createdCount=', initial.data.createdCount,
    'warning=', initial.data.warning || '(aucun)', 'apiError=', initial.data.apiError || '(aucun)');
  assert(initial.ok, 'POST captures-study initial');
  const elsCap = await api(`/api/requests/${ID}/workflow/captures/elements`, cookie);
  assert(elsCap.ok, 'Liste des architectures');
  const initialCaps = elsCap.data.elements;
  console.log('Architectures :', initialCaps.map((c) =>
    `${c.stableId}/${c.data.codeArchitecture}→${c.data.offreCible}/${c.data.numeroOffre} (${c.data.type})`).join(', '));
  assert(initialCaps.length >= offersBefore.length, 'Une architecture par offre');
  for (const c of initialCaps) {
    assert(c.data.codeArchitecture?.startsWith('CA-'), `codeArchitecture CA-xxx sur ${c.stableId}`);
    assert(c.data.offreCible, `offreCible renseignée sur ${c.stableId}`);
    assert(c.data.justification, `justification renseignée sur ${c.stableId}`);
    assert(c.data.contenuParLangue && Object.keys(c.data.contenuParLangue).length, `contenuParLangue sur ${c.stableId}`);
    assert(Array.isArray(c.data.controleFinal) && c.data.controleFinal.length === 10, `10 questions contrôle sur ${c.stableId}`);
  }
  const beforeSnapshot = JSON.stringify(initialCaps.map((c) => [c.stableId, c.data]));

  // 2. Deuxième ouverture : aucune relance
  const second = await api(`/api/requests/${ID}/captures-study`, cookie, {
    method: 'POST', body: JSON.stringify({ action: 'initial' }),
  });
  console.log('2e ouverture :', second.status, 'skipped=', second.data.skipped, 'warning=', second.data.warning || '(aucun)');
  assert(second.ok && second.data.skipped === true, 'Idempotence (skipped)');
  assert(!second.data.warning, 'Aucun avertissement sur ouverture inchangée');

  // 3. Nouvelle offre → uniquement l'architecture manquante
  const addOffer = await api(`/api/requests/${ID}/workflow/offres/elements`, cookie, {
    method: 'POST',
    body: JSON.stringify({ data: { numeroOffre: 'OF-099', avatarsCibles: ['AV-01'], langues: 'Français', promessePrincipale: 'Offre test captures' } }),
  });
  assert(addOffer.ok, 'Ajout offre test');
  const newOfferId = addOffer.data.element.stableId;
  const afterAdd = await api(`/api/requests/${ID}/captures-study`, cookie, {
    method: 'POST', body: JSON.stringify({ action: 'initial' }),
  });
  console.log('Nouvelle offre :', afterAdd.status, 'createdCount=', afterAdd.data.createdCount,
    'warning=', afterAdd.data.warning || '(aucun)');
  assert(afterAdd.ok && afterAdd.data.createdCount === 1, 'Une seule architecture créée pour la nouvelle offre');
  const elsCap2 = await api(`/api/requests/${ID}/workflow/captures/elements`, cookie);
  const newCap = elsCap2.data.elements.find((c) => c.data.offreCible === newOfferId);
  assert(newCap && newCap.data.numeroOffre === 'OF-099', 'Architecture liée à la nouvelle offre');
  assert(JSON.stringify(elsCap2.data.elements.filter((c) => c.stableId !== newCap.stableId).map((c) => [c.stableId, c.data])) === beforeSnapshot,
    'Architectures existantes inchangées');

  // 4. Offre modifiée → avertissement, aucune régénération
  const targetOffer = offersBefore[0];
  const originalOfferData = JSON.stringify(targetOffer.data);
  const modOffer = await api(`/api/requests/${ID}/workflow/offres/elements/${targetOffer.id}`, cookie, {
    method: 'PATCH',
    body: JSON.stringify({ data: { ...targetOffer.data, contexteSupplementaire: 'Modification test captures' } }),
  });
  assert(modOffer.ok, 'Modification offre');
  const check = await api(`/api/requests/${ID}/captures-study`, cookie, {
    method: 'POST', body: JSON.stringify({ action: 'initial' }),
  });
  console.log('Offre modifiée :', check.status, 'skipped=', check.data.skipped,
    'diff.modified=', (check.data.diff?.modified || []).join(','), 'warning=', check.data.warning || '(aucun)');
  assert(check.data.skipped === true, 'Aucune régénération sur offre modifiée');
  assert((check.data.diff?.modified || []).includes(targetOffer.stableId), 'Offre modifiée détectée');
  assert(String(check.data.warning).includes(targetOffer.stableId), 'Avertissement sur offre modifiée');
  const dismiss = await api(`/api/requests/${ID}/captures-study`, cookie, {
    method: 'POST', body: JSON.stringify({ action: 'dismiss-warning' }),
  });
  console.log('Acquittement avertissement :', dismiss.status, 'warning=', dismiss.data.state?.warning || '(aucun)');
  assert(dismiss.ok && !dismiss.data.state?.warning, 'Avertissement acquitté');

  // 5. Protection des champs modifiés à la main lors d'une régénération ciblée
  const capTarget = initialCaps[0];
  const customJustification = '[CONFIRMÉ] Justification ajustée à la main pour le test E2E.';
  const manual = await api(`/api/requests/${ID}/workflow/captures/elements/${capTarget.id}`, cookie, {
    method: 'PATCH',
    body: JSON.stringify({ data: { ...capTarget.data, justification: customJustification } }),
  });
  assert(manual.ok, 'Édition manuelle architecture');
  const regen = await api(`/api/requests/${ID}/captures-study`, cookie, {
    method: 'POST', body: JSON.stringify({ action: 'regenerate', stableId: capTarget.stableId }),
  });
  const elsCap3 = await api(`/api/requests/${ID}/workflow/captures/elements`, cookie);
  const capAfter = elsCap3.data.elements.find((c) => c.stableId === capTarget.stableId);
  console.log('Régénération ciblée :', regen.status, 'protectedCount=', regen.data.protectedCount,
    'justification conservée=', capAfter?.data?.justification === customJustification);
  assert(regen.ok && regen.data.protectedCount >= 1, 'Régénération ciblée réussie avec champ protégé');
  assert(capAfter.data.justification === customJustification, 'Champ humain conservé');
  assert(!!capAfter.previousData, 'Entrée précédente enregistrée');

  // 6. Verrou du contrôle final (10 questions) puis validation
  const badVal = await api(`/api/requests/${ID}/workflow/captures`, cookie, {
    method: 'PATCH', body: JSON.stringify({ validate: true }),
  });
  console.log('Validation avant contrôle :', badVal.status, badVal.data.error || '');
  assert(badVal.status === 400, 'Validation bloquée sans contrôle final');

  for (let i = 1; i <= 10; i++) {
    const ctrl = await api(`/api/requests/${ID}/captures-study`, cookie, {
      method: 'POST', body: JSON.stringify({ action: 'set-control', question: String(i), value: 'OUI' }),
    });
    assert(ctrl.ok, `set-control ${i}`);
  }
  const val = await api(`/api/requests/${ID}/workflow/captures`, cookie, {
    method: 'PATCH', body: JSON.stringify({ validate: true }),
  });
  console.log('Validation après contrôle :', val.status, val.data.step?.status);
  assert(val.ok && val.data.step?.status === 'VALIDATED', 'Étape Captures validée');

  // 7. Versions + restauration studyJson
  const versions = await api(`/api/requests/${ID}/workflow/captures/versions`, cookie);
  assert(versions.ok && versions.data.versions.length, 'Versions Captures');
  const withStudy = versions.data.versions.filter((v) => !!v.studyJson);
  console.log('Versions :', versions.data.versions.length, 'dont studyJson :', withStudy.length);
  assert(withStudy.length > 0, 'studyJson présent dans les versions');
  const restore = await api(`/api/requests/${ID}/workflow/captures/versions`, cookie, {
    method: 'POST', body: JSON.stringify({ versionId: withStudy[0].id }),
  });
  console.log('Restauration version :', restore.status, restore.data.step?.status);
  assert(restore.ok, 'Restauration réussie');

  // 8. Nettoyage des données de test (offre + architecture test, offre d'origine)
  const elsCapFinal = await api(`/api/requests/${ID}/workflow/captures/elements`, cookie);
  const capToDelete = elsCapFinal.data.elements.find((c) => c.data.offreCible === newOfferId);
  const capDel = capToDelete
    ? await api(`/api/requests/${ID}/workflow/captures/elements/${capToDelete.id}`, cookie, { method: 'DELETE' })
    : { status: 'déjà absent' };
  const offDel = await api(`/api/requests/${ID}/workflow/offres/elements/${addOffer.data.element.id}`, cookie, { method: 'DELETE' });
  await api(`/api/requests/${ID}/workflow/offres/elements/${targetOffer.id}`, cookie, {
    method: 'PATCH', body: JSON.stringify({ data: JSON.parse(originalOfferData) }),
  });
  const cleanup = await api(`/api/requests/${ID}/captures-study`, cookie, {
    method: 'POST', body: JSON.stringify({ action: 'dismiss-warning' }),
  });
  console.log('Nettoyage :', capDel.status, offDel.status, cleanup.status);
  assert([200, 204, 'déjà absent'].includes(capDel.status), 'Suppression architecture test');
  assert([200, 204].includes(offDel.status), 'Suppression offre test');
  assert(cleanup.ok, 'Acquittement final');
  console.log('\n✅ E2E CAPTURES RÉUSSI');
}

main().catch((e) => { console.error('\n❌', e.message); process.exit(1); });
