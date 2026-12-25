// Adaptateur entre le modèle Request enrichi (liste de services, périmètres)
// et le contexte attendu par les fonctions de génération IA (ai.ts),
// qui utilisent encore les chaînes `service` et `region`.

export type ServiceRow = {
  order: number;
  description: string;
  serviceType: string;
  coverageArea?: string | null;
  languages: string;
  activity: string;
};

export type AiRequestRow = {
  companyName: string;
  languages?: string | null;
  websiteUrl?: string | null;
  socialProofText?: string | null;
  extraContext?: string | null;
  mainTypography?: string | null;
  secondaryTypography?: string | null;
  primaryColor?: string | null;
  secondaryColor?: string | null;
  logoPath?: string | null;
  services: ServiceRow[];
};

export type AiRequestContext = {
  companyName: string;
  service: string;
  region: string;
  extraContext?: string | null;
  mainTypography?: string | null;
  secondaryTypography?: string | null;
  primaryColor?: string | null;
  secondaryColor?: string | null;
  logoPath?: string | null;
};

/** Résumé des services, ex : "Refroidissement ; Installation de climatisation" */
export function summarizeServices(services: ServiceRow[]): string {
  if (!services.length) return 'N/A';
  return services.map((s) => s.description.trim()).filter(Boolean).join(' ; ') || 'N/A';
}

/** Résumé des périmètres couverts, ex : "Montréal ; Rive-Sud" */
export function summarizeCoverage(services: ServiceRow[]): string {
  const areas = services.map((s) => s.coverageArea?.trim()).filter(Boolean) as string[];
  return areas.length ? [...new Set(areas)].join(' / ') : 'N/A';
}

export function toAiContext(request: AiRequestRow): AiRequestContext {
  return {
    companyName: request.companyName,
    service: summarizeServices(request.services),
    region: summarizeCoverage(request.services),
    extraContext: request.extraContext,
    mainTypography: request.mainTypography,
    secondaryTypography: request.secondaryTypography,
    primaryColor: request.primaryColor,
    secondaryColor: request.secondaryColor,
    logoPath: request.logoPath,
  };
}
