'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

type Controle = 'OUI' | 'NON' | 'À CONFIRMER';

type CaptureState = {
  inputSignature: string;
  offerSignatures: Record<string, string>;
  controleFinal: Record<string, Controle>;
  warning?: string | null;
  updatedAt?: string;
};

type InitialResult = {
  skipped?: boolean;
  createdCount?: number;
  state?: CaptureState;
  warning?: string;
  notice?: string;
  apiError?: string;
  diff?: { added: string[]; modified: string[]; removed: string[] };
};

type OfferSummary = {
  stableId: string;
  numeroOffre: string;
  langues: string;
  offreCible?: string;
  type?: string;
  codeArchitecture?: string;
};

const CONTROLE_QUESTIONS = [
  'L’architecture correspond-elle à l’offre associée ?',
  'Le choix du parcours (Lead Form ou Tunnel) est-il justifié ?',
  'Le contenu correspond-il à l’avatar ciblé et à sa langue ?',
  'Le message est-il cohérent avec la promesse commerciale de l’offre ?',
  'Les questions permettent-elles une qualification pertinente ?',
  'Les coordonnées demandées sont-elles nécessaires ?',
  'Le CTA correspond-il à l’action attendue ?',
  'Le tunnel présente-t-il une progression logique (opt-in → réservation) ?',
  'La VSL traite-t-elle les objections importantes de l’avatar ?',
  'Les preuves et garanties mentionnées sont-elles vérifiables ?',
];

const initialCalls = new Map<string, Promise<InitialResult>>();

export default function CapturesStudyPanel({
  requestId,
  locked,
  onChanged,
}: {
  requestId: string;
  locked: boolean;
  onChanged: (capturesRegenerated?: boolean) => void | Promise<void>;
}) {
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [state, setState] = useState<CaptureState | null>(null);
  const [offers, setOffers] = useState<OfferSummary[]>([]);
  const [captures, setCaptures] = useState<OfferSummary[]>([]);
  const onChangedRef = useRef(onChanged);
  onChangedRef.current = onChanged;

  const load = useCallback(async () => {
    const res = await fetch(`/api/requests/${requestId}/captures-study`);
    const data = await res.json().catch(() => ({}));
    if (res.ok) {
      setState(data.state || null);
      setOffers(data.offers || []);
      setCaptures(data.captures || []);
    }
  }, [requestId]);

  useEffect(() => {
    let active = true;
    const call = (async () => {
      const res = await fetch(`/api/requests/${requestId}/captures-study`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'initial' }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Initialisation des captures impossible');
      return data as InitialResult;
    })();
    initialCalls.set(requestId, call);
    call.then(async (data) => {
      if (!active) return;
      if (data.notice) setNotice(data.notice);
      if (data.warning) setNotice((v: string) => [v, data.warning].filter(Boolean).join(' · '));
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
      const res = await fetch(`/api/requests/${requestId}/captures-study`, {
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
      await onChangedRef.current(action === 'regenerate' || data.createdCount > 0);
      return true;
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
    return <div className="rounded-2xl border border-slate-200 bg-white p-5 text-sm text-slate-500">Préparation des architectures de capture…</div>;
  }

  const s = state;
  const blocked = CONTROLE_QUESTIONS.map((_, i) => String(i + 1)).filter((k) => s?.controleFinal[k] && s.controleFinal[k] !== 'OUI');
  const missing = CONTROLE_QUESTIONS.map((_, i) => String(i + 1)).filter((k) => !s?.controleFinal[k]);
  const covered = new Set(captures.map((c) => c.offreCible));

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-base font-semibold text-slate-900">Architectures de capture — Architecte des captures</h3>
          <p className="text-sm text-slate-500">
            Une architecture par offre validée : Facebook Lead Form ou Tunnel de vente (opt-in, booking et VSL 10 étapes). Première ouverture automatique, sans relance à chaque visite.
          </p>
        </div>
        <button
          disabled={locked || busy !== null}
          onClick={() => void post('initial', {}, 'check')}
          className="btn-secondary !py-1.5 !px-3 !text-xs"
          title="Crée uniquement les architectures manquantes si de nouvelles offres ont été ajoutées"
        >
          {busy === 'check' ? 'Vérification…' : '↻ Vérifier les offres'}
        </button>
      </div>

      {error && <p className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-xl px-4 py-3">{error}</p>}
      {notice && <p className="text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-4 py-3">{notice}</p>}

      {s?.warning && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 space-y-2">
          <p className="text-sm font-semibold text-amber-900">Offres ajoutées ou modifiées</p>
          <p className="text-xs text-amber-800">{s.warning}</p>
          <button disabled={locked || busy !== null} onClick={() => void post('dismiss-warning', {}, 'dismiss')} className="btn-secondary !py-1 !px-2.5 !text-xs">
            Ignorer l’avertissement
          </button>
        </div>
      )}

      <div className="space-y-2">
        <h4 className="text-sm font-semibold text-slate-900">Couverture des offres ({captures.length} architecture(s) pour {offers.length} offre(s))</h4>
        {!offers.length ? (
          <p className="text-xs text-slate-500">Aucune offre validée : validez d’abord l’étape « Offres ».</p>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-slate-200">
            <table className="min-w-full text-xs">
              <thead className="bg-slate-50 text-slate-600"><tr>
                <th className="p-2 text-left">Offre</th><th className="p-2 text-left">Langues</th>
                <th className="p-2 text-left">Architecture</th><th className="p-2 text-left">Type</th><th className="p-2">—</th>
              </tr></thead>
              <tbody className="divide-y divide-slate-100">
                {offers.map((o) => {
                  const cap = captures.find((c) => c.offreCible === o.stableId);
                  return (
                    <tr key={o.stableId}>
                      <td className="p-2 font-mono font-semibold">{o.stableId} · {o.numeroOffre}</td>
                      <td className="p-2">{o.langues}</td>
                      <td className="p-2">{cap ? `${cap.codeArchitecture} (${cap.stableId})` : <span className="text-amber-700">[À CRÉER]</span>}</td>
                      <td className="p-2">{cap?.type || '—'}</td>
                      <td className="p-2">
                        {cap && (
                          <button
                            disabled={locked || busy !== null}
                            onClick={() => void post('regenerate', { stableId: cap.stableId }, `regen-${cap.stableId}`)}
                            className="text-indigo-600 hover:underline"
                            title="Régénérer uniquement cette architecture (champs modifiés à la main conservés)"
                          >
                            {busy === `regen-${cap.stableId}` ? '…' : '↻ Régénérer'}
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {captures.some((c) => !covered.has(c.offreCible)) && (
          <p className="text-xs text-slate-500">Certaines architectures référencent une offre retirée : vous pouvez les supprimer dans la liste ci-dessous.</p>
        )}
      </div>

      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="text-sm font-semibold text-slate-900">Contrôle final (10 questions : OUI / NON / À CONFIRMER)</h4>
          <span className={`text-xs px-2 py-0.5 rounded-full border ${blocked.length || missing.length ? 'bg-amber-100 text-amber-800 border-amber-200' : 'bg-emerald-100 text-emerald-800 border-emerald-200'}`}>
            {blocked.length || missing.length ? 'Statut « Validée » bloqué' : 'Contrôle OK — validation possible'}
          </span>
        </div>
        <p className="text-xs text-slate-500">Toutes les questions doivent répondre OUI avant de valider l’étape « Captures ».</p>
        <div className="space-y-1.5">
          {CONTROLE_QUESTIONS.map((q, i) => {
            const key = String(i + 1);
            const value = s?.controleFinal[key] || 'À CONFIRMER';
            return (
              <div key={key} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50/60 px-3 py-2 text-xs">
                <span className="text-slate-700"><b className="text-indigo-700">{key}.</b> {q}</span>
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
      </div>
    </div>
  );
}
