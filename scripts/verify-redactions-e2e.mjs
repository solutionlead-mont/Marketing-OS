// E2E complet du protocole « Architecte publicitaire » (étape 5 RÉDACTIONS) :
// génération initiale par couple avatar + offre + capture, idempotence, + 1 pub,
// + HOOK / + BODY / + CTA, suppression avec choix de remplacement et non-réutilisation
// des numéros, protection des champs humains, « Nouvelles données disponibles »,
// contrôle final (10 questions), validation, versions + restauration studyJson.
// Usage : node scripts/verify-redactions-e2e.mjs [requestId]

import http from 'node:http';

const BASE = 'http://localhost:3000';
const ID = process.argv[2] || 'cmy1tc59l0001w3um7nhyni88';

// http.request plutôt que fetch : pas de headersTimeout undici de 5 min sur la
// génération initiale (4 couples Claude, jusqu'à ~10 min).
async function api(path, cookie, opts = {}) {
  return new Promise((resolve, reject) => {
    const body = opts.body === undefined ? undefined : (typeof opts.body === 'string' ? opts.body : JSON.stringify(opts.body));
    const req = http.request(`${BASE}${path}`, {
      method: opts.method || 'GET',
      timeout: 1800000,
      headers: {
        'content-type': 'application/json',
        cookie,
        ...(body ? { 'content-length': Buffer.byteLength(body) } : {}),
      },
    }, (res) => {
      let raw = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => { raw += chunk; });
      res.on('end', () => {
        let data = {};
        try { data = raw ? JSON.parse(raw) : {}; } catch { data = { raw: raw.slice(0, 500) }; }
        resolve({ status: res.statusCode || 0, ok: res.statusCode >= 200 && res.statusCode < 300, data });
      });
    });
    req.on('timeout', () => req.destroy(new Error('Timeout 30 min')));
    req.on('error', reject);
    if (body) req.write(body);
    req.end();
  });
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

  // 1. Première ouverture : 2 pubs min / couple, 2 angles différents, 1 problème central
  const initial = await api(`/api/requests/${ID}/redactions-study`, cookie, {
    method: 'POST', body: JSON.stringify({ action: 'initial' }),
  });
  console.log('initial:', initial.status, 'createdCount=', initial.data.createdCount,
    'warning=', initial.data.warning || '(aucun)', 'apiError=', initial.data.apiError || '(aucun)');
  assert(initial.ok, 'POST redactions-study initial');
  assert(initial.data.createdCount >= 8, 'Au moins 2 publicités par couple (4 couples × 2)');

  const els = await api(`/api/requests/${ID}/workflow/redactions/elements`, cookie);
  assert(els.ok, 'Liste des publicités');
  const ads = els.data.elements;
  console.log('Publicités :', ads.map((a) =>
    `${a.data.numeroPublicite}/${a.stableId} ${a.data.avatarCible}|${a.data.offreCible}|${a.data.captureCible} (${a.data.angle}, ${a.data.format})`).join('\n  '));
  for (const a of ads) {
    assert(a.data.numeroPublicite?.startsWith('RE-'), `numeroPublicite RE-xxx sur ${a.stableId}`);
    assert(a.data.numeroOffre && a.data.codeArchitecture && a.data.avatarCible, `traçabilité OF/CA/AV sur ${a.stableId}`);
    assert(['Français', 'Anglais'].includes(a.data.langue), `langue sur ${a.stableId}`);
    assert(a.data.problemeCentral, `problème central sur ${a.stableId}`);
    assert(a.data.angle && a.data.format && a.data.formatRaison, `angle/format/raison sur ${a.stableId}`);
    assert(Array.isArray(a.data.hooks) && a.data.hooks.length === 4, `4 hooks au départ sur ${a.stableId}`);
    assert(Array.isArray(a.data.bodies) && a.data.bodies.length === 1, `1 body au départ sur ${a.stableId}`);
    assert(Array.isArray(a.data.ctas) && a.data.ctas.length === 1, `1 CTA au départ sur ${a.stableId}`);
    assert(a.data.combinaisonActive === 'H1 + B1 + C1', `combinaison active sur ${a.stableId}`);
    assert(a.data.ideeVisuelle && a.data.textePrincipal, `idée visuelle + P.P.S. sur ${a.stableId}`);
    assert(Array.isArray(a.data.titres) && a.data.titres.length === 3 && a.data.titres.filter((t) => t.recommande).length === 1, `3 titres / 1 recommandé sur ${a.stableId}`);
    assert(Array.isArray(a.data.descriptions) && a.data.descriptions.length === 3 && a.data.descriptions.filter((d) => d.recommande).length === 1, `3 descriptions / 1 recommandée sur ${a.stableId}`);
    assert(a.data.boutonMeta && a.data.priorite && a.data.statutPublicite === 'À valider', `bouton/priorité/statut sur ${a.stableId}`);
    assert(Array.isArray(a.data.originePhrases) && a.data.originePhrases.length, `origine des phrases sur ${a.stableId}`);
    assert(Array.isArray(a.data.controleFinal) && a.data.controleFinal.length === 10, `10 questions contrôle sur ${a.stableId}`);
    assert(a.data.versionAssemblee && a.data.versionAssemblee.includes('HOOK H1'), `version assemblée sur ${a.stableId}`);
  }
  const byPair = new Map();
  for (const a of ads) {
    const k = `${a.data.avatarCible}|${a.data.offreCible}|${a.data.captureCible}`;
    byPair.set(k, [...(byPair.get(k) || []), a]);
  }
  for (const [k, list] of byPair) {
    assert(list.length >= 2, `2 pubs minimum pour ${k}`);
    assert(new Set(list.map((a) => a.data.angle)).size >= 2, `2 angles différents pour ${k}`);
    assert(new Set(list.map((a) => a.data.problemeCentral)).size === 1, `1 seul problème central pour ${k}`);
  }
  const study = await api(`/api/requests/${ID}/redactions-study`, cookie);
  console.log('Couverture :', study.data.coverage.map((c) =>
    `${c.avatar}/${c.offre}/${c.capture}: ${c.nbPublicites} pubs, angles=${c.angles.join('+')}, formats=${c.formats.join('+')}`).join('\n  '));
  assert(study.data.coverage.length === byPair.size, 'Tableau de couverture complet');

  // 2. Deuxième ouverture : aucune relance
  const second = await api(`/api/requests/${ID}/redactions-study`, cookie, {
    method: 'POST', body: JSON.stringify({ action: 'initial' }),
  });
  console.log('2e ouverture :', second.status, 'skipped=', second.data.skipped, 'warning=', second.data.warning || '(aucun)');
  assert(second.ok && second.data.skipped === true, 'Idempotence (skipped)');
  assert(!second.data.warning, 'Aucun avertissement sur ouverture inchangée');

  // 3. + 1 publicité sur un couple (angle/format différents)
  const firstKey = [...byPair.keys()][0];
  const beforeMore = ads.length;
  const more = await api(`/api/requests/${ID}/redactions-study`, cookie, {
    method: 'POST', body: JSON.stringify({ action: 'generate-more', pairKey: firstKey }),
  });
  console.log('+1 pub :', more.status, 'created=', more.data.created?.stableId, more.data.created?.data?.angle, more.data.created?.data?.format);
  assert(more.ok && more.data.created, 'Publicité supplémentaire créée');
  const elsAfterMore = (await api(`/api/requests/${ID}/workflow/redactions/elements`, cookie)).data.elements;
  assert(elsAfterMore.length === beforeMore + 1, 'Une seule publicité ajoutée');

  // 4. + HOOK / + BODY / + CTA sur la première publicité
  const target = elsAfterMore[0];
  const vH = await api(`/api/requests/${ID}/redactions-variants`, cookie, {
    method: 'POST', body: JSON.stringify({ action: 'add', elementId: target.id, kind: 'hook' }),
  });
  console.log('+ HOOK :', vH.status, vH.data.variant?.numero, '—', vH.data.variant?.difference);
  assert(vH.ok && vH.data.variant?.numero === 'H5' && vH.data.variant?.texte && vH.data.variant?.difference, '+ HOOK → H5 avec différence');
  const vB = await api(`/api/requests/${ID}/redactions-variants`, cookie, {
    method: 'POST', body: JSON.stringify({ action: 'add', elementId: target.id, kind: 'body' }),
  });
  console.log('+ BODY :', vB.status, vB.data.variant?.numero, '—', vB.data.variant?.difference);
  assert(vB.ok && vB.data.variant?.numero === 'B2', '+ BODY → B2');
  const vC = await api(`/api/requests/${ID}/redactions-variants`, cookie, {
    method: 'POST', body: JSON.stringify({ action: 'add', elementId: target.id, kind: 'cta' }),
  });
  console.log('+ CTA :', vC.status, vC.data.variant?.numero, '—', vC.data.variant?.difference);
  assert(vC.ok && vC.data.variant?.numero === 'C2', '+ CTA → C2');
  const elsAfterVariants = (await api(`/api/requests/${ID}/workflow/redactions/elements`, cookie)).data.elements;
  const targetAfter = elsAfterVariants.find((e) => e.id === target.id);
  assert(targetAfter.data.hooks.length === 5 && targetAfter.data.bodies.length === 2 && targetAfter.data.ctas.length === 2, 'Variantes enregistrées');
  assert(elsAfterVariants.filter((e) => e.id !== target.id).every((e, i) => JSON.stringify(e.data) === JSON.stringify(elsAfterMore.filter((x) => x.id !== target.id)[i].data)),
    'Aucun autre élément modifié');

  // 5. Suppression d'un hook actif → demande de remplacement, puis numéro jamais réutilisé
  const delActive = await api(`/api/requests/${ID}/redactions-variants`, cookie, {
    method: 'POST', body: JSON.stringify({ action: 'delete', elementId: target.id, kind: 'hook', numero: 'H1' }),
  });
  console.log('Suppression H1 actif :', delActive.status, 'choices=', (delActive.data.choices || []).join(','));
  assert(delActive.status === 409 && (delActive.data.choices || []).includes('H5'), 'Remplacement demandé pour élément actif');
  const delOk = await api(`/api/requests/${ID}/redactions-variants`, cookie, {
    method: 'POST', body: JSON.stringify({ action: 'delete', elementId: target.id, kind: 'hook', numero: 'H1', replacement: 'H5' }),
  });
  assert(delOk.ok, 'Suppression H1 avec remplacement H5');
  const vH6 = await api(`/api/requests/${ID}/redactions-variants`, cookie, {
    method: 'POST', body: JSON.stringify({ action: 'add', elementId: target.id, kind: 'hook' }),
  });
  console.log('+ HOOK après suppression :', vH6.data.variant?.numero);
  assert(vH6.ok && vH6.data.variant?.numero === 'H6', 'Numéro H1 jamais réutilisé (→ H6)');
  const delLast = await api(`/api/requests/${ID}/redactions-variants`, cookie, {
    method: 'POST', body: JSON.stringify({ action: 'delete', elementId: target.id, kind: 'cta', numero: 'C2' }),
  });
  assert(delLast.ok, 'Suppression CTA inactif');

  // 6. Protection des champs modifiés à la main lors d'une régénération ciblée
  const custom = '[CONFIRMÉ] Idée visuelle ajustée à la main pour le test E2E.';
  const manual = await api(`/api/requests/${ID}/workflow/redactions/elements/${target.id}`, cookie, {
    method: 'PATCH', body: JSON.stringify({ data: { ...targetAfter.data, ideeVisuelle: custom } }),
  });
  assert(manual.ok, 'Édition manuelle de la publicité');
  const regen = await api(`/api/requests/${ID}/redactions-study`, cookie, {
    method: 'POST', body: JSON.stringify({ action: 'regenerate', stableId: target.stableId }),
  });
  const targetRegen = (await api(`/api/requests/${ID}/workflow/redactions/elements`, cookie)).data.elements.find((e) => e.id === target.id);
  console.log('Régénération ciblée :', regen.status, 'protectedCount=', regen.data.protectedCount,
    'champ conservé=', targetRegen.data.ideeVisuelle === custom);
  assert(regen.ok && regen.data.protectedCount >= 1, 'Régénération ciblée avec champ protégé');
  assert(targetRegen.data.ideeVisuelle === custom, 'Champ humain conservé');
  assert(!!targetRegen.previousData, 'Entrée précédente enregistrée');

  // 7. Fiche modifiée → « Nouvelles données disponibles » + acquittement
  const offers = (await api(`/api/requests/${ID}/workflow/offres/elements`, cookie)).data.elements;
  const offer0 = offers[0];
  const originalOffer = JSON.stringify(offer0.data);
  const modOffer = await api(`/api/requests/${ID}/workflow/offres/elements/${offer0.id}`, cookie, {
    method: 'PATCH', body: JSON.stringify({ data: { ...offer0.data, contexteSupplementaire: 'Modification test rédactions' } }),
  });
  assert(modOffer.ok, 'Modification offre');
  const check = await api(`/api/requests/${ID}/redactions-study`, cookie, {
    method: 'POST', body: JSON.stringify({ action: 'initial' }),
  });
  console.log('Offre modifiée :', check.status, 'skipped=', check.data.skipped,
    'diff.modified=', (check.data.diff?.modified || []).join(','), 'warning=', check.data.warning || '(aucun)');
  assert(check.data.skipped === true, 'Aucune régénération automatique sur fiche modifiée');
  assert(String(check.data.warning).includes('Nouvelles données disponibles'), 'Avertissement « Nouvelles données disponibles »');
  const dismiss = await api(`/api/requests/${ID}/redactions-study`, cookie, {
    method: 'POST', body: JSON.stringify({ action: 'dismiss-warning' }),
  });
  assert(dismiss.ok && !dismiss.data.state?.warning, 'Avertissement acquitté');

  // 8. Verrou du contrôle final (10 questions) puis validation
  const badVal = await api(`/api/requests/${ID}/workflow/redactions`, cookie, {
    method: 'PATCH', body: JSON.stringify({ validate: true }),
  });
  console.log('Validation avant contrôle :', badVal.status, badVal.data.error || '');
  assert(badVal.status === 400, 'Validation bloquée sans contrôle final');
  for (let i = 1; i <= 10; i++) {
    const ctrl = await api(`/api/requests/${ID}/redactions-study`, cookie, {
      method: 'POST', body: JSON.stringify({ action: 'set-control', question: String(i), value: 'OUI' }),
    });
    assert(ctrl.ok, `set-control ${i}`);
  }
  const val = await api(`/api/requests/${ID}/workflow/redactions`, cookie, {
    method: 'PATCH', body: JSON.stringify({ validate: true }),
  });
  console.log('Validation après contrôle :', val.status, val.data.step?.status);
  assert(val.ok && val.data.step?.status === 'VALIDATED', 'Étape Rédactions validée');

  // 9. Versions + restauration studyJson
  const versions = await api(`/api/requests/${ID}/workflow/redactions/versions`, cookie);
  assert(versions.ok && versions.data.versions.length, 'Versions Rédactions');
  const withStudy = versions.data.versions.filter((v) => !!v.studyJson);
  console.log('Versions :', versions.data.versions.length, 'dont studyJson :', withStudy.length);
  assert(withStudy.length > 0, 'studyJson présent dans les versions');
  const restore = await api(`/api/requests/${ID}/workflow/redactions/versions`, cookie, {
    method: 'POST', body: JSON.stringify({ versionId: withStudy[0].id }),
  });
  console.log('Restauration version :', restore.status, restore.data.step?.status);
  assert(restore.ok, 'Restauration réussie');

  // 10. Nettoyage de la modification d'offre de test
  await api(`/api/requests/${ID}/workflow/offres/elements/${offer0.id}`, cookie, {
    method: 'PATCH', body: JSON.stringify({ data: JSON.parse(originalOffer) }),
  });
  await api(`/api/requests/${ID}/redactions-study`, cookie, {
    method: 'POST', body: JSON.stringify({ action: 'dismiss-warning' }),
  });
  console.log('\n✅ E2E RÉDACTIONS RÉUSSI');
}

main().catch((e) => { console.error('\n❌', e.message); process.exit(1); });
