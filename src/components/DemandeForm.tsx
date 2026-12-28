'use client';

import { useRef, useState } from 'react';
import type { ReactNode } from 'react';
import {
  ACTIVITIES,
  COMPANY_LANGUAGES,
  IMAGE_LABELS,
  MONTHS,
  SALES_STRUCTURES,
  SERVICE_TYPES,
  TYPOGRAPHIES,
} from '@/lib/constants';

type CompanyImageSlot = {
  key: number;
  label: string;
  path: string;
  fileName: string;
  uploading: boolean;
};

type SocialImageSlot = {
  key: number;
  path: string;
  fileName: string;
  uploading: boolean;
};

type ServiceForm = {
  key: number;
  description: string;
  serviceType: string;
  salesStructure: string;
  coverageArea: string;
  activity: string;
  activeMonths: number[];
  extraContext: string;
  extraDocPath: string;
  docName: string;
};

type Props = {
  submitLabel?: string;
  onCancel?: () => void;
  onSuccess?: () => void;
};

function emptyService(key: number): ServiceForm {
  return {
    key,
    description: '',
    serviceType: '',
    salesStructure: '',
    coverageArea: '',
    activity: '',
    activeMonths: [],
    extraContext: '',
    extraDocPath: '',
    docName: '',
  };
}

const HEX_RE = /^#[0-9A-Fa-f]{6}$/;

export default function DemandeForm({ submitLabel = 'Envoyer ma demande', onCancel, onSuccess }: Props) {
  const nextKey = useRef(1);

  // 1. Informations de l'entreprise
  const [companyName, setCompanyName] = useState('');
  const [languages, setLanguages] = useState('');
  const [websiteUrl, setWebsiteUrl] = useState('');
  const [facebookUrl, setFacebookUrl] = useState('');
  const [instagramUrl, setInstagramUrl] = useState('');
  const [companyImages, setCompanyImages] = useState<CompanyImageSlot[]>([]);
  const [socialProofText, setSocialProofText] = useState('');
  const [socialImages, setSocialImages] = useState<SocialImageSlot[]>([]);
  const [extraContext, setExtraContext] = useState('');
  const [extraDocPath, setExtraDocPath] = useState('');
  const [extraDocName, setExtraDocName] = useState('');

  // 2. Brand kit
  const [mainTypography, setMainTypography] = useState('');
  const [secondaryTypography, setSecondaryTypography] = useState('');
  const [primaryColor, setPrimaryColor] = useState('#4F46E5');
  const [secondaryColor, setSecondaryColor] = useState('');
  const [logoPath, setLogoPath] = useState('');
  const [logoName, setLogoName] = useState('');

  // 3. Services
  const [services, setServices] = useState<ServiceForm[]>([emptyService(nextKey.current++)]);

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState(false);

  async function uploadFile(file: File, folder: string) {
    const fd = new FormData();
    fd.append('file', file);
    fd.append('folder', folder);
    const res = await fetch('/api/upload', { method: 'POST', body: fd });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Téléversement échoué');
    return data.path as string;
  }

  function validate(): string | null {
    if (companyName.trim().length < 2) return 'Le nom de la compagnie est requis.';
    if (!['FR', 'EN', 'FR_EN'].includes(languages)) return 'Sélectionnez la ou les langues de l’entreprise.';
    if (!mainTypography) return 'La typographie principale est requise.';
    if (!HEX_RE.test(primaryColor.trim())) return 'La couleur principale doit être au format hexadécimal (ex : #4F46E5).';
    if (secondaryColor && !HEX_RE.test(secondaryColor.trim())) return 'La couleur secondaire doit être au format hexadécimal (ex : #0F172A).';
    if (!logoPath) return 'Le logo est requis (téléversez un fichier).';
    if (companyImages.some((img) => !img.path || !img.label)) return 'Chaque image d’entreprise doit avoir une étiquette et un fichier.';
    for (let i = 0; i < services.length; i++) {
      const s = services[i];
      const n = i + 1;
      if (s.description.trim().length < 5) return `Service ${n} : la description est requise.`;
      if (!s.serviceType) return `Service ${n} : le type de service est requis.`;
      if (!s.activity) return `Service ${n} : l’activité est requise.`;
      if (s.activity === 'SAISONNIERE' && s.activeMonths.length === 0) return `Service ${n} : sélectionnez au moins un mois actif.`;
    }
    return null;
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    const invalid = validate();
    if (invalid) {
      setError(invalid);
      return;
    }
    setSaving(true);
    try {
      const payload = {
        companyName: companyName.trim(),
        languages,
        websiteUrl: websiteUrl.trim(),
        facebookUrl: facebookUrl.trim(),
        instagramUrl: instagramUrl.trim(),
        companyImages: companyImages.map((img) => ({ path: img.path, label: img.label })),
        socialProofText: socialProofText.trim(),
        socialProofImages: socialImages.map((img) => img.path),
        extraContext: extraContext.trim(),
        extraDocPath: extraDocPath || null,
        mainTypography,
        secondaryTypography: secondaryTypography || null,
        primaryColor: primaryColor.trim(),
        secondaryColor: secondaryColor.trim() || null,
        logoPath,
        services: services.map((s) => ({
          description: s.description.trim(),
          serviceType: s.serviceType,
          salesStructure: s.salesStructure || null,
          coverageArea: s.coverageArea.trim() || null,
          languages, // hérité des langues de l'entreprise (section 1)
          activity: s.activity,
          activeMonths: s.activity === 'SAISONNIERE' ? s.activeMonths : [],
          extraContext: s.extraContext.trim(),
          extraDocPath: s.extraDocPath || null,
        })),
      };
      const res = await fetch('/api/requests', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const details = data.details?.fieldErrors
          ? Object.values(data.details.fieldErrors).flat()[0]
          : null;
        setError(details || data.error || 'Erreur lors de l’envoi de la demande');
        return;
      }
      setSuccess(true);
      onSuccess?.();
    } catch {
      setError('Erreur réseau lors de l’envoi de la demande.');
    } finally {
      setSaving(false);
    }
  }

  function reset() {
    setCompanyName('');
    setLanguages('');
    setWebsiteUrl('');
    setFacebookUrl('');
    setInstagramUrl('');
    setCompanyImages([]);
    setSocialProofText('');
    setSocialImages([]);
    setExtraContext('');
    setExtraDocPath('');
    setExtraDocName('');
    setMainTypography('');
    setSecondaryTypography('');
    setPrimaryColor('#4F46E5');
    setSecondaryColor('');
    setLogoPath('');
    setLogoName('');
    setServices([emptyService(nextKey.current++)]);
    setError('');
    setSuccess(false);
  }

  // --- Gestion des images de l'entreprise ---
  function addCompanyImage() {
    setCompanyImages((v) => [...v, { key: nextKey.current++, label: '', path: '', fileName: '', uploading: false }]);
  }
  function updateCompanyImage(key: number, patch: Partial<CompanyImageSlot>) {
    setCompanyImages((v) => v.map((img) => (img.key === key ? { ...img, ...patch } : img)));
  }
  function removeCompanyImage(key: number) {
    setCompanyImages((v) => v.filter((img) => img.key !== key));
  }
  async function onCompanyImageFile(key: number, file: File) {
    setError('');
    updateCompanyImage(key, { uploading: true, fileName: file.name });
    try {
      const path = await uploadFile(file, 'company');
      updateCompanyImage(key, { path, uploading: false });
    } catch (err: any) {
      updateCompanyImage(key, { uploading: false });
      setError(err.message);
    }
  }

  // --- Gestion des images de preuves sociales ---
  function addSocialImage() {
    setSocialImages((v) => [...v, { key: nextKey.current++, path: '', fileName: '', uploading: false }]);
  }
  function removeSocialImage(key: number) {
    setSocialImages((v) => v.filter((img) => img.key !== key));
  }
  async function onSocialImageFile(key: number, file: File) {
    setError('');
    setSocialImages((v) => v.map((img) => (img.key === key ? { ...img, uploading: true, fileName: file.name } : img)));
    try {
      const path = await uploadFile(file, 'social');
      setSocialImages((v) => v.map((img) => (img.key === key ? { ...img, path, uploading: false } : img)));
    } catch (err: any) {
      setSocialImages((v) => v.map((img) => (img.key === key ? { ...img, uploading: false } : img)));
      setError(err.message);
    }
  }

  // --- Gestion des services ---
  function updateService(key: number, patch: Partial<ServiceForm>) {
    setServices((v) => v.map((s) => (s.key === key ? { ...s, ...patch } : s)));
  }
  function addService() {
    setServices((v) => (v.length >= 4 ? v : [...v, emptyService(nextKey.current++)]));
  }
  function removeService(key: number) {
    setServices((v) => (v.length <= 1 ? v : v.filter((s) => s.key !== key)));
  }
  function toggleMonth(key: number, month: number) {
    setServices((v) =>
      v.map((s) => {
        if (s.key !== key) return s;
        const has = s.activeMonths.includes(month);
        const activeMonths = has ? s.activeMonths.filter((m) => m !== month) : [...s.activeMonths, month].sort((a, b) => a - b);
        return { ...s, activeMonths };
      }),
    );
  }
  async function onServiceDoc(key: number, file: File) {
    setError('');
    updateService(key, { docName: file.name });
    try {
      const path = await uploadFile(file, 'docs');
      updateService(key, { extraDocPath: path });
    } catch (err: any) {
      setError(err.message);
    }
  }

  if (success) {
    return (
      <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-6 text-center">
        <div className="text-2xl mb-2">✅</div>
        <h3 className="text-xl font-semibold text-emerald-900">Demande envoyée avec succès</h3>
        <p className="text-emerald-800 mt-2">
          Merci. Votre demande a bien été reçue. Notre équipe va la traiter.
        </p>
        <button onClick={reset} className="btn-primary mt-6">
          Envoyer une autre demande
        </button>
      </div>
    );
  }

  return (
    <form onSubmit={onSubmit} className="space-y-7">
      {/* ============ 1. INFORMATIONS DE L'ENTREPRISE ============ */}
      <section className="space-y-4">
        <div>
          <h3 className="text-base font-semibold text-slate-900">1. Informations de l’entreprise</h3>
          <p className="text-sm text-slate-500">Ces informations aident à personnaliser la stratégie marketing.</p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          <Field label="Nom de la compagnie *" hint="Le nom officiel de la marque ou de l’entreprise.">
            <input
              className="input-modern"
              placeholder="Ex : Nova Santé"
              value={companyName}
              onChange={(e) => setCompanyName(e.target.value)}
            />
          </Field>
          <Field label="Langue(s) *" hint="Langue(s) dans laquelle(s) vos communications seront produites.">
            <select className="input-modern" value={languages} onChange={(e) => setLanguages(e.target.value)}>
              <option value="">— Sélectionner —</option>
              {COMPANY_LANGUAGES.map((o) => (
                <option key={o.value} value={o.value}>{o.label}</option>
              ))}
            </select>
          </Field>
          <Field label="Lien du site web" hint="Votre site principal (optionnel).">
            <input
              className="input-modern"
              placeholder="https://exemple.com"
              value={websiteUrl}
              onChange={(e) => setWebsiteUrl(e.target.value)}
            />
          </Field>
          <Field label="Lien de la page Facebook" hint="URL complète de votre page Facebook.">
            <input
              className="input-modern"
              placeholder="https://facebook.com/votrepage"
              value={facebookUrl}
              onChange={(e) => setFacebookUrl(e.target.value)}
            />
          </Field>
          <Field label="Lien de la page Instagram" hint="URL complète de votre profil Instagram.">
            <input
              className="input-modern"
              placeholder="https://instagram.com/votrecompte"
              value={instagramUrl}
              onChange={(e) => setInstagramUrl(e.target.value)}
            />
          </Field>
        </div>

        {/* Images de l'entreprise */}
        <div className="space-y-3">
          <div>
            <span className="field-label">Images de l’entreprise</span>
            <p className="field-hint">
              Téléversez vos photos et choisissez une étiquette pour chacune : Avant, Après, Avant/après, Pendant, Équipe ou Autre.
            </p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {companyImages.map((img, i) => (
              <div key={img.key} className="rounded-xl border border-slate-200 bg-white p-3">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs font-semibold text-slate-500">Image {i + 1}</span>
                  <button
                    type="button"
                    onClick={() => removeCompanyImage(img.key)}
                    className="w-7 h-7 rounded-full border border-slate-200 text-slate-400 hover:text-red-600 hover:border-red-200 text-sm"
                    aria-label="Retirer l’image"
                  >
                    ✕
                  </button>
                </div>
                <select
                  className="input-modern !py-2 !text-sm mb-2"
                  value={img.label}
                  onChange={(e) => updateCompanyImage(img.key, { label: e.target.value })}
                >
                  <option value="">Étiquette *</option>
                  {IMAGE_LABELS.map((o) => (
                    <option key={o.value} value={o.value}>{o.label}</option>
                  ))}
                </select>
                {img.path ? (
                  <div className="relative">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={img.path} alt={img.fileName || `Image ${i + 1}`} className="w-full h-32 object-cover rounded-lg border border-slate-200" />
                  </div>
                ) : (
                  <label className="upload-card !p-3">
                    <input
                      type="file"
                      accept="image/*"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) void onCompanyImageFile(img.key, f);
                        e.target.value = '';
                      }}
                    />
                    <div className="upload-card-inner">
                      <div className="upload-icon !w-9 !h-9 !text-base">⬆</div>
                      <div>
                        <div className="upload-title">{img.uploading ? 'Envoi en cours...' : 'Choisir une image'}</div>
                        <div className="upload-sub">PNG, JPG, WEBP</div>
                      </div>
                    </div>
                  </label>
                )}
              </div>
            ))}
          </div>
          <button type="button" onClick={addCompanyImage} className="btn-secondary !py-2.5 !px-4">
            <span className="text-lg leading-none">+</span> Ajouter une image
          </button>
        </div>

        {/* Preuves sociales */}
        <div className="space-y-3">
          <Field
            label="Preuves sociales"
            hint="Décrivez votre contexte et vos preuves sociales : avis clients, témoignages, chiffres clés, publications, récompenses…"
          >
            <textarea
              className="input-modern"
              value={socialProofText}
              onChange={(e) => setSocialProofText(e.target.value)}
              placeholder="Ex : 200 avis Google avec une note de 4,8/5. Témoignages clients disponibles sur notre page Facebook. Prix du meilleur service 2025..."
            />
          </Field>
          <div>
            <span className="field-label">Images des preuves sociales</span>
            <p className="field-hint">Captures d’écran d’avis, photos de témoignages, publications… (optionnel).</p>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            {socialImages.map((img, i) => (
              <div key={img.key} className="relative rounded-xl border border-slate-200 bg-white p-2">
                <button
                  type="button"
                  onClick={() => removeSocialImage(img.key)}
                  className="absolute top-3 right-3 z-10 w-7 h-7 rounded-full bg-white border border-slate-200 text-slate-500 hover:text-red-600 text-sm shadow-sm"
                  aria-label="Retirer l’image"
                >
                  ✕
                </button>
                {img.path ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={img.path} alt={img.fileName || `Preuve ${i + 1}`} className="w-full h-28 object-cover rounded-lg border border-slate-200" />
                ) : (
                  <label className="upload-card !p-2 flex items-center justify-center min-h-[112px]">
                    <input
                      type="file"
                      accept="image/*"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) void onSocialImageFile(img.key, f);
                        e.target.value = '';
                      }}
                    />
                    <div className="upload-title text-center">{img.uploading ? 'Envoi...' : '+ Image'}</div>
                  </label>
                )}
              </div>
            ))}
          </div>
          <button type="button" onClick={addSocialImage} className="btn-secondary !py-2.5 !px-4">
            <span className="text-lg leading-none">+</span> Ajouter une image de preuve sociale
          </button>
        </div>

        {/* Contexte supplémentaire */}
        <Field
          label="Contexte supplémentaire"
          hint="Saisissez manuellement tout contexte utile et joignez éventuellement un document PDF."
        >
          <textarea
            className="input-modern"
            value={extraContext}
            onChange={(e) => setExtraContext(e.target.value)}
            placeholder="Ex : Nous ciblons les familles de la rive sud. Objectif : générer des rendez-vous. Budget : ... Délai : 2 semaines..."
          />
        </Field>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          <Field label="Document PDF (optionnel)" hint="Brief, catalogue, offre, tarifs… Format PDF uniquement (max 10 Mo).">
            <div className="upload-card">
              <input
                type="file"
                accept=".pdf"
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  if (!f) return;
                  setExtraDocName(f.name);
                  try {
                    const p = await uploadFile(f, 'docs');
                    setExtraDocPath(p);
                  } catch (err: any) {
                    setError(err.message);
                  }
                  e.target.value = '';
                }}
              />
              <div className="upload-card-inner">
                <div className="upload-icon">📄</div>
                <div>
                  <div className="upload-title">{extraDocName || 'Cliquer pour ajouter un PDF'}</div>
                  <div className="upload-sub">{extraDocPath ? 'Document téléversé ✓' : 'PDF uniquement (max 10 Mo)'}</div>
                </div>
              </div>
            </div>
          </Field>
        </div>
      </section>

      {/* ============ 2. BRAND KIT ============ */}
      <section className="space-y-4 border-t border-slate-200 pt-6">
        <div>
          <h3 className="text-base font-semibold text-slate-900">2. Brand Kit</h3>
          <p className="text-sm text-slate-500">Ces éléments seront utilisés pour garder une communication cohérente.</p>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          <Field label="Typographie principale *" hint="Police principale de votre marque.">
            <select className="input-modern" value={mainTypography} onChange={(e) => setMainTypography(e.target.value)}>
              <option value="">— Sélectionner —</option>
              {TYPOGRAPHIES.map((o) => (
                <option key={o.value} value={o.value}>{o.label}</option>
              ))}
            </select>
          </Field>
          <Field label="Typographie secondaire" hint="Police complémentaire (optionnel).">
            <select className="input-modern" value={secondaryTypography} onChange={(e) => setSecondaryTypography(e.target.value)}>
              <option value="">— Aucune —</option>
              {TYPOGRAPHIES.map((o) => (
                <option key={o.value} value={o.value}>{o.label}</option>
              ))}
            </select>
          </Field>
          <Field label="Couleur principale *" hint="Couleur hexadécimale principale de la marque.">
            <div className="flex items-center gap-3">
              <input
                type="color"
                className="h-12 w-14 rounded-lg border border-slate-300 bg-white p-1 cursor-pointer"
                value={HEX_RE.test(primaryColor) ? primaryColor : '#4F46E5'}
                onChange={(e) => setPrimaryColor(e.target.value)}
              />
              <input
                className="input-modern"
                placeholder="#4F46E5"
                value={primaryColor}
                onChange={(e) => setPrimaryColor(e.target.value)}
              />
            </div>
          </Field>
          <Field label="Couleur secondaire" hint="Couleur hexadécimale secondaire (optionnel).">
            <div className="flex items-center gap-3">
              <input
                type="color"
                className="h-12 w-14 rounded-lg border border-slate-300 bg-white p-1 cursor-pointer"
                value={HEX_RE.test(secondaryColor) ? secondaryColor : '#0F172A'}
                onChange={(e) => setSecondaryColor(e.target.value)}
              />
              <input
                className="input-modern"
                placeholder="#0F172A"
                value={secondaryColor}
                onChange={(e) => setSecondaryColor(e.target.value)}
              />
            </div>
          </Field>
        </div>

        <Field label="Logo *" hint="Formats conseillés : PNG, JPG, SVG. Le logo sera utilisé dans les visuels.">
          <div className="upload-card">
            <input
              type="file"
              accept="image/*"
              onChange={async (e) => {
                const f = e.target.files?.[0];
                if (!f) return;
                setLogoName(f.name);
                try {
                  const p = await uploadFile(f, 'logos');
                  setLogoPath(p);
                } catch (err: any) {
                  setError(err.message);
                }
                e.target.value = '';
              }}
            />
            <div className="upload-card-inner">
              <div className="upload-icon">⬆</div>
              <div>
                <div className="upload-title">{logoName || 'Cliquer pour choisir un logo'}</div>
                <div className="upload-sub">{logoPath ? 'Logo téléversé ✓' : 'PNG, JPG ou SVG (max 10 Mo)'}</div>
              </div>
            </div>
          </div>
        </Field>
      </section>

      {/* ============ 3. SERVICES ============ */}
      <section className="space-y-4 border-t border-slate-200 pt-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="text-base font-semibold text-slate-900">3. Services</h3>
            <p className="text-sm text-slate-500">Ajoutez de 1 à 4 services. Chaque service a son propre numéro.</p>
          </div>
          <button
            type="button"
            onClick={addService}
            disabled={services.length >= 4}
            className="btn-secondary !py-2.5 !px-4 disabled:opacity-50 disabled:cursor-not-allowed"
            title={services.length >= 4 ? 'Maximum 4 services' : 'Ajouter un service'}
          >
            <span className="text-lg leading-none">+</span> Ajouter un service ({services.length}/4)
          </button>
        </div>

        {services.map((s, i) => (
          <div key={s.key} className="rounded-2xl border border-slate-200 bg-slate-50/60 p-4 md:p-5 space-y-4">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-2 text-sm font-semibold text-slate-800">
                <span className="w-7 h-7 rounded-full bg-indigo-600 text-white text-xs font-bold flex items-center justify-center">
                  {i + 1}
                </span>
                Service {i + 1}
              </span>
              {services.length > 1 && (
                <button
                  type="button"
                  onClick={() => removeService(s.key)}
                  className="text-xs font-medium text-red-600 hover:text-red-700 hover:underline"
                >
                  Retirer ce service
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              <Field label="Type de service *" hint="Nature du service proposé.">
                <select
                  className="input-modern"
                  value={s.serviceType}
                  onChange={(e) => updateService(s.key, { serviceType: e.target.value })}
                >
                  <option value="">— Sélectionner —</option>
                  {SERVICE_TYPES.map((o) => (
                    <option key={o.value} value={o.value}>{o.label}</option>
                  ))}
                </select>
              </Field>
              <Field label="Structure de vente" hint="Comment la vente se déroule-t-elle ?">
                <select
                  className="input-modern"
                  value={s.salesStructure}
                  onChange={(e) => updateService(s.key, { salesStructure: e.target.value })}
                >
                  <option value="">— Sélectionner —</option>
                  {SALES_STRUCTURES.map((o) => (
                    <option key={o.value} value={o.value}>{o.label}</option>
                  ))}
                </select>
              </Field>
            </div>

            <Field label="Description du service *" hint="Décrivez le service, son offre et ses particularités.">
              <textarea
                className="input-modern !min-h-[90px]"
                value={s.description}
                onChange={(e) => updateService(s.key, { description: e.target.value })}
                placeholder="Ex : Installation et entretien de systèmes de climatisation résidentiels, incluant l’évaluation gratuite et le service d’urgence."
              />
            </Field>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              <Field label="Périmètre couvert" hint="Zone principale, zones secondaires et zones non couvertes.">
                <input
                  className="input-modern"
                  placeholder="Ex : principale : Montréal ; secondaires : Laval ; non couvertes : Québec"
                  value={s.coverageArea}
                  onChange={(e) => updateService(s.key, { coverageArea: e.target.value })}
                />
              </Field>
              <Field label="Activité *" hint="Ce service fonctionne-t-il toute l’année ou seulement à certaines périodes ?">
                <select
                  className="input-modern"
                  value={s.activity}
                  onChange={(e) => updateService(s.key, { activity: e.target.value, activeMonths: [] })}
                >
                  <option value="">— Sélectionner —</option>
                  {ACTIVITIES.map((o) => (
                    <option key={o.value} value={o.value}>{o.label}</option>
                  ))}
                </select>
              </Field>
            </div>

            {s.activity === 'SAISONNIERE' && (
              <div>
                <span className="field-label">Mois actifs *</span>
                <div className="grid grid-cols-3 sm:grid-cols-4 lg:grid-cols-6 gap-x-3 gap-y-1.5">
                  {MONTHS.map((m) => (
                    <label key={m.value} className="inline-flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        className="w-3.5 h-3.5 rounded border-slate-300 accent-indigo-600"
                        checked={s.activeMonths.includes(Number(m.value))}
                        onChange={() => toggleMonth(s.key, Number(m.value))}
                      />
                      {m.label}
                    </label>
                  ))}
                </div>
                <span className="field-hint">Cochez les mois pendant lesquels ce service est actif.</span>
              </div>
            )}

            <Field
              label="Contexte supplémentaire"
              hint="Précisions utiles pour ce service, et joignez éventuellement un document PDF."
            >
              <textarea
                className="input-modern !min-h-[80px]"
                value={s.extraContext}
                onChange={(e) => updateService(s.key, { extraContext: e.target.value })}
                placeholder="Ex : Service le plus rentable, marge de 40%, saison de pointe en été..."
              />
            </Field>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              <Field label="Document PDF du service (optionnel)" hint="Fiche technique, grille tarifaire… Format PDF uniquement.">
                <div className="upload-card">
                  <input
                    type="file"
                    accept=".pdf"
                    onChange={async (e) => {
                      const f = e.target.files?.[0];
                      if (!f) return;
                      try {
                        await onServiceDoc(s.key, f);
                      } finally {
                        e.target.value = '';
                      }
                    }}
                  />
                  <div className="upload-card-inner">
                    <div className="upload-icon">📄</div>
                    <div>
                      <div className="upload-title">{s.docName || 'Cliquer pour ajouter un PDF'}</div>
                      <div className="upload-sub">{s.extraDocPath ? 'Document téléversé ✓' : 'PDF uniquement (max 10 Mo)'}</div>
                    </div>
                  </div>
                </div>
              </Field>
            </div>
          </div>
        ))}
      </section>

      {error && (
        <p className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-xl px-4 py-3">{error}</p>
      )}

      <div className="flex flex-wrap items-center justify-end gap-3 border-t border-slate-200 pt-5">
        <button
          type="button"
          onClick={() => {
            if (onCancel) onCancel();
            else reset();
          }}
          className="btn-secondary"
        >
          {onCancel ? 'Annuler' : 'Effacer'}
        </button>
        <button disabled={saving} className="btn-primary min-w-[200px]">
          {saving ? 'Envoi en cours...' : submitLabel}
        </button>
      </div>
    </form>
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
