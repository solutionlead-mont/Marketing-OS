'use client';

import { useEffect, useState } from 'react';
import type { ProductionAd, ProductionData } from '@/lib/production';

type FormatKey = 'carree' | 'portrait' | 'verticale';

const FORMATS: { key: FormatKey; label: string; ratio: string }[] = [
  { key: 'carree', label: 'Carré 1:1', ratio: '1 / 1' },
  { key: 'portrait', label: 'Portrait 4:5', ratio: '4 / 5' },
  { key: 'verticale', label: 'Story 9:16', ratio: '9 / 16' },
];

function CopyField({ label, value }: { label: string; value: string }) {
  const [state, setState] = useState<'idle' | 'done' | 'error'>('idle');
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setState('done');
    } catch {
      setState('error');
    }
    setTimeout(() => setState('idle'), 2000);
  }
  return (
    <div>
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-slate-500">{label}</span>
        <button onClick={() => void copy()} disabled={!value} className="text-xs font-medium text-indigo-600 hover:underline disabled:text-slate-400" aria-label={`Copier : ${label}`}>
          {state === 'done' ? 'Copié ✓' : state === 'error' ? 'Copie refusée' : 'Copier'}
        </button>
      </div>
      <p className="mt-1 whitespace-pre-wrap break-words rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm leading-6 text-slate-800">
        {value || 'À rédiger à l’étape Rédactions'}
      </p>
    </div>
  );
}

function AdCard({ ad, data, requestId, format }: { ad: ProductionAd; data: ProductionData; requestId: string; format: FormatKey }) {
  const ratio = FORMATS.find((f) => f.key === format)?.ratio;
  const text = ad.textePrincipal;
  return (
    <article className="rounded-xl border border-slate-200 p-4 space-y-4">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <h4 className="font-semibold text-slate-900">{ad.numero}</h4>
        <span className="text-slate-500">{[ad.angle, ad.langue, ad.format].filter(Boolean).join(' · ')}</span>
        {ad.priorite && <span className="ml-auto text-xs px-2 py-0.5 rounded-full border border-slate-200 bg-slate-50 text-slate-600">{ad.priorite}</span>}
      </div>

      <div className="grid gap-5 lg:grid-cols-2 items-start">
        {/* Aperçu dans le fil Facebook */}
        <div className="space-y-3">
          <div className="rounded-lg border border-slate-200 overflow-hidden bg-white">
            <div className="flex items-center gap-2 px-3 pt-3">
              {data.logoPath && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={data.logoPath} alt="" className="w-9 h-9 rounded-full border border-slate-200 object-contain bg-white" />
              )}
              <div className="leading-tight">
                <p className="text-sm font-semibold text-slate-900">{data.companyName}</p>
                <p className="text-xs text-slate-500">{/anglais/i.test(ad.langue) ? 'Sponsored' : 'Sponsorisé'}</p>
              </div>
            </div>
            <p className="mx-3 my-2 text-sm text-slate-800 whitespace-pre-line line-clamp-3">{text.texte}</p>
            {ad.visuels.length === 0 && (
              <p className="px-3 py-10 text-center text-sm text-amber-800 bg-amber-50">Aucun visuel : générez-le à l’étape Images.</p>
            )}
            {ad.visuels.map((v) => {
              const src = `/api/requests/${requestId}/images-visuel/${v.elementId}?format=${format}&v=${encodeURIComponent(v.version)}`;
              return (
                <a key={v.elementId} href={src} target="_blank" rel="noreferrer" className="block bg-slate-100" style={{ aspectRatio: ratio }}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={src} alt={ad.hook} className="w-full h-full object-cover block" />
                </a>
              );
            })}
            <div className="flex items-center justify-between gap-3 bg-slate-100 px-3 py-2.5">
              <div className="min-w-0">
                <p className="text-sm font-semibold text-slate-900">{ad.titre}</p>
                <p className="text-xs text-slate-600">{ad.description}</p>
              </div>
              <span className="shrink-0 rounded-md bg-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-900">{ad.bouton}</span>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {ad.visuels.map((v) => (
              <a key={v.elementId} href={`/api/requests/${requestId}/images-visuel/${v.elementId}?format=${format}&v=${encodeURIComponent(v.version)}&download=1`} className="btn-secondary !py-1.5 !px-3 !text-xs">
                Télécharger {ad.visuels.length > 1 ? v.carte || v.stableId : 'le visuel'}
              </a>
            ))}
          </div>
        </div>

        <div className="space-y-3">
          {text.incomplet && (
            <p className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
              Il manque une information dans ce texte. Remplacez le passage entre crochets à l’étape Rédactions avant de publier.
            </p>
          )}
          <CopyField label="Texte principal" value={text.texte} />
          <CopyField label="Titre" value={ad.titre} />
          <CopyField label="Description" value={ad.description} />
          <p className="text-sm text-slate-700"><span className="text-slate-500">Bouton :</span> {ad.bouton}</p>
          {ad.destination && <p className="text-sm text-slate-700"><span className="text-slate-500">Mène à :</span> {ad.destination} (étape Captures)</p>}
          {text.notes.length > 0 && (
            <div className="text-sm text-amber-900 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
              <p className="font-medium">À confirmer avant de publier</p>
              <ul className="list-disc pl-5 mt-1">{text.notes.map((n) => <li key={n}>{n}</li>)}</ul>
            </div>
          )}
        </div>
      </div>
    </article>
  );
}

export default function ProductionPanel({ requestId }: { requestId: string }) {
  const [data, setData] = useState<ProductionData | null>(null);
  const [error, setError] = useState('');
  const [format, setFormat] = useState<FormatKey>('carree');
  const [packing, setPacking] = useState(false);

  useEffect(() => {
    let active = true;
    (async () => {
      const res = await fetch(`/api/requests/${requestId}/production`).catch(() => null);
      const json = await res?.json().catch(() => null);
      if (!active) return;
      if (res?.ok && json) setData(json);
      else setError(json?.error || 'Chargement des publicités impossible');
    })();
    return () => { active = false; };
  }, [requestId]);

  async function downloadPack() {
    setPacking(true);
    setError('');
    try {
      const res = await fetch(`/api/requests/${requestId}/production?pack=1`);
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Téléchargement impossible');
      const url = URL.createObjectURL(await res.blob());
      const link = document.createElement('a');
      link.href = url;
      link.download = res.headers.get('content-disposition')?.match(/filename="([^"]+)"/)?.[1] || 'publicites.zip';
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Téléchargement impossible');
    }
    setPacking(false);
  }

  const errorBox = error && <p role="alert" className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-xl px-4 py-3">{error}</p>;
  if (!data) return errorBox || <div className="rounded-2xl border border-slate-200 p-5 text-sm text-slate-500">Assemblage des publicités…</div>;

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="max-w-xl">
          <h3 className="text-base font-semibold text-slate-900">Publicités finies ({data.ads.length})</h3>
          <p className="text-sm text-slate-500">
            Visuel, texte et bouton de chaque publicité, à jour avec les étapes Rédactions et Images.
            Les notes internes entre crochets sont retirées des textes à copier.
          </p>
        </div>
        {data.ads.length > 0 && (
          <button onClick={() => void downloadPack()} disabled={packing} className="btn-primary !py-2 !px-4 !text-sm" title="Un dossier par publicité : visuels en 3 formats et textes">
            {packing ? 'Préparation du pack…' : 'Tout télécharger (ZIP)'}
          </button>
        )}
      </div>
      {errorBox}

      {data.aConfirmer.length > 0 && (
        <details className="text-sm text-amber-900 bg-amber-50 border border-amber-200 rounded-xl px-4 py-3">
          <summary className="cursor-pointer font-medium">{data.aConfirmer.length} points à confirmer avec le client avant de publier</summary>
          <ul className="list-disc pl-5 mt-2 space-y-1.5">{data.aConfirmer.map((v) => <li key={v}>{v}</li>)}</ul>
        </details>
      )}

      {data.ads.length === 0 ? (
        <p className="text-sm text-slate-500">Aucune publicité validée à l’étape Rédactions.</p>
      ) : (
        <div className="inline-flex rounded-lg border border-slate-200 p-1 text-sm">
          {FORMATS.map((f) => (
            <button key={f.key} onClick={() => setFormat(f.key)} aria-pressed={format === f.key} className={`px-3 py-1.5 rounded-md ${format === f.key ? 'bg-indigo-600 text-white' : 'text-slate-600 hover:bg-slate-50'}`}>
              {f.label}
            </button>
          ))}
        </div>
      )}
      {data.ads.map((ad) => <AdCard key={ad.numero} ad={ad} data={data} requestId={requestId} format={format} />)}
    </section>
  );
}
