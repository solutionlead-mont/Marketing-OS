// Constantes partagées entre le formulaire client, le popup admin et le dashboard.

export type Option = { value: string; label: string };

/** Section 1 — Langues de l'entreprise */
export const COMPANY_LANGUAGES: Option[] = [
  { value: 'FR', label: 'Français' },
  { value: 'EN', label: 'Anglais' },
  { value: 'FR_EN', label: 'Français et Anglais' },
];

/** Section 1 — Étiquettes des images de l'entreprise */
export const IMAGE_LABELS: Option[] = [
  { value: 'AVANT', label: 'Avant' },
  { value: 'APRES', label: 'Après' },
  { value: 'AVANT_APRES', label: 'Avant/après' },
  { value: 'PENDANT', label: 'Pendant' },
  { value: 'EQUIPE', label: 'Équipe' },
  { value: 'AUTRE', label: 'Autre' },
];

/** Section 2 — Typographies (polices Google Fonts populaires) */
export const TYPOGRAPHIES: Option[] = [
  { value: 'Montserrat', label: 'Montserrat' },
  { value: 'Poppins', label: 'Poppins' },
  { value: 'Playfair Display', label: 'Playfair Display' },
  { value: 'Inter', label: 'Inter' },
  { value: 'Lato', label: 'Lato' },
  { value: 'Roboto', label: 'Roboto' },
  { value: 'Open Sans', label: 'Open Sans' },
  { value: 'Raleway', label: 'Raleway' },
  { value: 'Oswald', label: 'Oswald' },
  { value: 'Merriweather', label: 'Merriweather' },
  { value: 'Nunito', label: 'Nunito' },
  { value: 'Source Sans Pro', label: 'Source Sans Pro' },
  { value: 'DM Sans', label: 'DM Sans' },
  { value: 'Plus Jakarta Sans', label: 'Plus Jakarta Sans' },
  { value: 'Bebas Neue', label: 'Bebas Neue' },
];

/** Section 3 — Type de service */
export const SERVICE_TYPES: Option[] = [
  { value: 'RESIDENTIEL', label: 'Service résidentiel' },
  { value: 'EN_LIGNE_PARTICULIERS', label: 'Service en ligne aux particuliers' },
  { value: 'EN_LIGNE_ENTREPRISES', label: 'Service en ligne aux entreprises' },
];

/** Section 3 — Structure de vente */
export const SALES_STRUCTURES: Option[] = [
  { value: 'VENTE_SUR_PLACE', label: 'Vente sur place' },
  { value: 'VENTE_A_DISTANCE', label: 'Vente à distance' },
  { value: 'HYBRIDE', label: 'Hybride' },
];

/** Section 3 — Activité */
export const ACTIVITIES: Option[] = [
  { value: 'SAISONNIERE', label: 'Saisonnière' },
  { value: 'ANNUELLE', label: 'Annuelle' },
];

/** Section 3 — Mois actifs (activité saisonnière) */
export const MONTHS: Option[] = [
  { value: '1', label: 'Janvier' },
  { value: '2', label: 'Février' },
  { value: '3', label: 'Mars' },
  { value: '4', label: 'Avril' },
  { value: '5', label: 'Mai' },
  { value: '6', label: 'Juin' },
  { value: '7', label: 'Juillet' },
  { value: '8', label: 'Août' },
  { value: '9', label: 'Septembre' },
  { value: '10', label: 'Octobre' },
  { value: '11', label: 'Novembre' },
  { value: '12', label: 'Décembre' },
];

/** Étiquettes de langues utilisables partout (checkboxes et affichage) */
export const SERVICE_LANGUAGES: Option[] = [
  { value: 'FR', label: 'Français' },
  { value: 'EN', label: 'Anglais' },
];

export function labelOf(options: Option[], value?: string | null): string {
  return options.find((o) => o.value === value)?.label || '—';
}

export function companyLanguageLabel(value?: string | null): string {
  return labelOf(COMPANY_LANGUAGES, value);
}
