export const WORKFLOW_STEPS = [
  { key: 'profile', order: 1, title: 'Profil & étude de marché', agent: "Agent responsable de l'étude de marché" },
  { key: 'strategy', order: 2, title: 'Stratégie & angle marketing', agent: "Agent responsable de la stratégie" },
  { key: 'promises', order: 3, title: 'Promesses', agent: "Agent responsable des promesses" },
  { key: 'components', order: 4, title: 'Composants', agent: "Agent responsable des composants" },
  { key: 'variants', order: 5, title: 'Variantes de messages et offres', agent: "Agent responsable de l'assemblage des variantes de messages et des offres" },
  { key: 'ads', order: 6, title: 'Rédaction des publicités', agent: "Agent responsable de la rédaction des publicités" },
  { key: 'production_doc', order: 7, title: 'Document de production publicitaire', agent: "Agent responsable de la rédaction du document de production publicitaire" },
  { key: 'images', order: 8, title: "Génération des images", agent: "Agent responsable de la génération des images" },
  { key: 'final_assembly', order: 9, title: 'Assemblage final', agent: "Agent responsable de l'assemblage final" },
] as const;

export type WorkflowStepKey = typeof WORKFLOW_STEPS[number]['key'];
