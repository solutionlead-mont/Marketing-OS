export const WORKFLOW_STEPS = [
  { key: 'profile', order: 1, title: 'Services & avatars', agent: "Architecte de l’avatar client" },
  { key: 'offres', order: 2, title: 'Offres', agent: 'Architecte des offres' },
  { key: 'captures', order: 3, title: 'Captures', agent: 'Architecte des captures' },
  { key: 'concept', order: 4, title: 'Concept', agent: 'Stratège concept publicitaire' },
  { key: 'redactions', order: 5, title: 'Rédactions', agent: 'Architecte publicitaire' },
  { key: 'images', order: 6, title: 'Images', agent: 'Architecte des images' },
  { key: 'production', order: 7, title: 'Production', agent: 'Agent responsable de l’assemblage final' },
] as const;

export type WorkflowStepKey = typeof WORKFLOW_STEPS[number]['key'];
