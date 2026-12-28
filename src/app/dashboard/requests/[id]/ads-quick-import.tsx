'use client';

import { useEffect, useRef, useState } from 'react';

const MAX_CAPTURES = 10;

type Capture = { file: File; preview: string };

/** Réduit une capture trop grande pour l'analyse, sans toucher aux petites. */
async function prepareCapture(file: File): Promise<File> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 1600 / bitmap.width, 7500 / bitmap.height);
  if (scale === 1 && file.size < 3 * 1024 * 1024) return file;
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.88));
  if (!blob) throw new Error('Capture illisible');
  return new File([blob], 'capture.jpg', { type: 'image/jpeg' });
}

export default function AdsQuickImport({
  avatars,
  disabled,
  busy,
  onImport,
}: {
  avatars: string[];
  disabled: boolean;
  busy: boolean;
  onImport: (payload: { text: string; captures: string[]; avatarCible: string; pays: string }) => Promise<boolean>;
}) {
  const [text, setText] = useState('');
  const [captures, setCaptures] = useState<Capture[]>([]);
  const [avatar, setAvatar] = useState('');
  const [pays, setPays] = useState('Canada');
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);
  const capturesRef = useRef(captures);
  useEffect(() => {
    capturesRef.current = captures;
  }, [captures]);
  useEffect(() => () => capturesRef.current.forEach((c) => URL.revokeObjectURL(c.preview)), []);

  const working = busy || uploading;

  function addFiles(files: File[]) {
    const images = files.filter((f) => /^image\/(png|jpeg|webp)$/.test(f.type));
    const room = MAX_CAPTURES - captures.length;
    if (images.length < files.length) setError('Formats acceptés : PNG, JPG ou WebP.');
    else if (images.length > room) setError(`${MAX_CAPTURES} captures maximum par importation.`);
    else setError('');
    setCaptures((list) => [...list, ...images.slice(0, room).map((file) => ({ file, preview: URL.createObjectURL(file) }))]);
  }

  function removeCapture(index: number) {
    URL.revokeObjectURL(captures[index].preview);
    setCaptures((list) => list.filter((_, i) => i !== index));
  }

  async function submit() {
    setError('');
    setUploading(true);
    const paths: string[] = [];
    try {
      for (const { file } of captures) {
        const form = new FormData();
        form.append('file', await prepareCapture(file));
        form.append('folder', 'pubs');
        const res = await fetch('/api/upload', { method: 'POST', body: form });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || 'Envoi de la capture impossible');
        paths.push(data.path);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Envoi de la capture impossible');
      return;
    } finally {
      setUploading(false);
    }
    const ok = await onImport({ text, captures: paths, avatarCible: avatar || avatars[0] || '', pays });
    if (ok) {
      captures.forEach((c) => URL.revokeObjectURL(c.preview));
      setCaptures([]);
      setText('');
    }
  }

  return (
    <div className="rounded-xl border border-indigo-200 bg-indigo-50/40 p-4 space-y-3">
      <div>
        <p className="text-sm font-semibold text-slate-900">Importer plusieurs publicités d’un coup</p>
        <p className="text-xs text-slate-600">
          Ouvrez une recherche de l’étape A, puis collez ici le texte des publicités, ou une capture d’écran avec Ctrl+V. L’IA remplit les champs avec ce qui est visible, sans rien inventer.
        </p>
      </div>
      <textarea
        aria-label="Texte des publicités"
        className="input-modern !min-h-[110px] !text-xs"
        placeholder="Collez ici le texte d’une ou de plusieurs publicités (annonceur, texte, ID dans la bibliothèque)…"
        value={text}
        disabled={disabled || working}
        onChange={(e) => setText(e.target.value)}
        onPaste={(e) => {
          const files = Array.from(e.clipboardData.files);
          if (!files.length) return;
          e.preventDefault();
          addFiles(files);
        }}
      />
      {captures.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {captures.map((c, i) => (
            <div key={c.preview} className="relative">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={c.preview} alt={`Capture ${i + 1}`} className="h-20 w-28 rounded-lg border border-slate-200 bg-white object-cover" />
              <button
                type="button"
                aria-label={`Retirer la capture ${i + 1}`}
                disabled={working}
                onClick={() => removeCapture(i)}
                className="absolute -right-1.5 -top-1.5 h-5 w-5 rounded-full border border-slate-300 bg-white text-xs leading-none text-red-600"
              >
                ✕
              </button>
            </div>
          ))}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <input
          ref={fileRef}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          multiple
          className="hidden"
          onChange={(e) => {
            addFiles(Array.from(e.target.files || []));
            e.target.value = '';
          }}
        />
        <button type="button" disabled={disabled || working} onClick={() => fileRef.current?.click()} className="btn-secondary !py-1.5 !px-3 !text-xs">
          + Ajouter des captures
        </button>
        {avatars.length > 1 && (
          <select aria-label="Avatar cible" className="input-modern !w-auto !py-1.5 !text-xs" value={avatar || avatars[0]} disabled={disabled || working} onChange={(e) => setAvatar(e.target.value)}>
            {avatars.map((a) => <option key={a} value={a}>Pour {a}</option>)}
          </select>
        )}
        <select aria-label="Pays de la recherche" className="input-modern !w-auto !py-1.5 !text-xs" value={pays} disabled={disabled || working} onChange={(e) => setPays(e.target.value)}>
          <option>Canada</option>
          <option>États-Unis</option>
        </select>
        <button type="button" disabled={disabled || working || (!text.trim() && !captures.length)} onClick={() => void submit()} className="btn-primary !py-1.5 !px-3 !text-xs">
          {uploading ? 'Envoi des captures…' : busy ? 'Lecture et analyse… (1 à 3 min)' : 'Importer et analyser'}
        </button>
      </div>
      {error && <p role="alert" className="text-xs text-red-700">{error}</p>}
    </div>
  );
}
