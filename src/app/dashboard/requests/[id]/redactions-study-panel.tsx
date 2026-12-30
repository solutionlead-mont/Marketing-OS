'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

type Controle = 'OUI' | 'NON';

type RedactionState = {
  inputSignature: string;
  pairSignatures: Record<string, string>;
  variantCounters: Record<string, Record<'H' | 'B' | 'C', number>>;
  controleFinal: Record<string, Controle>;
  warning?: string | null;
  updatedAt?: string;
};

type CoverageRow = {
  key: string;
  avatar: string;
  offre: string;
  capture: string;
  nbPublicites: number;
  angles: string[];
  formats: string[];
  manque: string | null;
};

type AdItem = {
  id: string;
  stableId: string;
  data: {
    numeroPublicite?: string;
    avatarCible?: string;
    offreCible?: string;
    captureCible?: string;
    angle?: string;
    format?: string;
    langue?: string;
    priorite?: string;
    combinaisonActive?: string;
    hooks?: { numero: string; texte: string; difference?: string }[];
    bodies?: { numero: string; texte: string; difference?: string }[];
    ctas?: { numero: string; texte: string; difference?: string }[];
    recommandationLancement?: string;
    aCompleter?: string[];
    versionAssemblee?: string;
  };
};

type InitialResult = {
  skipped?: boolean;
  createdCount?: number;
  state?: RedactionState;
  warning?: string;
  apiError?: string;
  diff?: { added: string[]; modified: string[]; removed: string[] };
};

const CONTROLE_QUESTIONS = [
  'Une seule douleur du début à la fin ?',
  'Les angles d’un même avatar sont-ils réellement différents ?',
  'Hook, body et CTA sont-ils séparés et numérotés ?',
  'Chaque hook fonctionne-t-il avec le body et le CTA ?',
  'Les longueurs du format sont-elles respectées ?',
  'Le texte principal suit-il l’ordre P.P.S. ?',
  'La promesse est-elle identique dans l’annonce, l’offre et la capture ?',
  'Le CTA et le bouton correspondent-ils à la capture ?',
  'Preuves, garanties et conditions sont-elles [CONFIRMÉ] ?',
  'Les règles Meta connues sont-elles respectées ?',
];

const ANGLE_ORDER = [
  'Conséquences', 'Frustration quotidienne', 'Erreur fréquente', 'Coût de l’inaction',
  'Idée reçue', 'Mauvaise expérience passée', 'Déclencheur', 'Résultat souhaité',
  'Méthode différenciante', 'Objection', 'Offre', 'Preuve',
];
const FORMAT_ORDER = ['Image statique', 'Vidéo courte', 'Vidéo explicative', 'Carrousel'];
const byAngleThenFormat = (a: AdItem, b: AdItem) =>
  (ANGLE_ORDER.indexOf(String(a.data.angle)) < 0 ? 99 : ANGLE_ORDER.indexOf(String(a.data.angle))) -
  (ANGLE_ORDER.indexOf(String(b.data.angle)) < 0 ? 99 : ANGLE_ORDER.indexOf(String(b.data.angle))) ||
  (FORMAT_ORDER.indexOf(String(a.data.format)) < 0 ? 99 : FORMAT_ORDER.indexOf(String(a.data.format))) -
  (FORMAT_ORDER.indexOf(String(b.data.format)) < 0 ? 99 : FORMAT_ORDER.indexOf(String(b.data.format)));

const initialCalls = new Map<string, Promise<InitialResult>>();

export default function RedactionsStudyPanel({
  requestId,
  locked,
  onChanged,
}: {
  requestId: string;
  locked: boolean;
  onChanged: (adsChanged?: boolean) => void | Promise<void>;
}) {
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [state, setState] = useState<RedactionState | null>(null);
  const [coverage, setCoverage] = useState<CoverageRow[]>([]);
  const [ads, setAds] = useState<AdItem[]>([]);
  const [warningText, setWarningText] = useState<string | null>(null);
  const [deletePrompt, setDeletePrompt] = useState<{ elementId: string; kind: string; numero: string; choices: string[] } | null>(null);
  const onChangedRef = useRef(onChanged);
  onChangedRef.current = onChanged;

  const load = useCallback(async () => {
    const [studyRes, elsRes] = await Promise.all([
      fetch(`/api/requests/${requestId}/redactions-study`),
      fetch(`/api/requests/${requestId}/workflow/redactions/elements`),
    ]);
    const data = await studyRes.json().catch(() => ({}));
    const els = await elsRes.json().catch(() => ({}));
    if (studyRes.ok) {
      setState(data.state || null);
      setCoverage(data.coverage || []);
      setWarningText(data.warning || null);
    }
    if (elsRes.ok) setAds(els.elements || []);
  }, [requestId]);

  useEffect(() => {
    let active = true;
    const call = (async () => {
      const res = await fetch(`/api/requests/${requestId}/redactions-study`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'initial' }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Initialisation des rédactions impossible');
      return data as InitialResult;
    })();
    initialCalls.set(requestId, call);
    call.then(async (data) => {
      if (!active) return;
      if (data.warning) setNotice(data.warning);
      if (data.apiError) setError(data.apiError);
      if (data.state) setState(data.state);
      if (!data.skipped) await onChangedRef.current(true);
      await load();
      setLoading(false);
    }).catch((e: Error) => {
      if (!active) return;
      setError(e.message);
      setLoading(false);
    }).finally(() => initialCalls.delete(requestId));
    return () => { active = false; };
  }, [requestId, load]);

  async function post(action: string, payload: Record<string, unknown> = {}, label = action) {
    setBusy(label);
    setError('');
    setNotice('');
    try {
      const res = await fetch(`/api/requests/${requestId}/redactions-study`, {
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
      if (data.warning) setNotice(data.warning);
      if (data.apiError) setError(data.apiError);
      if (action !== 'set-control') await load();
      await onChangedRef.current(action !== 'set-control' && action !== 'dismiss-warning');
      return true;
    } finally {
      setBusy(null);
    }
  }

  async function postVariant(action: 'add' | 'delete', payload: Record<string, unknown>, label: string) {
    setBusy(label);
    setError('');
    setNotice('');
    try {
      const res = await fetch(`/api/requests/${requestId}/redactions-variants`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, ...payload }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (action === 'delete' && data.choices) {
          setDeletePrompt({
            elementId: String(payload.elementId),
            kind: String(payload.kind),
            numero: String(payload.numero),
            choices: data.choices.map(String),
          });
        } else {
          setError(data.error || 'Opération impossible');
        }
        return false;
      }
      setDeletePrompt(null);
      if (data.variant) {
        setNotice(`${data.variant.numero} : ${data.variant.texte}${data.variant.difference ? ` — ${data.variant.difference}` : ''}`);
      }
      await load();
      await onChangedRef.current(true);
      return true;
    } finally {
      setBusy(null);
    }
  }

  async function deleteAd(elementId: string) {
    setBusy(`del-${elementId}`);
    setError('');
    try {
      const res = await fetch(`/api/requests/${requestId}/workflow/redactions/elements/${elementId}`, { method: 'DELETE' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) setError(data.error || 'Suppression impossible');
      await load();
      await onChangedRef.current(true);
    } finally {
      setBusy(null);
    }
  }

  async function saveControl(key: string, value: Controle) {
    if (!state) return;
    setState({ ...state, controleFinal: { ...state.controleFinal, [key]: value } });
    await post('set-control', { question: key, value }, `control-${key}`);
  }

  if (loading) {
    return <div className="rounded-2xl border border-slate-200 bg-white p-5 text-sm text-slate-500">Préparation des rédactions (Architecte publicitaire)…</div>;
  }

  const s = state;
  const blocked = CONTROLE_QUESTIONS.map((_, i) => String(i + 1)).filter((k) => s?.controleFinal[k] && s.controleFinal[k] !== 'OUI');
  const missing = CONTROLE_QUESTIONS.map((_, i) => String(i + 1)).filter((k) => !s?.controleFinal[k]);
  const aCompleter = [...new Set(ads.flatMap((a) => a.data.aCompleter || []))];
  const recommandations = ads.map((a) => a.data.recommandationLancement).filter(Boolean);

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-base font-semibold text-slate-900">Rédactions — Architecte publicitaire (P.P.S.)</h3>
          <p className="text-sm text-slate-500">
            2 publicités minimum par couple avatar + offre, 2 angles réellement différents, 1 seul problème central. Hook / Body / CTA enregistrés séparément. Première ouverture automatique, sans relance à chaque visite.
          </p>
        </div>
        <button
          disabled={locked || busy !== null}
          onClick={() => void post('generate-missing', {}, 'check')}
          className="btn-secondary !py-1.5 !px-3 !text-xs"
          title="Génère uniquement les publicités manquantes pour les nouveaux couples"
        >
          {busy === 'check' ? 'Vérification…' : '↻ Générer ce qui manque'}
        </button>
      </div>

      {error && <p className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-xl px-4 py-3">{error}</p>}
      {notice && <p className="text-sm text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-xl px-4 py-3">{notice}</p>}

      {warningText && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 space-y-2">
          <p className="text-sm font-semibold text-amber-900">Nouvelles données disponibles</p>
          <p className="text-xs text-amber-800">{warningText}</p>
          <button disabled={locked || busy !== null} onClick={() => void post('dismiss-warning', {}, 'dismiss')} className="btn-secondary !py-1 !px-2.5 !text-xs">
            Ignorer l’avertissement
          </button>
        </div>
      )}

      <div className="space-y-2">
        <h4 className="text-sm font-semibold text-slate-900">Tableau de couverture ({ads.length} publicité(s) pour {coverage.length} couple(s))</h4>
        {!coverage.length ? (
          <p className="text-xs text-slate-500">Aucun couple avatar + offre + capture disponible : validez d’abord les étapes Avatars, Offres et Captures.</p>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-slate-200">
            <table className="min-w-full text-xs">
              <thead className="bg-slate-50 text-slate-600"><tr>
                <th className="p-2 text-left">Avatar</th><th className="p-2 text-left">Offre</th><th className="p-2 text-left">Capture</th>
                <th className="p-2 text-left">Pubs</th><th className="p-2 text-left">Angles</th><th className="p-2 text-left">Formats</th><th className="p-2">Action</th>
              </tr></thead>
              <tbody className="divide-y divide-slate-100">
                {coverage.map((row) => (
                  <tr key={row.key}>
                    <td className="p-2 font-mono font-semibold">{row.avatar}</td>
                    <td className="p-2">{row.offre}</td>
                    <td className="p-2">{row.capture}</td>
                    <td className="p-2">{row.nbPublicites}{row.manque ? <span className="ml-1 text-amber-700">({row.manque})</span> : null}</td>
                    <td className="p-2">{row.angles.join(', ') || '—'}</td>
                    <td className="p-2">{row.formats.join(', ') || '—'}</td>
                    <td className="p-2">
                      <button
                        disabled={locked || busy !== null}
                        onClick={() => void post('generate-more', { pairKey: row.key }, `more-${row.key}`)}
                        className="text-indigo-600 hover:underline"
                      >
                        {busy === `more-${row.key}` ? '…' : '+ 1 pub'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {ads.length > 0 && (
        <div className="space-y-3">
          <h4 className="text-sm font-semibold text-slate-900">Fiches publicités — hooks / bodies / CTAs</h4>
          {[...ads].sort(byAngleThenFormat).map((ad) => {
            const groups: { kind: 'hook' | 'body' | 'cta'; label: string; list: AdItem['data']['hooks'] }[] = [
              { kind: 'hook', label: '+ HOOK', list: ad.data.hooks || [] },
              { kind: 'body', label: '+ BODY', list: ad.data.bodies || [] },
              { kind: 'cta', label: '+ CTA', list: ad.data.ctas || [] },
            ];
            return (
              <div key={ad.id} className="rounded-xl border border-slate-200 bg-slate-50/60 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs font-semibold text-slate-900">
                    {ad.data.numeroPublicite} · {ad.stableId} · {ad.data.avatarCible} / {ad.data.offreCible} / {ad.data.captureCible} · {ad.data.angle} · {ad.data.format} · {ad.data.langue}
                    <span className="ml-2 font-normal text-slate-500">active : {ad.data.combinaisonActive}</span>
                  </div>
                  <div className="flex items-center gap-3 text-xs">
                    <button
                      disabled={locked || busy !== null}
                      onClick={() => void post('regenerate', { stableId: ad.stableId }, `regen-${ad.stableId}`)}
                      className="text-indigo-600 hover:underline"
                    >
                      {busy === `regen-${ad.stableId}` ? '…' : '↻ Régénérer'}
                    </button>
                    <button
                      disabled={locked || busy !== null}
                      onClick={() => void deleteAd(ad.id)}
                      className="text-red-600 hover:underline"
                    >
                      Supprimer
                    </button>
                  </div>
                </div>
                <div className="grid gap-3 md:grid-cols-3">
                  {groups.map((g) => (
                    <div key={g.kind} className="rounded-lg border border-slate-200 bg-white p-3 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-slate-700 uppercase">{g.kind}</span>
                        <button
                          disabled={locked || busy !== null}
                          onClick={() => void postVariant('add', { elementId: ad.id, kind: g.kind }, `add-${ad.id}-${g.kind}`)}
                          className="text-xs text-indigo-600 hover:underline"
                        >
                          {busy === `add-${ad.id}-${g.kind}` ? '…' : g.label}
                        </button>
                      </div>
                      {(g.list || []).map((v) => (
                        <div key={v.numero} className="text-xs border-t border-slate-100 pt-1.5">
                          <div className="flex items-start justify-between gap-1">
                            <span className="font-mono font-semibold text-indigo-700">{v.numero}</span>
                            <button
                              disabled={locked || busy !== null}
                              onClick={() => void postVariant('delete', { elementId: ad.id, kind: g.kind, numero: v.numero }, `del-${ad.id}-${v.numero}`)}
                              className="text-red-500 hover:underline"
                              title="Supprimer cet élément (numéro jamais réutilisé)"
                            >
                              ✕
                            </button>
                          </div>
                          <p className="text-slate-700">{v.texte}</p>
                          {v.difference && <p className="text-[11px] text-slate-400">{v.difference}</p>}
                        </div>
                      ))}
                    </div>
                  ))}
                </div>
                {ad.data.versionAssemblee && (
                  <details className="text-xs text-slate-600">
                    <summary className="cursor-pointer font-semibold text-slate-800">Version assemblée prête à copier ({ad.data.combinaisonActive})</summary>
                    <pre className="mt-2 whitespace-pre-wrap rounded-lg bg-white border border-slate-200 p-3 text-[11px] text-slate-700">{ad.data.versionAssemblee}</pre>
                  </details>
                )}
              </div>
            );
          })}
        </div>
      )}

      {deletePrompt && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 space-y-2 text-xs">
          <p className="font-semibold text-amber-900">{deletePrompt.numero} est actif : choisissez l’élément qui le remplace.</p>
          <div className="flex flex-wrap gap-2">
            {deletePrompt.choices.map((choice) => (
              <button
                key={choice}
                disabled={locked || busy !== null}
                onClick={() => void postVariant('delete', {
                  elementId: deletePrompt.elementId,
                  kind: deletePrompt.kind,
                  numero: deletePrompt.numero,
                  replacement: choice,
                }, `repl-${choice}`)}
                className="btn-secondary !py-1 !px-2.5 !text-xs"
              >
                {choice}
              </button>
            ))}
            <button onClick={() => setDeletePrompt(null)} className="text-slate-500 underline">Annuler</button>
          </div>
        </div>
      )}

      {recommandations.length > 0 && (
        <div className="rounded-xl border border-indigo-200 bg-indigo-50/60 p-4 text-xs text-indigo-900 space-y-1">
          <p className="font-semibold">Publicités à lancer en premier (1 ou 2 par campagne + pourquoi)</p>
          {recommandations.map((r, i) => <p key={i}>{r}</p>)}
        </div>
      )}

      {aCompleter.length > 0 && (
        <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-4 text-xs text-amber-900 space-y-1">
          <p className="font-semibold">Liste des [À COMPLÉTER]</p>
          <ul className="list-disc pl-5">{aCompleter.map((t, i) => <li key={i}>{t}</li>)}</ul>
        </div>
      )}

      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="text-sm font-semibold text-slate-900">Contrôle final (10 questions : OUI / NON)</h4>
          <span className={`text-xs px-2 py-0.5 rounded-full border ${blocked.length || missing.length ? 'bg-amber-100 text-amber-800 border-amber-200' : 'bg-emerald-100 text-emerald-800 border-emerald-200'}`}>
            {blocked.length || missing.length ? 'Statut « Validée » bloqué' : 'Contrôle OK — validation possible'}
          </span>
        </div>
        <p className="text-xs text-slate-500">Corrigez chaque NON : toutes les questions doivent répondre OUI avant de valider l’étape « Rédactions ».</p>
        <div className="space-y-1.5">
          {CONTROLE_QUESTIONS.map((q, i) => {
            const key = String(i + 1);
            return (
              <div key={key} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50/60 px-3 py-2 text-xs">
                <span className="text-slate-700"><b className="text-indigo-700">{key}.</b> {q}</span>
                <select
                  className="input-modern !py-1 !text-xs !w-auto"
                  value={s?.controleFinal[key] || ''}
                  disabled={locked || busy !== null}
                  onChange={(e) => void saveControl(key, e.target.value as Controle)}
                >
                  <option value="">À répondre</option>
                  <option value="OUI">OUI</option>
                  <option value="NON">NON</option>
                </select>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
