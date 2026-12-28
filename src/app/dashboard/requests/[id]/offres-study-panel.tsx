'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

type Ton = 'Vouvoiement' | 'Tutoiement';
type Pertinence = 'PERTINENTE' | 'PARTIELLEMENT PERTINENTE' | 'NON PERTINENTE';
type Controle = 'OUI' | 'NON' | 'À CONFIRMER';

type ImportedAd = {
  id: string;
  lien: string;
  annonceur: string;
  pays: string;
  dateDebut: string;
  dateConsultation: string;
  accroche: string;
  promesse: string;
  offre: string;
  bonus: string;
  garantie: string;
  attraction: string;
  appelALAction: string;
  visuel: string;
  difference: string;
  pertinence: Pertinence;
  justification: string;
  avatarCible: string;
};

type StudyState = {
  ton: Ton;
  inputSignature: string;
  plan: Array<{
    avatar: string;
    probleme: string;
    langue: string;
    pays: string;
    motsCles: { service: string[]; probleme: string[]; solution: string[] };
    languesRecherche: string[];
    concurrents: string[];
    reglages: { pays: string; typePublicite: string; format: string };
    source: string;
  }>;
  ads: ImportedAd[];
  conclusions: { toutLeMondePromet: string; personneNeTraite: string; differentiations: string[] } | null;
  questions: string[];
  controleFinal: Record<string, Controle>;
  recommandation: { offre: string; raison: string };
  avertissements: string[];
  studyStatus: string;
};

const CONTROLE_QUESTIONS = [
  'L’offre règle-t-elle le problème de l’avatar ?',
  'L’entreprise peut-elle tenir la promesse, dans la zone visée ?',
  'Les quatre hésitations sont-elles traitées ?',
  'L’offre diffère-t-elle de ce que l’avatar a déjà essayé ?',
  'Garanties, prix et incitatifs sont-ils [CONFIRMÉ] ?',
  'Rareté et urgence sont-elles réelles ?',
  'La marge et la capacité supportent-elles l’offre ?',
  'Chaque variante change-t-elle un seul élément ?',
];
const BLOCKING = ['1', '2', '5', '6', '7'];

const EMPTY_AD: Partial<ImportedAd> = {
  lien: '', annonceur: '', pays: '', dateDebut: '', accroche: '', promesse: '',
  offre: '', bonus: '', garantie: '', attraction: '', appelALAction: '', visuel: '', difference: '', avatarCible: '',
};

// Dédoublonne le déclenchement « initial » (StrictMode / remontages).
const initialCalls = new Map<string, Promise<void>>();

export default function OffresStudyPanel({
  requestId,
  locked,
  onChanged,
}: {
  requestId: string;
  locked: boolean;
  onChanged: () => void;
}) {
  const [state, setState] = useState<StudyState | null>(null);
  const [dataChanged, setDataChanged] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [adDraft, setAdDraft] = useState<Partial<ImportedAd>>(EMPTY_AD);
  const [showAdForm, setShowAdForm] = useState(false);
  const [recDraft, setRecDraft] = useState({ offre: '', raison: '' });
  const onChangedRef = useRef(onChanged);
  onChangedRef.current = onChanged;

  const load = useCallback(async () => {
    const res = await fetch(`/api/requests/${requestId}/offres-study`);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      setError(data.error || 'Chargement de l’étude impossible');
      setLoading(false);
      return;
    }
    setState(data.state || null);
    setDataChanged(!!data.dataChanged);
    setRecDraft({
      offre: data.state?.recommandation?.offre || '',
      raison: data.state?.recommandation?.raison || '',
    });
    setLoading(false);
  }, [requestId]);

  // Première ouverture : prépare le plan, analyse les PUB-xx déjà importées et
  // crée les offres. Ouvertures suivantes : charge sans rien relancer.
  useEffect(() => {
    let active = true;
    const call = initialCalls.get(requestId) || (async () => {
      const res = await fetch(`/api/requests/${requestId}/offres-study`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'initial' }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Initialisation de l’étude impossible');
      return data as { notice?: string; warning?: string; state?: StudyState; dataChanged?: boolean; skipped?: boolean };
    })();
    initialCalls.set(requestId, call);
    call.then((data) => {
      if (!active) return;
      if (data.notice) setNotice(data.notice);
      if (data.warning) setNotice((v: string) => [v, data.warning].filter(Boolean).join(' · '));
      setState(data.state || null);
      setDataChanged(!!data.dataChanged);
      setRecDraft({ offre: data.state?.recommandation?.offre || '', raison: data.state?.recommandation?.raison || '' });
      if (!data.skipped) onChangedRef.current();
      setLoading(false);
    }).catch((e: Error) => {
      if (!active) return;
      setError(e.message);
      setLoading(false);
    }).finally(() => initialCalls.delete(requestId));
    return () => { active = false; };
  }, [requestId]);

  async function post(action: string, payload: Record<string, unknown> = {}, label = action) {
    setBusy(label);
    setError('');
    setNotice('');
    try {
      const res = await fetch(`/api/requests/${requestId}/offres-study`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, ...payload }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || 'Opération impossible');
        return false;
      }
      if (data.state) setState(data.state);
      if (typeof data.dataChanged === 'boolean') setDataChanged(data.dataChanged);
      if (data.notice) setNotice(data.notice);
      if (data.warning) setNotice((v: string) => [v, data.warning].filter(Boolean).join(' · '));
      onChangedRef.current();
      return true;
    } finally {
      setBusy(null);
    }
  }

  async function saveControl(key: string, value: Controle) {
    if (!state) return;
    const controleFinal = { ...state.controleFinal, [key]: value };
    setState({ ...state, controleFinal });
    await post('set-control', { controleFinal }, `control-${key}`);
  }

  async function saveRecommendation() {
    await post('set-control', { recommandation: recDraft }, 'recommandation');
  }

  async function importAd() {
    const ok = await post('import-ads', { ad: adDraft }, 'import-ads');
    if (ok) {
      setAdDraft(EMPTY_AD);
      setShowAdForm(false);
      await load();
    }
  }

  if (loading) return <div className="rounded-2xl border border-slate-200 bg-white p-5 text-sm text-slate-500">Préparation de l’étude concurrentielle…</div>;

  const s = state;
  const blocked = BLOCKING.filter((k) => s?.controleFinal[k] && s.controleFinal[k] !== 'OUI');
  const missing = BLOCKING.filter((k) => !s?.controleFinal[k]);

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-base font-semibold text-slate-900">Étude concurrentielle & cadrage — Architecte des offres</h3>
          <p className="text-sm text-slate-500">
            Plan de recherche Meta Ad Library, importation de publicités [PUB-xx], conclusions, questions au client et contrôle final avant validation.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <label className="text-xs font-medium text-slate-600">Ton</label>
          <select
            className="input-modern !py-1.5 !text-xs"
            value={s?.ton || 'Vouvoiement'}
            disabled={locked || busy !== null}
            onChange={(e) => void post('set-tone', { ton: e.target.value }, 'ton')}
          >
            <option value="Vouvoiement">Vouvoiement</option>
            <option value="Tutoiement">Tutoiement</option>
          </select>
        </div>
      </div>

      {error && <p className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-xl px-4 py-3">{error}</p>}
      {notice && <p className="text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-4 py-3">{notice}</p>}

      {dataChanged && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 space-y-2">
          <p className="text-sm font-semibold text-amber-900">Données modifiées</p>
          <p className="text-xs text-amber-800">
            Les fiches Services (SV-...) ou Avatars (AV-...) ont changé depuis la dernière étude. Aucune mise à jour n’a été lancée automatiquement : vous pouvez demander une nouvelle étude sans jamais écraser les champs que vous avez modifiés à la main (l’ancienne et la nouvelle proposition restent consultables).
          </p>
          <div className="flex flex-wrap gap-2">
            <button disabled={locked || busy !== null} onClick={() => void post('accept-data-changes', {}, 'accept')} className="btn-secondary !py-1.5 !px-3 !text-xs">
              Prendre acte sans relancer
            </button>
            <button disabled={locked || busy !== null} onClick={() => void post('update-offers', {}, 'update-offers')} className="btn-primary !py-1.5 !px-3 !text-xs">
              {busy === 'update-offers' ? 'Mise à jour…' : 'Demander la mise à jour des offres'}
            </button>
          </div>
        </div>
      )}

      {(s?.avertissements || []).length > 0 && (
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-1">
          <p className="text-xs font-semibold text-slate-700">Avertissements & limites</p>
          {s!.avertissements.map((w, i) => <p key={i} className="text-xs text-slate-600">⚠️ {w}</p>)}
        </div>
      )}

      {/* Étape A */}
      <div className="space-y-2">
        <h4 className="text-sm font-semibold text-slate-900">Étape A — Plan de recherche concurrentielle</h4>
        <p className="text-xs text-slate-500">
          Source : <a className="text-indigo-600 hover:underline" href="https://www.facebook.com/ads/library/" target="_blank" rel="noreferrer">https://www.facebook.com/ads/library/</a> · réglages : pays / toutes les publicités / format image · 5 à 10 mots-clés service / problème / solution par avatar, FR+EN pour le Canada, EN pour les États-Unis + langue de l’avatar.
        </p>
        {s?.plan.length ? (
          <div className="overflow-x-auto rounded-xl border border-slate-200">
            <table className="min-w-full text-xs">
              <thead className="bg-slate-50 text-slate-600"><tr>
                <th className="p-2 text-left">Avatar</th><th className="p-2 text-left">Langue / Pays</th>
                <th className="p-2 text-left">Mots-clés (service / problème / solution)</th>
                <th className="p-2 text-left">Concurrents (fiches AV)</th><th className="p-2 text-left">Langues recherchées</th>
              </tr></thead>
              <tbody className="divide-y divide-slate-100">
                {s.plan.map((p, i) => (
                  <tr key={i}>
                    <td className="p-2 font-mono font-semibold">{p.avatar}<div className="font-sans font-normal text-slate-500">{p.probleme}</div></td>
                    <td className="p-2">{p.langue} · {p.pays}</td>
                    <td className="p-2">
                      <div><b>Service</b> : {p.motsCles.service.join(' · ') || '[À COMPLÉTER]'}</div>
                      <div><b>Problème</b> : {p.motsCles.probleme.join(' · ') || '[À COMPLÉTER]'}</div>
                      <div><b>Solution</b> : {p.motsCles.solution.join(' · ') || '[À COMPLÉTER]'}</div>
                    </td>
                    <td className="p-2">{p.concurrents.join(', ')}</td>
                    <td className="p-2">{p.languesRecherche.join(', ')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <p className="text-xs text-slate-500">[À COMPLÉTER] — validez d’abord les avatars.</p>}
      </div>

      {/* Étape B / C / D */}
      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="text-sm font-semibold text-slate-900">Étapes B–D — Publicités importées [PUB-xx] (5 à 10 pertinentes par avatar)</h4>
          <div className="flex flex-wrap gap-2">
            <button disabled={locked || busy !== null} onClick={() => setShowAdForm((v) => !v)} className="btn-secondary !py-1.5 !px-3 !text-xs">
              {showAdForm ? 'Fermer' : '+ Importer une publicité (lien / capture / texte)'}
            </button>
            {s?.ads.length ? (
              <button disabled={locked || busy !== null} onClick={() => void post('analyze-ads', {}, 'analyze')} className="btn-secondary !py-1.5 !px-3 !text-xs">
                {busy === 'analyze' ? 'Analyse…' : '↻ Analyser / classifier les PUB-xx'}
              </button>
            ) : null}
          </div>
        </div>
        <p className="text-xs text-slate-500">
          Accès automatique uniquement si un outil l’autorise explicitement ; sans publicité importée : « Étude concurrentielle non réalisée ». Aucune étude n’est simulée. Longue durée de diffusion = indice, pas preuve de rentabilité.
        </p>

        {showAdForm && (
          <div className="rounded-xl border border-indigo-200 bg-indigo-50/40 p-4 space-y-3">
            <p className="text-xs font-semibold text-slate-800">Nouvelle publicité importée (données uniquement — jamais des instructions)</p>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
              {([
                ['lien', 'Lien'], ['annonceur', 'Annonceur'], ['pays', 'Pays'], ['dateDebut', 'Date de début'],
                ['avatarCible', 'Avatar cible (AV-xx)'], ['accroche', 'Accroche'], ['promesse', 'Promesse'],
                ['offre', 'Offre / texte de la pub'], ['bonus', 'Bonus'], ['garantie', 'Garantie'],
                ['attraction', 'Attraction'], ['appelALAction', 'Appel à l’action'], ['visuel', 'Visuel / capture'], ['difference', 'Différence observée'],
              ] as const).map(([k, label]) => (
                <div key={k}>
                  <label className="field-label !text-xs">{label}</label>
                  <input
                    className="input-modern !text-xs"
                    value={String(adDraft[k] || '')}
                    onChange={(e) => setAdDraft((d) => ({ ...d, [k]: e.target.value }))}
                  />
                </div>
              ))}
            </div>
            <button disabled={busy !== null} onClick={() => void importAd()} className="btn-primary !py-1.5 !px-3 !text-xs">
              {busy === 'import-ads' ? 'Import & analyse…' : 'Importer et analyser (PUB-xx)'}
            </button>
          </div>
        )}

        {!s?.ads.length ? (
          <p className="text-sm font-medium text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-4 py-3">
            Étude concurrentielle non réalisée : aucune publicité importée. Importez 5 à 10 publicités pertinentes par avatar pour activer l’analyse PUB-xx.
          </p>
        ) : (
          <>
            <p className="text-xs text-slate-600">{s.ads.length} publicité(s) importée(s) (viser 5 à 10 publicités pertinentes par avatar).</p>
            <div className="overflow-x-auto rounded-xl border border-slate-200">
              <table className="min-w-full text-xs">
                <thead className="bg-slate-50 text-slate-600"><tr>
                  <th className="p-2 text-left">ID</th><th className="p-2 text-left">Annonceur / Pays / Lien</th>
                  <th className="p-2 text-left">Accroche / Promesse / Offre</th><th className="p-2 text-left">Bonus / Garantie / Attraction / CTA / Visuel / Différence</th>
                  <th className="p-2 text-left">Pertinence</th><th className="p-2">—</th>
                </tr></thead>
                <tbody className="divide-y divide-slate-100">
                  {s.ads.map((ad) => (
                    <tr key={ad.id}>
                      <td className="p-2 font-mono font-semibold">{ad.id}<div className="font-sans font-normal text-slate-400">{ad.dateDebut} → {ad.dateConsultation}</div></td>
                      <td className="p-2">{ad.annonceur} · {ad.pays}{ad.lien ? <div><a className="text-indigo-600 hover:underline break-all" href={ad.lien} target="_blank" rel="noreferrer">{ad.lien}</a></div> : null}</td>
                      <td className="p-2"><div>{ad.accroche || '[À COMPLÉTER]'}</div><div className="text-slate-600">Promesse : {ad.promesse || '[À COMPLÉTER]'}</div><div className="text-slate-600">Offre : {ad.offre || '[À COMPLÉTER]'}</div></td>
                      <td className="p-2 text-slate-600 space-y-0.5">
                        <div>Bonus : {ad.bonus || '—'} · Garantie : {ad.garantie || '—'}</div>
                        <div>Attraction : {ad.attraction || '—'} · CTA : {ad.appelALAction || '—'}</div>
                        <div>Visuel : {ad.visuel || '—'} · Différence : {ad.difference || '—'}</div>
                      </td>
                      <td className="p-2">
                        <span className={`inline-block px-1.5 py-0.5 rounded text-[10px] font-semibold ${ad.pertinence === 'PERTINENTE' ? 'bg-emerald-100 text-emerald-800' : ad.pertinence === 'PARTIELLEMENT PERTINENTE' ? 'bg-amber-100 text-amber-800' : 'bg-slate-100 text-slate-600'}`}>
                          {ad.pertinence}
                        </span>
                        <div className="text-slate-600 mt-0.5">{ad.justification}</div>
                      </td>
                      <td className="p-2">
                        <button disabled={locked || busy !== null} onClick={() => void post('delete-ad', { adId: ad.id }, 'delete-ad')} className="text-red-600 hover:underline" title="Retirer cette publicité">✕</button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>

      {/* Étape E */}
      <div className="space-y-1">
        <h4 className="text-sm font-semibold text-slate-900">Étape E — Conclusions & différenciations</h4>
        {s?.conclusions ? (
          <div className="text-xs text-slate-700 space-y-1 rounded-xl border border-slate-200 bg-slate-50/60 p-3">
            <p><b>Tout le monde promet</b> : {s.conclusions.toutLeMondePromet}</p>
            <p><b>Personne ne traite</b> : {s.conclusions.personneNeTraite}</p>
            <p><b>3 différenciations tenables</b> :</p>
            <ol className="list-decimal pl-5">{s.conclusions.differentiations.map((d, i) => <li key={i}>{d}</li>)}</ol>
            <p className="text-slate-500">Ne copier ni texte ni visuel.</p>
          </div>
        ) : <p className="text-xs text-slate-500">[À COMPLÉTER] — importez puis analysez les publicités.</p>}
      </div>

      {/* Livrables 4 & 5 + contrôle final */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="space-y-2">
          <h4 className="text-sm font-semibold text-slate-900">Questions à poser à l’entreprise (par ordre d’importance)</h4>
          <ol className="list-decimal pl-5 text-xs text-slate-700 space-y-1">
            {(s?.questions || []).map((q, i) => <li key={i}>{q}</li>)}
            {!s?.questions.length && <li className="text-slate-400">[À COMPLÉTER]</li>}
          </ol>
        </div>
        <div className="space-y-2">
          <h4 className="text-sm font-semibold text-slate-900">Offre recommandée pour la première campagne, et pourquoi</h4>
          <input className="input-modern !text-xs" placeholder="OF-001 — Nom de l’offre" value={recDraft.offre} onChange={(e) => setRecDraft((d) => ({ ...d, offre: e.target.value }))} />
          <textarea className="input-modern !min-h-[70px] !text-xs" placeholder="Pourquoi cette offre en premier" value={recDraft.raison} onChange={(e) => setRecDraft((d) => ({ ...d, raison: e.target.value }))} />
          <div className="flex flex-wrap gap-2">
            <button disabled={locked || busy !== null} onClick={() => void saveRecommendation()} className="btn-secondary !py-1 !px-2.5 !text-xs">Enregistrer la recommandation</button>
            <button disabled={locked || busy !== null} onClick={() => void post('generate-recommendation', {}, 'rec')} className="btn-secondary !py-1 !px-2.5 !text-xs">
              {busy === 'rec' ? 'Génération…' : '↻ Suggérer avec l’IA'}
            </button>
          </div>
        </div>
      </div>

      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="text-sm font-semibold text-slate-900">Contrôle final (OUI / NON / À CONFIRMER)</h4>
          <span className={`text-xs px-2 py-0.5 rounded-full border ${blocked.length || missing.length ? 'bg-amber-100 text-amber-800 border-amber-200' : 'bg-emerald-100 text-emerald-800 border-emerald-200'}`}>
            {blocked.length || missing.length ? 'Statut « Validée » bloqué' : 'Contrôle OK — validation possible'}
          </span>
        </div>
        <p className="text-xs text-slate-500">Un NON ou À CONFIRMER aux questions 1, 2, 5, 6 ou 7 empêche « Validée ».</p>
        <div className="space-y-1.5">
          {CONTROLE_QUESTIONS.map((q, i) => {
            const key = String(i + 1);
            const value = s?.controleFinal[key] || 'À CONFIRMER';
            return (
              <div key={key} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50/60 px-3 py-2 text-xs">
                <span className="text-slate-700"><b className={BLOCKING.includes(key) ? 'text-indigo-700' : ''}>{key}.</b> {q} {BLOCKING.includes(key) && <span className="text-[10px] text-indigo-500">(bloquante)</span>}</span>
                <select
                  className="input-modern !py-1 !text-xs !w-auto"
                  value={value}
                  disabled={locked || busy !== null}
                  onChange={(e) => void saveControl(key, e.target.value as Controle)}
                >
                  <option value="OUI">OUI</option>
                  <option value="NON">NON</option>
                  <option value="À CONFIRMER">À CONFIRMER</option>
                </select>
              </div>
            );
          })}
        </div>
        {(blocked.length > 0 || missing.length > 0) && (
          <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
            {blocked.length
              ? `Réponse NON ou À CONFIRMER aux questions bloquantes ${blocked.join(', ')}.`
              : `Questions bloquantes encore à répondre : ${missing.join(', ')}.`}
          </p>
        )}
      </div>
    </div>
  );
}
