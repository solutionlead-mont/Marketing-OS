'use client';

import { useState } from 'react';
import type { ReactNode } from 'react';

const emptyForm = {
  companyName: '',
  contactPhone: '',
  service: '',
  region: '',
  extraContext: '',
  mainTypography: '',
  secondaryTypography: '',
  primaryColor: '',
  secondaryColor: '',
  logoPath: '',
  extraDocPath: '',
};

export default function DemandeClientPage() {
  const [form, setForm] = useState({ ...emptyForm });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState(false);
  const [uploading, setUploading] = useState<'logo' | 'doc' | null>(null);
  const [logoName, setLogoName] = useState('');
  const [docName, setDocName] = useState('');

  async function uploadFile(file: File, folder: string) {
    const fd = new FormData();
    fd.append('file', file);
    fd.append('folder', folder);
    const res = await fetch('/api/upload', { method: 'POST', body: fd });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Upload échoué');
    return data.path as string;
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError('');
    setSuccess(false);
    const res = await fetch('/api/requests', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(form),
    });
    const data = await res.json().catch(() => ({}));
    setSaving(false);
    if (!res.ok) {
      setError(data.error || 'Erreur lors de l’envoi de la demande');
      return;
    }
    setSuccess(true);
    setForm({ ...emptyForm });
    setLogoName('');
    setDocName('');
  }

  return (
    <main className="min-h-screen px-4 py-8 md:py-12">
      <div className="max-w-5xl mx-auto">
        <div className="mb-6 text-center">
          <p className="text-sm font-semibold text-indigo-600 tracking-wide">MARKETING OS</p>
          <h1 className="text-3xl md:text-4xl font-semibold text-slate-900 mt-2">Formulaire de demande marketing</h1>
          <p className="text-slate-600 mt-3 max-w-2xl mx-auto">
            Remplissez ce formulaire pour nous transmettre votre besoin. Notre équipe pourra ensuite traiter votre demande.
          </p>
        </div>

        <div className="bg-white rounded-3xl shadow-xl border border-slate-200 overflow-hidden">
          <div className="p-6 md:p-8 border-b border-slate-200 bg-gradient-to-r from-indigo-50 to-white">
            <h2 className="text-2xl font-semibold text-slate-900">Informations client & brand kit</h2>
            <p className="text-sm text-slate-600 mt-1">
              Plus les informations sont claires, plus le résultat sera précis.
            </p>
          </div>

          {success ? (
            <div className="p-8 md:p-10">
              <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-6 text-center">
                <div className="text-2xl mb-2">✅</div>
                <h3 className="text-xl font-semibold text-emerald-900">Demande envoyée avec succès</h3>
                <p className="text-emerald-800 mt-2">
                  Merci. Votre demande a bien été reçue. Notre équipe va la traiter.
                </p>
                <button
                  onClick={() => { setSuccess(false); setError(''); }}
                  className="btn-primary mt-6"
                >
                  Envoyer une autre demande
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={onSubmit} className="p-6 md:p-8 space-y-7">
              <section className="space-y-4">
                <div>
                  <h3 className="text-base font-semibold text-slate-900">1. Informations sur le client</h3>
                  <p className="text-sm text-slate-500">Ces informations aident à personnaliser la stratégie marketing.</p>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                  <Field label="Nom de la compagnie *" hint="Le nom officiel de la marque ou de l’entreprise.">
                    <input required className="input-modern" placeholder="Ex : Nova Santé" value={form.companyName} onChange={(e) => setForm({ ...form, companyName: e.target.value })} />
                  </Field>
                  <Field label="Téléphone (contact) *" hint="Numéro pour vous joindre rapidement (WhatsApp ou appel).">
                    <input required type="tel" className="input-modern" placeholder="Ex : +1 514 555 1234" value={form.contactPhone} onChange={(e) => setForm({ ...form, contactPhone: e.target.value })} />
                  </Field>
                  <Field label="Service / offre *" hint="Le service principal que vous souhaitez promouvoir.">
                    <input required className="input-modern" placeholder="Ex : Coaching nutritionnel, création de site web..." value={form.service} onChange={(e) => setForm({ ...form, service: e.target.value })} />
                  </Field>
                  <Field label="Région / ville ciblée *" hint="La zone géographique principale de vos clients.">
                    <input required className="input-modern" placeholder="Ex : Alger, Casablanca, Montréal..." value={form.region} onChange={(e) => setForm({ ...form, region: e.target.value })} />
                  </Field>
                </div>
                <Field label="Contexte supplémentaire" hint="Décrivez votre cible, vos objectifs, vos contraintes, vos concurrents ou toute information utile.">
                  <textarea
                    className="input-modern"
                    value={form.extraContext}
                    onChange={(e) => setForm({ ...form, extraContext: e.target.value })}
                    placeholder="Ex : Nous ciblons les PME à Montréal. Objectif : générer des demandes de devis. Budget moyen. Concurrent principal : ... Délai : 2 semaines..."
                  />
                </Field>
              </section>

              <section className="space-y-4 border-t border-slate-200 pt-6">
                <div>
                  <h3 className="text-base font-semibold text-slate-900">2. Identité visuelle (brand kit)</h3>
                  <p className="text-sm text-slate-500">Ces éléments seront utilisés pour garder une communication cohérente.</p>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                  <Field label="Typographie principale" hint="Ex : Montserrat, Poppins, Playfair Display...">
                    <input className="input-modern" placeholder="Ex : Montserrat" value={form.mainTypography} onChange={(e) => setForm({ ...form, mainTypography: e.target.value })} />
                  </Field>
                  <Field label="Typographie secondaire" hint="Ex : Open Sans, Lato, Roboto...">
                    <input className="input-modern" placeholder="Ex : Open Sans" value={form.secondaryTypography} onChange={(e) => setForm({ ...form, secondaryTypography: e.target.value })} />
                  </Field>
                  <Field label="Couleur principale" hint="Choisissez une couleur ou saisissez un code hexadécimal.">
                    <div className="flex items-center gap-3">
                      <input type="color" className="h-12 w-14 rounded-lg border border-slate-300 bg-white p-1 cursor-pointer" value={form.primaryColor || '#4F46E5'} onChange={(e) => setForm({ ...form, primaryColor: e.target.value })} />
                      <input className="input-modern" placeholder="#4F46E5" value={form.primaryColor} onChange={(e) => setForm({ ...form, primaryColor: e.target.value })} />
                    </div>
                  </Field>
                  <Field label="Couleur secondaire" hint="Utilisée pour les accents, fonds ou textes.">
                    <div className="flex items-center gap-3">
                      <input type="color" className="h-12 w-14 rounded-lg border border-slate-300 bg-white p-1 cursor-pointer" value={form.secondaryColor || '#0F172A'} onChange={(e) => setForm({ ...form, secondaryColor: e.target.value })} />
                      <input className="input-modern" placeholder="#0F172A" value={form.secondaryColor} onChange={(e) => setForm({ ...form, secondaryColor: e.target.value })} />
                    </div>
                  </Field>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                  <Field label="Logo (téléversé)" hint="Formats conseillés : PNG, JPG, SVG.">
                    <div className="upload-card">
                      <input
                        type="file"
                        accept="image/*"
                        onChange={async (e) => {
                          const f = e.target.files?.[0];
                          if (!f) return;
                          try {
                            setUploading('logo');
                            setLogoName(f.name);
                            const p = await uploadFile(f, 'logos');
                            setForm((v) => ({ ...v, logoPath: p }));
                          } catch (err: any) {
                            setError(err.message);
                          } finally {
                            setUploading(null);
                          }
                        }}
                      />
                      <div className="upload-card-inner">
                        <div className="upload-icon">⬆</div>
                        <div>
                          <div className="upload-title">{uploading === 'logo' ? 'Téléversement du logo...' : 'Cliquer pour choisir un logo'}</div>
                          <div className="upload-sub">ou glisser-déposer le fichier ici</div>
                        </div>
                      </div>
                    </div>
                    {logoName && <div className="upload-file-name">Fichier sélectionné : {logoName}{form.logoPath ? ' ✓' : ''}</div>}
                  </Field>

                  <Field label="Document d’informations (optionnel)" hint="PDF, Word, image... Ajoutez un brief, une offre, un catalogue ou tout document utile.">
                    <div className="upload-card">
                      <input
                        type="file"
                        accept=".pdf,.doc,.docx,.png,.jpg,.jpeg,.webp,.txt"
                        onChange={async (e) => {
                          const f = e.target.files?.[0];
                          if (!f) return;
                          try {
                            setUploading('doc');
                            setDocName(f.name);
                            const p = await uploadFile(f, 'docs');
                            setForm((v) => ({ ...v, extraDocPath: p }));
                          } catch (err: any) {
                            setError(err.message);
                          } finally {
                            setUploading(null);
                          }
                        }}
                      />
                      <div className="upload-card-inner">
                        <div className="upload-icon">📄</div>
                        <div>
                          <div className="upload-title">{uploading === 'doc' ? 'Téléversement du document...' : 'Cliquer pour ajouter un document'}</div>
                          <div className="upload-sub">PDF, Word, image ou texte (max 10 Mo)</div>
                        </div>
                      </div>
                    </div>
                    {docName && <div className="upload-file-name">Fichier sélectionné : {docName}{form.extraDocPath ? ' ✓' : ''}</div>}
                  </Field>
                </div>
              </section>

              {error && <p className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-xl px-4 py-3">{error}</p>}

              <div className="flex flex-wrap items-center justify-end gap-3 border-t border-slate-200 pt-5">
                <button
                  type="button"
                  onClick={() => { setForm({ ...emptyForm }); setLogoName(''); setDocName(''); setError(''); }}
                  className="btn-secondary"
                >
                  Effacer
                </button>
                <button disabled={saving || uploading !== null} className="btn-primary min-w-[200px]">
                  {saving ? 'Envoi en cours...' : uploading ? 'Téléversement en cours...' : 'Envoyer ma demande'}
                </button>
              </div>
            </form>
          )}
        </div>

        <p className="text-center text-xs text-slate-500 mt-4">
          Les informations envoyées seront utilisées uniquement pour traiter votre demande marketing.
        </p>
      </div>
    </main>
  );
}

function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="field-label">{label}</span>
      {children}
      {hint ? <span className="field-hint">{hint}</span> : null}
    </label>
  );
}
