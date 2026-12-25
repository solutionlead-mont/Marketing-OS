export const WORKFLOW_STEPS = [
  { key: 'profile', order: 1, title: 'Services & avatars', agent: "Architecte de l’avatar client" },
  { key: 'offres', order: 2, title: 'Offres', agent: 'Agent responsable des offres' },
  { key: 'captures', order: 3, title: 'Captures', agent: 'Architecte des captures' },
  { key: 'redactions', order: 4, title: 'Rédactions', agent: 'Agent responsable de la rédaction des publicités' },
  { key: 'images', order: 5, title: 'Images', agent: 'Agent responsable de la génération des images' },
  { key: 'production', order: 6, title: 'Production', agent: 'Agent responsable de l’assemblage final' },
] as const;

export type WorkflowStepKey = typeof WORKFLOW_STEPS[number]['key'];
