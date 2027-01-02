'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

type FormatKey = 'carree' | 'portrait' | 'verticale';
type Variant = { url?: string; statut?: string };
type ImageItem = {
  id: string;
  stableId: string;
  data: {
    publiciteAssociee?: string;
    carteCarrousel?: string;
    direction?: string;
    imagePrincipale?: string;
    promptGen?: string;
    statutImage?: string;
    verticale?: Variant[];
    erreursGeneration?: string[];
  };
};
type Ad = { numero: string; signature: string; angle: string; hook: string; body: string; cta: string };
type ActionResult = {
  error?: string; apiError?: string; done?: boolean; key?: string; remaining?: number;
};

const FORMATS: { key: FormatKey; label: string; ratio: string }[] = [
  { key: 'carree', label: 'Carré 1:1', ratio: '1 / 1' },
  { key: 'portrait', label: 'Portrait 4:5', ratio: '4 / 5' },
  { key: 'verticale', label: 'Story 9:16', ratio: '9 / 16' },
];

const statusStyle = (statut?: string) =>
  statut === 'Validé'
    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
    : statut === 'Erreur de génération' || statut === 'À corriger'
      ? 'bg-red-50 text-red-700 border-red-200'
      : 'bg-amber-50 text-amber-800 border-amber-200';

export default function ImagesStudyPanel({
  requestId,
  locked,
  autoStart,
  onChanged,
}: {
  requestId: string;
  locked: boolean;
  /** Première ouverture de l'étape : les images sont produites sans clic. */
  autoStart: boolean;
  onChanged: () => void | Promise<void>;
}) {
  const [loading, setLoading] = useState(true);
  const [ads, setAds] = useState<Ad[]>([]);
  const [items, setItems] = useState<ImageItem[]>([]);
  const [warning, setWarning] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [format, setFormat] = useState<FormatKey>('carree');
  const [corrections, setCorrections] = useState<Record<string, string>>({});
  const startedRef = useRef(false);
  const mountedRef = useRef(true);

  const load = useCallback(async () => {
    const res = await fetch(`/api/requests/${requestId}/images-study`);
    const data = await res.json().catch(() => ({}));
    if (!mountedRef.current) return;
    if (res.ok) {
      setAds(data.ads || []);
      setItems(data.elements || []);
      setWarning(data.warning || null);
    } else setError(data.error || 'Chargement des images impossible');
    setLoading(false);
  }, [requestId]);

  const call = useCallback(async (action: string, payload: Record<string, unknown>): Promise<ActionResult> => {
    try {
      const res = await fetch(`/api/requests/${requestId}/images-study`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, ...payload }),
      });
      const data = await res.json().catch(() => ({}));
      return res.ok ? data : { error: data.error || 'Opération impossible' };
    } catch {
      return { error: 'Connexion perdue pendant la génération.' };
    }
  }, [requestId]);

  /** Produit les images manquantes une par une ; chaque visuel s'affiche dès qu'il est prêt. */
  const generateMissing = useCallback(async () => {
    setError('');
    setBusy('missing');
    const skip: string[] = [];
    const errors: string[] = [];
    while (mountedRef.current) {
      const result = await call('generate-next', { skip });
      if (result.error) { errors.push(result.error); break; }
      if (result.done) break;
      if (result.apiError) errors.push(result.apiError);
      if (result.key) skip.push(result.key);
      await load();
      if (!result.remaining) break;
    }
    if (!mountedRef.current) return;
    setError(errors.join(' | '));
    setBusy(null);
    await onChanged();
  }, [call, load, onChanged]);

  useEffect(() => {
    mountedRef.current = true;
    (async () => { await load(); })();
    return () => { mountedRef.current = false; };
  }, [load]);

  const missing = ads.filter((ad) => !items.some((i) => i.data.publiciteAssociee === ad.numero && i.data.imagePrincipale));

  useEffect(() => {
    if (!autoStart || loading || locked || !missing.length || startedRef.current) return;
    startedRef.current = true;
    void generateMissing();
  }, [autoStart, loading, locked, missing.length, generateMissing]);

  async function act(action: string, item: ImageItem, payload: Record<string, unknown> = {}) {
    setError('');
    setBusy(`${action}-${item.id}`);
    const result = await call(action, { elementId: item.id, ...payload });
    if (!mountedRef.current) return;
    if (result.error || result.apiError) setError(result.error || result.apiError || '');
    await load();
    setBusy(null);
    await onChanged();
  }

  if (loading) {
    return <div className="rounded-2xl border border-slate-200 bg-white p-5 text-sm text-slate-500">Chargement des images…</div>;
  }

  const disabled = locked || busy !== null;
  const ratio = FORMATS.find((f) => f.key === format)?.ratio;

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="max-w-xl">
          <h3 className="text-base font-semibold text-slate-900">Visuels publicitaires</h3>
          <p className="text-sm text-slate-500">
            L’IA produit la photo sans texte. L’application ajoute l’accroche, le bouton et votre vrai logo.
            Modifier un texte à l’étape Rédactions met le visuel à jour sans payer une nouvelle image.
          </p>
        </div>
        {missing.length > 0 && (
          <button onClick={() => void generateMissing()} disabled={disabled} className="btn-primary !py-2 !px-4 !text-sm">
            {busy === 'missing'
              ? `Génération… ${missing.length} restante(s)`
              : `Générer ${missing.length > 1 ? `les ${missing.length} images manquantes` : 'l’image manquante'}`}
          </button>
        )}
      </div>

      {error && <p className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-xl px-4 py-3">{error}</p>}
      {warning && <p className="text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-4 py-3">{warning}</p>}
      {!ads.length && <p className="text-sm text-slate-500">Validez d’abord les publicités à l’étape Rédactions.</p>}

      {items.some((i) => i.data.imagePrincipale) && (
        <div className="inline-flex rounded-lg border border-slate-200 p-1 text-sm">
          {FORMATS.map((f) => (
            <button
              key={f.key}
              onClick={() => setFormat(f.key)}
              className={`px-3 py-1.5 rounded-md ${format === f.key ? 'bg-indigo-600 text-white' : 'text-slate-600 hover:bg-slate-50'}`}
            >
              {f.label}
            </button>
          ))}
        </div>
      )}

      {ads.map((ad) => (
        <div key={ad.numero} className="rounded-xl border border-slate-200 p-4 space-y-3">
          <p className="text-sm font-semibold text-slate-900">
            {ad.numero} <span className="font-normal text-slate-500">· {ad.angle} · « {ad.hook} »</span>
          </p>
          {!items.some((i) => i.data.publiciteAssociee === ad.numero) && (
            <p className="text-sm text-slate-500">Image à produire.</p>
          )}
          {items.filter((i) => i.data.publiciteAssociee === ad.numero).map((item) => {
            const d = item.data;
            const photo = d.imagePrincipale || '';
            const vertical = d.verticale?.[0]?.url || '';
            const version = encodeURIComponent(`${ad.signature}-${format === 'verticale' && vertical ? vertical : photo}`);
            const src = `/api/requests/${requestId}/images-visuel/${item.id}?format=${format}&v=${version}`;
            const lastError = d.erreursGeneration?.[d.erreursGeneration.length - 1];
            return (
              <div key={item.id} className="space-y-3 border-t border-slate-100 pt-3">
                <div className="flex items-center gap-2 text-xs">
                  <span className="font-mono text-slate-600">{item.stableId}{d.carteCarrousel ? ` · ${d.carteCarrousel}` : ''}</span>
                  <span className={`px-2 py-0.5 rounded-full border ${statusStyle(photo || lastError ? d.statutImage : 'À produire')}`}>
                    {photo || lastError ? d.statutImage : 'À produire'}
                  </span>
                </div>
                {lastError && !photo && <p className="text-xs text-red-700">{lastError}</p>}
                {photo ? (
                  <>
                    <a href={src} target="_blank" rel="noreferrer" className="block mx-auto bg-slate-100 rounded-lg overflow-hidden" style={{ aspectRatio: ratio, maxWidth: format === 'verticale' ? 320 : 520 }}>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={src} alt={`${ad.hook} — ${ad.cta}`} className="w-full h-full object-cover block" />
                    </a>
                    <div className="flex flex-wrap items-center gap-2">
                      <a href={`${src}&download=1`} className="btn-primary !py-1.5 !px-3 !text-xs">Télécharger le PNG</a>
                      <a href={photo} target="_blank" rel="noreferrer" className="btn-secondary !py-1.5 !px-3 !text-xs">Photo seule</a>
                      {d.statutImage === 'Validé' ? (
                        <>
                          <button disabled={disabled} onClick={() => void act('set-status', item, { statut: 'À valider' })} className="btn-secondary !py-1.5 !px-3 !text-xs">Annuler la validation</button>
                          {!d.carteCarrousel && (
                            <button disabled={disabled} onClick={() => void act('generate-declinaisons', item)} className="btn-secondary !py-1.5 !px-3 !text-xs" title="Génère une photo pensée pour le 9:16 au lieu de recadrer le carré">
                              {busy === `generate-declinaisons-${item.id}` ? 'Génération…' : vertical ? 'Refaire la photo 9:16' : 'Créer une photo 9:16 dédiée'}
                            </button>
                          )}
                        </>
                      ) : (
                        <button disabled={disabled} onClick={() => void act('set-status', item, { statut: 'Validé' })} className="btn-secondary !py-1.5 !px-3 !text-xs">Valider l’image</button>
                      )}
                      <button disabled={disabled} onClick={() => void act('add', item)} className="btn-secondary !py-1.5 !px-3 !text-xs" title="Nouvelle image avec une autre idée, sans toucher à celle-ci">
                        {busy === `add-${item.id}` ? 'Génération…' : '+ Autre idée'}
                      </button>
                      <button
                        disabled={disabled}
                        onClick={() => { if (window.confirm(`Supprimer ${item.stableId} et ses déclinaisons ?`)) void act('delete', item, { confirm: true }); }}
                        className="text-xs text-red-600 hover:underline px-2"
                      >
                        Supprimer
                      </button>
                    </div>
                    {d.statutImage !== 'Validé' && (
                      <div className="flex flex-wrap gap-2">
                        <input
                          className="input-modern !py-1.5 !text-sm flex-1 min-w-[220px]"
                          placeholder="À corriger sur la photo (ex. : fissure plus visible)"
                          value={corrections[item.id] || ''}
                          onChange={(e) => setCorrections((c) => ({ ...c, [item.id]: e.target.value }))}
                        />
                        <button disabled={disabled} onClick={() => void act('regenerate-main', item, { correction: corrections[item.id] || '' })} className="btn-secondary !py-1.5 !px-3 !text-xs">
                          {busy === `regenerate-main-${item.id}` ? 'Génération…' : 'Régénérer la photo'}
                        </button>
                      </div>
                    )}
                  </>
                ) : null}
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
}
