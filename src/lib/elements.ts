import { prisma } from '@/lib/prisma';
import { buildStepPrompt, callClaude, generateStepArtifacts, PreviousStep } from '@/lib/ai';
import { toAiContext } from '@/lib/request-context';
import { cascadeInvalidation, createStepVersion } from '@/lib/versions';

/* ---------- Éléments structurés : avatars (AV), offres (O), captures (CAP), rédactions (AD) ---------- */

export const STRUCTURED_STEPS = ['offres', 'captures', 'concept', 'redactions', 'images'] as const;
export type StructuredStepKey = (typeof STRUCTURED_STEPS)[number];

// Étapes dotées d'un panneau d'éléments. « profile » a des éléments (les avatars)
// mais son contenu reste le document d'étude de marché éditable — il n'est PAS
// dérivé des éléments (contrairement aux étapes structurées).
export const ELEMENT_STEP_KEYS = ['profile', 'offres', 'captures', 'concept', 'redactions', 'images'] as const;
export type ElementStepKey = (typeof ELEMENT_STEP_KEYS)[number];

export function isStructuredStep(stepKey: string): stepKey is StructuredStepKey {
  return (STRUCTURED_STEPS as readonly string[]).includes(stepKey);
}

export function hasElements(stepKey: string): stepKey is ElementStepKey {
  return (ELEMENT_STEP_KEYS as readonly string[]).includes(stepKey);
}

export type ObjectItemField = {
  key: string;
  label: string;
  type: 'text' | 'textarea' | 'select' | 'checkbox';
  options?: string[];
};

export type ElementField = {
  key: string;
  label: string;
  type: 'text' | 'textarea' | 'list' | 'select' | 'file' | 'repeatable' | 'localized' | 'components' | 'variants' | 'objects' | 'numberedVariants';
  placeholder?: string;
  options?: string[]; // pour select
  component?: { prefix: string }; // pour components (GA / BO / LM / RA / UR)
  templateKeys?: string[]; // clés suggérées pour un champ localized / objet
  itemFields?: ObjectItemField[]; // définition des champs d'un élément de type 'objects'
  variantKind?: 'H' | 'B' | 'C'; // préfixe numéroté pour 'numberedVariants'
  visibleWhen?: { key: string; is: string }; // affiché seulement si la valeur d'un autre champ correspond
};

export type ElementConfig = {
  prefix: string; // AV | O | CAP | AD
  singular: string;
  plural: string;
  fields: ElementField[];
  aiSpec: string;
};

export const ELEMENT_CONFIGS: Record<ElementStepKey, ElementConfig> = {
  profile: {
    prefix: 'AV',
    singular: 'Avatar',
    plural: 'Avatars',
    fields: [
      { key: 'serviceCible', label: '1. Service ciblé', type: 'text', placeholder: 'S-01' },
      { key: 'description', label: '2. Description de l’avatar', type: 'textarea', placeholder: 'Segment, situation, rôle dans la décision' },
      { key: 'langue', label: '3. Langue de l’avatar', type: 'select', options: ['Français', 'Anglais'] },
      { key: 'contraintes', label: '4. Contraintes spécifiques au périmètre couvert', type: 'textarea', placeholder: 'Zone principale / secondaires / limites de couverture' },
      { key: 'probleme', label: '5. Problème (un seul, permanent)', type: 'textarea', placeholder: 'Un seul problème précis que le service peut régler' },
      { key: 'problemeFormule', label: '6. Comment ils formulent le problème (mots pour mots)', type: 'textarea', placeholder: '[CITATION P-xx] « … » ou [HYPOTHÈSE] …' },
      { key: 'solution', label: '7. Description de la solution (service)', type: 'textarea', placeholder: 'Comment le service résout concrètement ce problème' },
      { key: 'concurrents', label: '8. Services concurrents qui peuvent régler le même problème', type: 'list', placeholder: 'Concurrent 1, Concurrent 2' },
      { key: 'clientele', label: '9. Type de clientèle', type: 'select', options: ['Services aux particuliers', 'Services aux entreprises'] },
      {
        key: 'conscience',
        label: '10. Niveau de conscience',
        type: 'select',
        options: [
          'Inconscient du problème',
          'Conscient du problème, inconscient de la solution',
          'Conscient de la solution (s’informe)',
          'Conscient de l’offre (prêt à acheter)',
        ],
      },
      { key: 'passageConscience', label: '11. Comment le faire passer jusqu’au niveau « Prêt à acheter »', type: 'textarea', placeholder: 'Une étape par niveau restant + message' },
      { key: 'situationDesiree', label: '12. Situation désirée (objectif)', type: 'textarea' },
      { key: 'situationFormulee', label: '13. Comment ils formulent leur situation désirée (mots pour mots)', type: 'textarea', placeholder: '[CITATION P-xx] « … » ou [HYPOTHÈSE] …' },
      { key: 'histoire', label: '14. Ce qui s’est passé pour qu’il se retrouve dans cette situation', type: 'textarea', placeholder: 'Les causes (le problème permanent, distinct du déclencheur)' },
      { key: 'sentiment', label: '15. Comment il se sent par rapport à ça (mots pour mots)', type: 'textarea', placeholder: '[CITATION P-xx] « … » ou [HYPOTHÈSE] …' },
      { key: 'croyance', label: '16. Qu’est-ce qu’il pense qui va régler ça', type: 'textarea' },
      { key: 'realite', label: '17. Qu’est-ce qui va réellement le régler', type: 'textarea' },
      { key: 'prejuges', label: '18. Préjugés des prospects par rapport au service (mots pour mots)', type: 'textarea', placeholder: '[CITATION P-xx] « … » ou [HYPOTHÈSE] …' },
      { key: 'hesitationDelai', label: '19. Hésitations sur le délai', type: 'textarea', placeholder: 'Hésitation + réponse honnête' },
      { key: 'hesitationResultat', label: '20. Hésitations sur le résultat', type: 'textarea', placeholder: 'Hésitation + réponse honnête' },
      { key: 'hesitationBudget', label: '21. Hésitations sur le budget', type: 'textarea', placeholder: 'Hésitation + réponse honnête' },
      { key: 'hesitationEfforts', label: '22. Hésitations sur les efforts', type: 'textarea', placeholder: 'Hésitation + réponse honnête' },
      { key: 'typeProspect', label: '23. Type de prospect visé', type: 'select', options: ['En recherche', 'Compare les prestataires', 'A abandonné son projet', 'Ne cherche pas encore'] },
      { key: 'zonesConcernees', label: '24. Zones concernées', type: 'textarea', placeholder: 'Principale, secondaires, différences utiles' },
      { key: 'evenementDeclencheur', label: '25. Événement déclencheur', type: 'textarea', placeholder: 'Catégorie + description (distinct du problème permanent)' },
      { key: 'solutionsEssayees', label: '26. Solutions déjà essayées et raison de l’échec', type: 'textarea' },
      { key: 'refus', label: '27. Ce qu’il refuse désormais de faire', type: 'textarea' },
      { key: 'convaincre', label: '28. Ce qui pourrait le convaincre de changer', type: 'textarea' },
      { key: 'motsCles', label: '29. Mots-clés associés', type: 'list', placeholder: 'expression (intention : S’informer / Comparer / Acheter)' },
      { key: 'score', label: '30. Score', type: 'text', placeholder: 'D_/5 + F_/5 + I_/5 + A_/5 = _/20' },
      { key: 'preuvesUtilisees', label: '31. Preuves utilisées', type: 'textarea', placeholder: 'P-xx, P-xx…' },
      { key: 'niveauConfiance', label: '32. Niveau de confiance', type: 'select', options: ['Élevé', 'Moyen', 'Faible'] },
      { key: 'raisonConfiance', label: '33. Raison de ce niveau', type: 'textarea' },
      { key: 'aVerifier', label: '34. À vérifier auprès de vrais clients', type: 'list', placeholder: '3 questions à poser' },
      { key: 'contexteSupplementaire', label: 'Contexte supplémentaire', type: 'textarea', placeholder: 'Hypothèses, éléments [HORS ZONE] / [À COMPLÉTER], notes' },
      { key: 'contextePdf', label: 'Contexte supplémentaire — document PDF', type: 'file' },
    ],
    aiSpec:
      'RÔLE : chercheur client (Customer Research) et stratège marketing pour entreprises de services. ' +
      '1 fiche = 1 segment = 1 seul problème permanent = 1 langue. ' +
      'Preuves : étiquette chaque extrait [CITATION P-xx] (texte exact, langue d’origine, URL enregistrée), [TRADUCTION P-xx], [RÉSUMÉ P-xx] ou [HYPOTHÈSE]. ' +
      'Un résumé d’avis n’est pas une citation ; une phrase générée n’est jamais une citation ; pas d’URL/document vérifiable = pas de [CITATION]. ' +
      'Champs « mots pour mots » (problemeFormule, situationFormulee, sentiment, prejuges) : citations d’abord ; à défaut [HYPOTHÈSE] clairement séparées. ' +
      'Sépare toujours problème permanent (5) et événement déclencheur (25). Hésitations = hésitation + réponse honnête. ' +
      'Score (30) : DOULEUR/5 + FRÉQUENCE OBSERVÉE/5 + INTENTION D’ACHAT/5 + ADÉQUATION/5 = /20, justifié par P-xx (sans preuve : 1 pour D/F/I). Adéquation 1-2 = problème écarté. ' +
      'Canal suggéré : Intention 4-5 → Google Ads/SEO local ; Douleur 4-5 avec Intention 1-3 → Facebook Ads. ' +
      'Confiance (32-33) : Élevé (>=5 sources, >=2 types, dont une dans la zone et une C2/C3/C4) ; Moyen (>=2 sources) ; Faible (0-1 source ou surtout [HYPOTHÈSE]). ' +
      'Langue : si l’entreprise cible FR et EN, DEUX fiches PAR problème (même problème, une en Français, une en Anglais — recherche d’expressions refaite, pas une traduction). ' +
      'Champs autorisés : ' +
      'serviceCible, description, langue ("Français"|"Anglais"), contraintes, probleme, problemeFormule, solution, concurrents (liste), ' +
      'clientele ("Services aux particuliers"|"Services aux entreprises"), conscience (valeur exacte parmi les 4 niveaux), passageConscience, ' +
      'situationDesiree, situationFormulee, histoire, sentiment, croyance, realite, prejuges, ' +
      'hesitationDelai, hesitationResultat, hesitationBudget, hesitationEfforts, ' +
      'typeProspect ("En recherche"|"Compare les prestataires"|"A abandonné son projet"|"Ne cherche pas encore"), zonesConcernees, evenementDeclencheur, ' +
      'solutionsEssayees, refus, convaincre, motsCles (liste), score, preuvesUtilisees, niveauConfiance ("Élevé"|"Moyen"|"Faible"), raisonConfiance, aVerifier (liste), contexteSupplementaire. ' +
      'Ne produis PAS "contextePdf". Info introuvable = [À COMPLÉTER]. Aucune invention de fait, de prix ou d’URL.',
  },
  offres: {
    prefix: 'O',
    singular: 'Offre',
    plural: 'Offres',
    fields: [
      { key: 'numeroOffre', label: '1. Numéro de l’offre', type: 'text', placeholder: 'OF-001' },
      { key: 'avatarsCibles', label: '2. Avatar(s) ciblé(s)', type: 'list', placeholder: 'AV-01, AV-03' },
      { key: 'serviceLie', label: '3. Service lié', type: 'text', placeholder: 'SV-01 / S-01' },
      { key: 'langues', label: '4. Langue(s)', type: 'select', options: ['Français', 'Anglais', 'Les deux'] },
      { key: 'textesParLangue', label: '5-6. Nom de l’offre (3 propositions) & Promesse principale', type: 'localized' },
      { key: 'mecanismeAttraction', label: '7. Mécanisme d’attraction', type: 'select', options: ['Douleur / solution', 'Offre', 'Autorité / preuve sociale', 'Curiosité', 'FOMO'] },
      { key: 'pourquoiMecanisme', label: '8. Pourquoi ce mécanisme', type: 'textarea' },
      { key: 'mecanismeActivation', label: '9. Mécanisme d’activation', type: 'select', options: ['Durée limitée', 'Places limitées', 'Gratuité', 'Rabais', 'Bonus', 'Aucun'] },
      { key: 'conditionActivation', label: '10. Condition réelle de l’activation', type: 'textarea', placeholder: '[CONFIRMÉ] / [À CONFIRMER] — jamais inventée' },
      { key: 'lienDeclencheur', label: '11. Lien avec le déclencheur de l’avatar', type: 'textarea' },
      { key: 'differenceSolutions', label: '12. Différence avec les solutions déjà essayées', type: 'textarea' },
      { key: 'contenuOffre', label: '13. Contenu de l’offre', type: 'textarea' },
      { key: 'benefices', label: '14. Bénéfices (4 maximum, 5 à 7 mots chacun)', type: 'repeatable', placeholder: 'Résultat concret en 5 à 7 mots' },
      { key: 'prixIncitatif', label: '15. Prix ou incitatif', type: 'textarea', placeholder: '[CONFIRMÉ] ou [À CONFIRMER] — aucun prix inventé' },
      { key: 'preuves', label: '16. Preuves à utiliser', type: 'repeatable', placeholder: '[CONFIRMÉ] avis, photo, témoignage autorisé, PPUB-xx' },
      { key: 'reponseDelai', label: '17. Réponse à l’hésitation sur le délai', type: 'textarea' },
      { key: 'reponseResultat', label: '18. Réponse à l’hésitation sur le résultat', type: 'textarea' },
      { key: 'reponseBudget', label: '19. Réponse à l’hésitation sur le budget', type: 'textarea' },
      { key: 'reponseEfforts', label: '20. Réponse à l’hésitation sur les efforts', type: 'textarea' },
      { key: 'prochaineEtape', label: '21. Prochaine étape pour le prospect', type: 'textarea' },
      { key: 'risques', label: '22. Risques (marge, capacité, chasseurs d’aubaines, autres)', type: 'repeatable' },
      { key: 'statutOffre', label: '23. Statut de l’offre', type: 'select', options: ['Brouillon', 'À valider', 'Validée'] },
      { key: 'garanties', label: 'Garanties (GA-001)', type: 'components', component: { prefix: 'GA' } },
      { key: 'bonus', label: 'Bonus (BO-001)', type: 'components', component: { prefix: 'BO' } },
      { key: 'leadMagnets', label: 'Lead magnets (LM-001)', type: 'components', component: { prefix: 'LM' } },
      { key: 'raretes', label: 'Rareté (RA-001)', type: 'components', component: { prefix: 'RA' } },
      { key: 'urgences', label: 'Urgence (UR-001)', type: 'components', component: { prefix: 'UR' } },
      { key: 'composantsRecommandes', label: 'Composants recommandés (2-3 max) et pourquoi', type: 'textarea' },
      { key: 'variantes', label: 'Variantes (VA-001) — 3 au départ, 1 élément changé par variante', type: 'variants' },
      { key: 'messageGlobalParLangue', label: 'Message global (MG-001) — base pour Rédactions, ≤200 mots', type: 'localized' },
      { key: 'pubsCitees', label: 'Publicités citées [PUB-xx]', type: 'list', placeholder: 'PUB-001, PUB-002' },
      { key: 'questionsEntreprise', label: 'Questions à poser à l’entreprise', type: 'repeatable' },
      { key: 'controleFinal', label: 'Contrôle final (8 questions : OUI / NON / À CONFIRMER)', type: 'repeatable', placeholder: '1. OUI — L’offre règle-t-elle le problème de l’avatar ?' },
      { key: 'avertissementConfiance', label: 'Avertissement confiance / prudence', type: 'text', placeholder: '[À TESTER AVEC PRUDENCE] si confiance Faible' },
      { key: 'sourceDonneesVersion', label: 'Version des données d’entrée', type: 'text', placeholder: 'Signature SV/AV + date' },
      { key: 'contexteSupplementaire', label: 'Contexte supplémentaire', type: 'textarea', placeholder: 'Hypothèses, éléments [À CONFIRMER], notes' },
      { key: 'contextePdf', label: 'Contexte supplémentaire — document PDF', type: 'file' },
    ],
    aiSpec:
      'RÔLE : Architecte des offres. UNE offre par problème et segment : deux avatars identiques dans deux langues partagent LA MÊME offre (avatarsCibles = ["AV-01","AV-03"], langues = "Les deux"), avec des textes propres à chaque langue dans textesParLangue et messageGlobalParLangue. ' +
      'Utilise en priorité les champs AV : problème (5), mots pour mots (6,13,15), conscience (10), préjugés (18), hésitations (19-22), déclencheur (25), solutions essayées/refus/convaincre (26-28), confiance (32). ' +
      'Si confiance = « Faible », avertissement obligatoire + [À TESTER AVEC PRUDENCE] dans avertissementConfiance. ' +
      'Étiquettes : [CONFIRMÉ] fourni/validé par l’entreprise ; [PROPOSITION] idée de l’agent ; [À CONFIRMER] info manquante ; [PUB-xx] observé dans une pub enregistrée. ' +
      'Par défaut : mécanisme d’attraction « Douleur / solution ». Adapte au niveau de conscience : inconscient/conscient du problème → éducation, diagnostic, étape facile ; conscient de la solution → comparaison, preuves, différence ; prêt à acheter → prix, disponibilité, garantie, rendez-vous. ' +
      'textesParLangue et messageGlobalParLangue : objet { "Français": {"nomOffre":[3 propositions],"promessePrincipale":"...","messageGlobal":"..."}, "Anglais": {...} }. ' +
      'Message global (MG-001) : base commune pour Rédactions, PAS l’annonce finale ; ordre : accroche (le problème), conséquence, promesse et solution, différence, bénéfices, preuves [CONFIRMÉ], CTA et suite ; 200 mots MAX ; mots de l’avatar ; un avis client n’est jamais un témoignage de l’entreprise. ' +
      'variantes : tableau d’objets {"code":"VA-001","langue":"Français","elementTeste":"Accroche|Promesse|Garantie|Bonus|Lead magnet|Incitatif|Preuve|Appel à l’action","angle":"Douleur|Résultat|Budget|Délai|Efforts|Différenciation|Preuve sociale","versionTemoins":"...","nouvelleVersion":"...","texteComplet":"...","hypothese":"Nous pensons que... parce que..."} ; 3 variantes au départ, CHACUNE ne change QU’UN seul élément du témoin, sur un élément/angle pas encore testé. ' +
      'composants (garanties GA / bonus BO / leadMagnets LM / raretes RA / urgences UR) : tableaux d’objets {"code":"GA-001","hesitation":"Délai|Résultat|Budget|Efforts|Déclencheur|Aucune","label":"[PROPOSITION]|[CONFIRMÉ]|[À CONFIRMER]|[PUB-xx]","texte":"..."}. ' +
      'Formats : GA « Si vous n’obtenez pas [promesse mesurable] [dans tel délai], nous [conséquence], si [condition] » (toujours [PROPOSITION], indiquer le coût possible) ; BO « [Nom avec bénéfice] (valeur de X $) : [description] + [hésitation résolue] + [condition] » (valeur uniquement si prix réellement pratiqué) ; LM [Guide|Checklist|Diagnostic|Calculateur|Modèle|Consultation|Autre] : contenu, bénéfice, lien problème, étape suivante ; RA « Seulement [nombre] [places/bonus] [période] [personnes], parce que [raison réelle] » ; UR « [Ce qu’il obtient] s’il [action] avant le [date précise] » (pas de compte à rebours). ' +
      'Recommande 2 ou 3 composants MAXIMUM par offre et explique dans composantsRecommandes. Laisse VIDES les composants non pertinents ou sans condition réelle. ' +
      'RÈGLES ABSOLUES : n’invente ni prix, ni résultat, ni témoignage, ni capacité, ni condition ; « peut aider à » ne devient jamais « garantit » ; n’affirme pas que le lecteur a un problème de santé, d’argent ou une caractéristique personnelle ; pour santé, finance, emploi, logement ou juridique, signale une vérification des règles locales ; aucune publication sans validation humaine. ' +
      'Contrôle final : 8 entrées « N. OUI|NON|À CONFIRMER — <question> » dans controleFinal ; un NON ou À CONFIRMER aux questions 1, 2, 5, 6 ou 7 empêche le statut « Validée » (mettre « À valider » dans statutOffre). ' +
      'Ne produis PAS de colonne "stableId" ni "contextePdf". Info introuvable = [À CONFIRMER].',
  },
  captures: {
    prefix: 'CAP',
    singular: 'Architecture de capture',
    plural: 'Captures',
    fields: [
      { key: 'codeArchitecture', label: '1. Identifiant de l’architecture', type: 'text', placeholder: 'CA-001' },
      { key: 'numeroOffre', label: '2. Numéro de l’offre associée', type: 'text', placeholder: 'OF-001' },
      { key: 'offreCible', label: 'Offre ciblée (ID stable)', type: 'text', placeholder: 'O-01' },
      { key: 'langues', label: '3. Langue(s) de l’offre', type: 'select', options: ['Français', 'Anglais', 'Les deux'] },
      { key: 'type', label: '4. Type d’architecture', type: 'select', options: ['Facebook Lead Form', 'Tunnel de vente'] },
      { key: 'justification', label: '5. Justification stratégique (pourquoi ce parcours)', type: 'textarea', placeholder: 'Pourquoi cette architecture est adaptée à cette offre et à cet avatar' },
      { key: 'comportementProspect', label: 'Comportement du prospect recherché', type: 'textarea', placeholder: 'Ce que l’on cherche à provoquer (contact rapide vs conviction / réservation)' },
      { key: 'elementsOffre', label: 'Éléments de l’offre justifiant le choix', type: 'textarea' },
      { key: 'avantagesLimites', label: 'Avantages et limites de ce parcours', type: 'textarea' },
      {
        key: 'contenuParLangue',
        label: 'Textes par langue (Hook, opt-in, confirmation, booking page, VSL)',
        type: 'localized',
        templateKeys: [
          'hook', 'headlineOptin', 'bodyOptin', 'ctaOptin', 'confirmation',
          'headlineReservation', 'bodyReservation', 'ctaReservation', 'textesComplementaires',
          'dureeVsl', 'texteParleVsl', 'suggestionsVisuellesVsl', 'momentsPreuvesVsl', 'momentCtaVsl',
        ],
      },
      {
        key: 'questionsFormulaire',
        label: 'D. Questions de qualification du formulaire',
        type: 'objects',
        itemFields: [
          { key: 'langue', label: 'Langue', type: 'select', options: ['Français', 'Anglais'] },
          { key: 'texte', label: 'Texte de la question', type: 'text' },
          { key: 'typeReponse', label: 'Type de réponse', type: 'select', options: ['Texte court', 'Choix unique', 'Choix multiple', 'Numérique', 'Date'] },
          { key: 'options', label: 'Options (séparées par |)', type: 'text' },
          { key: 'obligatoire', label: 'Obligatoire', type: 'checkbox' },
          { key: 'objectif', label: 'Objectif de la question', type: 'text' },
          { key: 'critereQualification', label: 'Critère de qualification', type: 'text' },
        ],
      },
      {
        key: 'coordonnees',
        label: 'E. Champs de coordonnées & préremplissage Facebook',
        type: 'objects',
        itemFields: [
          { key: 'champ', label: 'Champ', type: 'select', options: ['Nom', 'Email', 'Téléphone', 'Autre'] },
          { key: 'obligatoire', label: 'Obligatoire', type: 'checkbox' },
          { key: 'justification', label: 'Justification / nécessité', type: 'text' },
          { key: 'preremplissage', label: 'Préremplissage Facebook', type: 'text' },
        ],
      },
      { key: 'aConfirmer', label: 'Éléments [À CONFIRMER]', type: 'repeatable', placeholder: 'Information manquante à vérifier avant mise en ligne' },
      { key: 'controleFinal', label: 'Contrôle final (10 questions : OUI / NON / À CONFIRMER)', type: 'repeatable', placeholder: '1. OUI — L’architecture correspond-elle à l’offre ?' },
      { key: 'statutArchitecture', label: 'Statut de validation', type: 'select', options: ['Brouillon', 'À valider', 'Validée'] },
      { key: 'sourceOffreVersion', label: 'Version de l’offre associée', type: 'text', placeholder: 'Signature de l’offre + date' },
      { key: 'contexteSupplementaire', label: 'Contexte supplémentaire', type: 'textarea', placeholder: 'Notes, hypothèses, éléments [À CONFIRMER]' },
    ],
    aiSpec:
      'RÔLE : Architecte des captures. UNE architecture de capture PAR offre validée (offreCible = stableId "O-01", numeroOffre = "OF-001", codeArchitecture = "CA-001"…). ' +
      'Choisis "Facebook Lead Form" OU "Tunnel de vente" selon l’offre et l’avatar : formulaire court si l’intérêt est rapide et la qualification courte ; tunnel si le service demande des explications, plusieurs bénéfices, une réservation ou une VSL. ' +
      'NE CHOISIS PAS automatiquement le même type pour toutes les offres. Justifie dans justification, comportementProspect, elementsOffre et avantagesLimites. ' +
      'contenuParLangue est un objet { "Français": {...}, "Anglais": {...} } avec des textes NATURELS par langue (jamais de traduction littérale, jamais « FR / EN ») : ' +
      'Facebook Lead Form → hook, headlineOptin, bodyOptin, ctaOptin, confirmation ; ' +
      'Tunnel de vente → les mêmes + headlineReservation, bodyReservation, ctaReservation, textesComplementaires, dureeVsl, texteParleVsl, suggestionsVisuellesVsl, momentsPreuvesVsl, momentCtaVsl. ' +
      'Le script VSL suit l’ordre : 1 Hook, 2 Identification, 3 Problème, 4 Opportunité, 5 Solution, 6 Bénéfices, 7 Preuves, 8 Objections, 9 Transition, 10 CTA ; indique durée estimée, texte parlé, suggestions visuelles, moments de preuves et d’apparition du CTA. ' +
      'questionsFormulaire : tableau d’objets {langue, texte, typeReponse, options, obligatoire, objectif, critereQualification} — simples, peu nombreuses, uniquement nécessaires. ' +
      'coordonnees : tableau d’objets {champ, obligatoire, justification, preremplissage} — Nom/Email/Téléphone si justifié, tenir compte du préremplissage Facebook. ' +
      'RÈGLES : respecter l’offre, le langage de l’avatar, les objections réellement identifiées ; ne RIEN inventer (preuve, résultat, témoignage, garantie, promesse non validée) ; marquer [À CONFIRMER] ce qui manque ; aucun formulaire surchargé. ' +
      'contrôleFinal : 10 entrées « N. OUI|NON|À CONFIRMER — <question> » ; statutArchitecture = "À valider" tant que le contrôle n’est pas passé.',
  },
  concept: {
    prefix: 'CO',
    singular: 'Concept',
    plural: 'Concepts',
    fields: [
      { key: 'numeroConcept', label: 'Numéro de concept', type: 'text', placeholder: 'CO-001' },
      { key: 'avatarCible', label: '1. Avatar ciblé', type: 'text', placeholder: 'AV-01' },
      { key: 'offreCible', label: '2. Offre ciblée (ID stable)', type: 'text', placeholder: 'O-01' },
      { key: 'codeArchitecture', label: '3. Capture (CA)', type: 'text', placeholder: 'CA-001' },
      { key: 'captureCible', label: 'Architecture de capture (ID stable)', type: 'text', placeholder: 'CAP-01' },
      { key: 'langue', label: 'Langue', type: 'select', options: ['Français', 'Anglais'] },
      {
        key: 'niveauConscience',
        label: '1. Niveau de conscience visé',
        type: 'select',
        options: [
          'Inconscient du problème',
          'Conscient du problème, inconscient de la solution',
          "Conscient de la solution (s'informe)",
          "Conscient de l'offre (prêt à acheter)",
        ],
      },
      { key: 'preuveNiveau', label: "2. Preuve de ce niveau (champ 10 + source ou HYPOTHÈSE)", type: 'textarea' },
      { key: 'saitDeja', label: '3. Ce que le prospect sait déjà', type: 'textarea' },
      { key: 'neSaitPas', label: "4. Ce qu'il ne sait pas encore", type: 'textarea' },
      { key: 'changementAttendu', label: '5. Changement attendu (Avant / Après)', type: 'textarea' },
      {
        key: 'familleConcept',
        label: '6. Famille de concept',
        type: 'select',
        options: [
          'Scène du quotidien', 'Signe discret', 'Erreur fréquente', 'Question',
          'Conséquence', 'Cause cachée', 'Méthode', 'Comparaison',
          'Coulisses', 'Preuve réelle', 'Résultat', 'Offre',
        ],
      },
      { key: 'placeService', label: '7. Place du service', type: 'select', options: ['Absent', 'Suggéré', 'Visible', 'Central'] },
      { key: 'pourquoiConcept', label: '8. Pourquoi ce concept convient à ce niveau', type: 'textarea' },
      { key: 'structureTextePrincipal', label: 'Structure du texte principal', type: 'textarea' },
      { key: 'actionCta', label: 'Action CTA attendue', type: 'text' },
      { key: 'signalCapture', label: 'Signal si la capture ne permet pas cette action', type: 'textarea' },
      { key: 'justificationNiveau', label: 'Justification du niveau (publicité 2 si voisin)', type: 'textarea' },
    ],
    aiSpec:
      "RÔLE : Stratège concept publicitaire (STRATÉGIE DE CONCEPT — OBLIGATOIRE AVANT TOUTE RÉDACTION). " +
      "Pour chaque couple avatar + offre + capture, produire au moins 2 concepts avec 2 familles différentes. " +
      "Publicité 1 : niveau de conscience de l'avatar. Publicité 2 : même niveau ou niveau voisin justifié. " +
      "Respecter strictement les familles autorisées et la place du service par niveau. " +
      "« Personne qui souffre » : 1 maximum par avatar, seulement si aucun autre concept n'est plus clair. " +
      "« Service présenté comme solution » dans le visuel : seulement aux deux derniers niveaux. " +
      "Remplir les 8 champs dans l'ordre ; N'ÉCRIRE AUCUN HOOK, AUCUN BODY NI AUCUN CTA. " +
      "Si la capture liée ne permet pas l'action CTA du niveau, remplir signalCapture. " +
      "Aucune invention de preuve : s'appuyer sur le champ 10 de l'avatar + source ou HYPOTHÈSE ; information manquante = [À COMPLÉTER].",
  },
  redactions: {
    prefix: 'AD',
    singular: 'Publicité',
    plural: 'Rédactions',
    fields: [
      { key: 'numeroPublicite', label: '1. Numéro de la publicité', type: 'text', placeholder: 'RE-001' },
      { key: 'numeroOffre', label: '2. Offre associée (OF)', type: 'text', placeholder: 'OF-001' },
      { key: 'offreCible', label: 'Offre ciblée (ID stable)', type: 'text', placeholder: 'O-01' },
      { key: 'codeArchitecture', label: '3. Capture (CA)', type: 'text', placeholder: 'CA-001' },
      { key: 'captureCible', label: 'Architecture de capture (ID stable)', type: 'text', placeholder: 'CAP-01' },
      { key: 'avatarCible', label: '4. Avatar ciblé', type: 'text', placeholder: 'AV-01' },
      { key: 'messageUtilise', label: '5. Message utilisé', type: 'text', placeholder: 'MG-001 ou VA-001' },
      { key: 'langue', label: '6. Langue (celle de l’avatar)', type: 'select', options: ['Français', 'Anglais'] },
      { key: 'problemeCentral', label: '7. Problème central (un seul)', type: 'textarea' },
      {
        key: 'angle',
        label: '8. Angle',
        type: 'select',
        options: [
          'Conséquences', 'Frustration quotidienne', 'Erreur fréquente', 'Coût de l’inaction',
          'Idée reçue', 'Mauvaise expérience passée', 'Déclencheur', 'Résultat souhaité',
          'Méthode différenciante', 'Objection', 'Offre', 'Preuve',
        ],
      },
      {
        key: 'format',
        label: '9. Format',
        type: 'select',
        options: ['Image statique', 'Vidéo courte', 'Vidéo explicative', 'Carrousel'],
      },
      { key: 'formatRaison', label: 'Raison du format', type: 'text' },
      { key: 'hooks', label: '10. Hooks (RE-xxx-H1, H2…)', type: 'numberedVariants', variantKind: 'H' },
      { key: 'bodies', label: '11. Bodies (RE-xxx-B1, B2…)', type: 'numberedVariants', variantKind: 'B' },
      { key: 'ctas', label: '12. CTAs (RE-xxx-C1, C2…)', type: 'numberedVariants', variantKind: 'C' },
      { key: 'combinaisonActive', label: '13. Combinaison active', type: 'text', placeholder: 'H1 + B1 + C1' },
      { key: 'ideeVisuelle', label: '14. Idée visuelle (pour l’agent Images)', type: 'textarea' },
      { key: 'textePrincipal', label: '15. Texte principal (P.P.S.)', type: 'textarea' },
      {
        key: 'titres',
        label: '16. Titres (3 choix, 1 recommandé)',
        type: 'objects',
        itemFields: [
          { key: 'texte', label: 'Titre', type: 'text' },
          { key: 'recommande', label: 'Recommandé', type: 'checkbox' },
        ],
      },
      {
        key: 'descriptions',
        label: '17. Descriptions (3 choix, 1 recommandée)',
        type: 'objects',
        itemFields: [
          { key: 'texte', label: 'Description', type: 'text' },
          { key: 'recommande', label: 'Recommandée', type: 'checkbox' },
        ],
      },
      {
        key: 'boutonMeta',
        label: '18. Bouton Meta',
        type: 'select',
        options: ['En savoir plus', 'Obtenir un devis', 'S’inscrire', 'Réserver', 'Envoyer un message'],
      },
      { key: 'priorite', label: '19. Priorité', type: 'select', options: ['À lancer', 'Réserve'] },
      { key: 'statutPublicite', label: '20. Statut', type: 'select', options: ['Brouillon', 'À valider', 'Validée'] },
      { key: 'originePhrases', label: '21. Origine des phrases', type: 'repeatable', placeholder: 'champ de l’avatar / CITATION P-xx' },
      { key: 'versionAssemblee', label: 'Version assemblée (combinaison active, prête à copier)', type: 'textarea' },
      { key: 'voixTexteEcranPlan', label: 'Voix / texte à l’écran / plan (vidéo)', type: 'objects', itemFields: [
        { key: 'element', label: 'Élément (Hook / Body / CTA)', type: 'text' },
        { key: 'voix', label: 'Voix off', type: 'textarea' },
        { key: 'texteEcran', label: 'Texte à l’écran', type: 'textarea' },
        { key: 'plan', label: 'Plan / visuel', type: 'textarea' },
      ] },
      { key: 'volumeJustification', label: 'Justification du volume (couple avatar + offre)', type: 'textarea' },
      { key: 'recommandationLancement', label: 'Publicités à lancer en premier (1 ou 2 + pourquoi)', type: 'textarea' },
      { key: 'aCompleter', label: 'Éléments [À COMPLÉTER]', type: 'repeatable', placeholder: 'Information manquante' },
      { key: 'controleFinal', label: 'Contrôle final (10 questions : OUI / NON)', type: 'repeatable', placeholder: '1. OUI — Une seule douleur ?' },
      { key: 'contexteSupplementaire', label: 'Contexte supplémentaire', type: 'textarea' },
    ],
    aiSpec:
      'RÔLE : Architecte publicitaire (framework Pain – Push – Solution). Pour chaque couple avatar + offre, au moins 2 publicités avec 2 angles réellement différents mais 1 seul problème central commun. ' +
      'Créative enregistrée séparément : hooks (H1, H2, H3, H4 : 4 au départ), bodies (B1 : 1), ctas (C1 : 1), combinaisonActive "H1 + B1 + C1", ideeVisuelle. ' +
      'Hook : nomme la douleur/situation, ne révèle pas la solution. Body : développe la MÊME douleur, fonctionne avec TOUS les hooks (ne commence pas par « c’est pourquoi » / « cela »). CTA : une seule action possible sur la capture liée. ' +
      'Respecte les longueurs du format (Image statique : hook ≤6 mots et ≤50 caractères, body 1 ligne ≤10 mots, CTA 2–4 mots ; Vidéo courte / explicative / Carrousel selon le protocole). ' +
      'Texte principal P.P.S. : 1–2 phrases Douleur, 1–2 Push, 1–2 Pont, 1–2 Solution, Transition + 4 bénéfices max (✅ + 5–7 mots), preuve [CONFIRMÉ] facultative, Rappel douleur + CTA. ' +
      '3 titres + 1 recommandé, 3 descriptions + 1 recommandée, bouton Meta par défaut "En savoir plus" cohérent avec la capture. ' +
      'Conformité Meta : parle de la situation, jamais d’une caractéristique personnelle sensible du lecteur ; rien de culpabilisant ; aucune preuve, garantie, prix, urgence ou rareté inventés ; [À COMPLÉTER] si info manquante. ' +
      'Priorité [À lancer | Réserve], statutPublicite "À valider", originePhrases, volumeJustification, recommandationLancement (1–2 pubs), aCompleter, controleFinal (10 « N. OUI|NON — <question> »).',
  },
  images: {
    prefix: 'IM',
    singular: 'Image',
    plural: 'Images',
    fields: [
      { key: 'publiciteAssociee', label: '1. Publicité associée', type: 'text', placeholder: 'RE-001' },
      { key: 'combinaisonUtilisee', label: '2. Combinaison utilisée', type: 'text', placeholder: 'H1 + B1 + C1' },
      { key: 'numeroImage', label: '3. Numéro d’élément', type: 'text', placeholder: 'IM-001' },
      { key: 'carteCarrousel', label: '4. Carte du carrousel (si applicable)', type: 'text', placeholder: 'Carte 1' },
      { key: 'imagePrincipale', label: '5. Image principale', type: 'file' },
      { key: 'direction', label: '6. Direction', type: 'select', options: ['Problème', 'Solution', 'Curiosité'] },
      { key: 'concept', label: '7. Concept et description (9 points)', type: 'textarea' },
      { key: 'source', label: '8. Source', type: 'select', options: ['Image de l’entreprise', 'Image adaptée', 'Image générée'] },
      { key: 'sourceJustification', label: 'Justification du choix de la source (1 phrase)', type: 'textarea' },
      { key: 'fichierOrigine', label: '9. Fichier d’origine (si A ou B)', type: 'file' },
      { key: 'promptGen', label: '10. Prompt utilisé ou adaptations faites', type: 'textarea' },
      { key: 'zoneTexte', label: '11. Zone de texte (position, couleur, contraste, body masqué)', type: 'textarea' },
      { key: 'texteAlternatif', label: '12. Texte alternatif', type: 'textarea' },
      { key: 'statutImage', label: '13. Statut', type: 'select', options: ['À produire', 'En cours de génération', 'À valider', 'Validé', 'À corriger', 'Erreur de génération'] },
      { key: 'carree', label: '14. IM-001-C — Image carrée 1:1 (obligatoire)', type: 'objects', itemFields: [
        { key: 'url', label: 'Image', type: 'text' },
        { key: 'statut', label: 'Statut', type: 'select', options: ['À produire', 'En cours de génération', 'À valider', 'Validé', 'À corriger', 'Erreur de génération'] },
        { key: 'nomFichier', label: 'Nom de fichier', type: 'text' },
      ] },
      { key: 'verticale', label: '15. IM-001-V — Image verticale 9:16 (obligatoire sauf carrousel)', type: 'objects', itemFields: [
        { key: 'url', label: 'Image', type: 'text' },
        { key: 'statut', label: 'Statut', type: 'select', options: ['À produire', 'En cours de génération', 'À valider', 'Validé', 'À corriger', 'Erreur de génération'] },
        { key: 'nomFichier', label: 'Nom de fichier', type: 'text' },
      ] },
      { key: 'portrait', label: '16. IM-001-P — Image portrait 4:5 (facultative)', type: 'objects', itemFields: [
        { key: 'url', label: 'Image', type: 'text' },
        { key: 'statut', label: 'Statut', type: 'select', options: ['À produire', 'En cours de génération', 'À valider', 'Validé', 'À corriger', 'Erreur de génération'] },
        { key: 'nomFichier', label: 'Nom de fichier', type: 'text' },
      ] },
      { key: 'controleQualite', label: 'Contrôle qualité (10 questions : OUI / NON)', type: 'repeatable', placeholder: '1. OUI — L’image illustre-t-elle le hook ?' },
      { key: 'erreursGeneration', label: 'Erreurs de génération (arrêt après 2 échecs)', type: 'repeatable' },
      { key: 'aCompleter', label: 'Éléments [À COMPLÉTER]', type: 'repeatable' },
      { key: 'aConfirmer', label: 'Éléments [À CONFIRMER]', type: 'repeatable' },
      { key: 'avertissement', label: 'Avertissement', type: 'text' },
      { key: 'contexteSupplementaire', label: 'Contexte supplémentaire', type: 'textarea' },
    ],
    aiSpec:
      'RÔLE : Architecte des images (directeur artistique Facebook Ads). Une image par publicité validée RE-..., liée à la combinaison active hook + body + CTA. ' +
      'Source A Image de l’entreprise > B Image adaptée (jamais embellir résultat/chantier, changer personne, faux avant/après, toucher l’original) > C Image générée (personne fictive). Justifier en une phrase ; [DROITS À CONFIRMER] si droits non vérifiés. ' +
      'Direction unique [Problème | Solution | Curiosité] ; une seule idée liée au hook, scène réaliste pour la zone de l’avatar. ' +
      'L’image est TOUJOURS produite SANS texte, sans slogan et sans logo ; le hook/body/CTA et le vrai logo sont ajoutés ensuite en calques séparés. ' +
      'Prompt : [type] + [sujet/action] + [décor] + [émotion] + [cadrage] + [lumière/couleurs] + [style] + [zone vide] + [ratio] + « sans texte, sans lettres, sans logo, sans filigrane, sans marque visible ». ' +
      'Formats : 1:1 obligatoire (1080×1080), 9:16 obligatoire sauf carrousel (1080×1920, pas d’étirement, zones masquées 14 % haut / 35 % bas / 6 % côtés), 4:5 facultative (1080×1350). ' +
      'Statuts [À produire | En cours de génération | À valider | Validé | À corriger | Erreur de génération], seul l’humain choisit « Validé » ; arrêt après 2 échecs. ' +
      'Contrôle qualité 10 questions OUI/NON avant « À valider ». Aucune publication sans validation humaine.',
  },
};

/** Champs visibles pour la valeur actuelle d'un autre champ (ex. réservation si Tunnel de vente). */
export function isFieldVisible(field: ElementField, data: Record<string, unknown>): boolean {
  if (!field.visibleWhen) return true;
  return data[field.visibleWhen.key] === field.visibleWhen.is;
}

export type ElementData = Record<string, unknown>;

export type HumanModifiedFields = Record<string, true>;

export type StructuredElement = {
  id: string;
  stableId: string;
  order: number;
  data: ElementData;
  previousData: ElementData | null;
  proposedData?: ElementData | null;
  humanModified?: HumanModifiedFields; // champs modifiés à la main : jamais écrasés par une nouvelle étude
  status: string; // A_VALIDER | VALIDATED
  source: string; // agent | human | regenerate
};

function parseData(json: string | null): ElementData {
  if (!json) return {};
  try {
    const v = JSON.parse(json);
    return v && typeof v === 'object' ? (v as ElementData) : {};
  } catch {
    return {};
  }
}

function toElement(row: {
  id: string;
  stableId: string;
  order: number;
  data: string;
  previousData: string | null;
  proposedData?: string | null;
  humanModified?: string | null;
  status: string;
  source: string;
}): StructuredElement {
  return {
    id: row.id,
    stableId: row.stableId,
    order: row.order,
    data: parseData(row.data),
    previousData: row.previousData ? parseData(row.previousData) : null,
    proposedData: row.proposedData ? parseData(row.proposedData) : null,
    humanModified: row.humanModified ? (parseData(row.humanModified) as HumanModifiedFields) : {},
    status: row.status,
    source: row.source,
  };
}

export async function listElements(requestId: string, stepKey: ElementStepKey): Promise<StructuredElement[]> {
  const rows = await prisma.workflowElement.findMany({
    where: { requestId, stepKey },
    orderBy: { order: 'asc' },
  });
  return rows.map(toElement);
}

/** Prochain ID stable libre : AV-01, O-01, CAP-01… en conservant les IDs existants (traçabilité). */
function nextStableId(existing: string[], prefix: string): string {
  const used = new Set(existing);
  let n = 1;
  while (used.has(`${prefix}-${String(n).padStart(2, '0')}`)) n++;
  return `${prefix}-${String(n).padStart(2, '0')}`;
}

/**
 * « Service ciblé » par défaut des avatars : entrée par défaut du numéro de
 * l'élément (AV-03 → S-03), recadrée au nombre de services existants.
 */
export async function defaultServiceCible(requestId: string, stableId: string): Promise<string> {
  const n = parseInt(stableId.replace(/^AV-/, ''), 10) || 1;
  const count = await prisma.service.count({ where: { requestId } });
  const idx = Math.max(1, Math.min(n, Math.max(count, 1)));
  return `S-${String(idx).padStart(2, '0')}`;
}

/**
 * Défauts serveur des fiches avatars (AV) : « Service ciblé » aligné sur le
 * numéro de l'élément (AV-03 → S-03, recadré au nombre de services) et « Langue »
 * déduite des langues ciblées par la demande. Appliqué AVANT le contrôle de vide
 * pour qu'une fiche vierge crée bien l'élément.
 */
export async function applyProfileDefaults(
  requestId: string,
  stableId: string,
  data: ElementData,
): Promise<ElementData> {
  const out: ElementData = { ...data };
  if (!out.serviceCible) out.serviceCible = await defaultServiceCible(requestId, stableId);
  if (!out.langue) {
    const request = await prisma.request.findUnique({
      where: { id: requestId },
      select: { languages: true },
    });
    const languages = String(request?.languages || '').toUpperCase();
    out.langue = languages.includes('EN') && !languages.includes('FR') ? 'Anglais' : 'Français';
  }
  return out;
}

/**
 * Nettoyage serveur des données d'un élément : seuls les champs autorisés et
 * visibles sont conservés, valeurs non vides. Partagé par les routes POST/PATCH.
 */
function normalizeObjectValue(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (typeof v === 'boolean') {
      if (v) out[k] = true;
      continue;
    }
    const clean = Array.isArray(v)
      ? v.map((x) => String(x ?? '').trim()).filter(Boolean)
      : String(v ?? '').trim();
    if ((Array.isArray(clean) && clean.length) || (typeof clean === 'string' && clean)) out[k] = clean;
  }
  return Object.keys(out).length ? out : null;
}

function normalizeObjectList(value: unknown): Record<string, unknown>[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => (item && typeof item === 'object' && !Array.isArray(item)
      ? normalizeObjectValue(item)
      : item !== undefined && item !== null && String(item).trim()
        ? { texte: String(item).trim() }
        : null))
    .filter((v): v is Record<string, unknown> => !!v && Object.keys(v).length > 0);
}

export function cleanElementData(stepKey: ElementStepKey, raw: Record<string, unknown>): ElementData {
  const cfg = ELEMENT_CONFIGS[stepKey];
  const cleaned: ElementData = {};
  for (const f of cfg.fields) {
    const value = raw[f.key];
    if (value === undefined || value === null || value === '') continue;
    if (f.type === 'localized') {
      if (value && typeof value === 'object' && !Array.isArray(value)) {
        const out: Record<string, unknown> = {};
        for (const [lang, v] of Object.entries(value as Record<string, unknown>)) {
          const inner = normalizeObjectValue(v);
          if (inner) out[lang] = inner;
          else if (String(v ?? '').trim()) out[lang] = String(v).trim();
        }
        if (Object.keys(out).length) cleaned[f.key] = out;
      } else if (typeof value === 'string' && value.trim()) {
        cleaned[f.key] = value.trim();
      }
    } else if (f.type === 'components' || f.type === 'variants' || f.type === 'objects' || f.type === 'numberedVariants') {
      const list = normalizeObjectList(value);
      if (list.length) cleaned[f.key] = list;
    } else if (f.type === 'list' || f.type === 'repeatable') {
      const arr = Array.isArray(value)
        ? value
        : String(value).split(f.type === 'repeatable' ? /\r?\n|\|\|/ : /[,;]+/);
      const list = arr.map((v) => String(v).trim()).filter(Boolean);
      if (list.length) cleaned[f.key] = list;
    } else {
      cleaned[f.key] = String(value).trim();
    }
  }
  for (const f of cfg.fields) {
    if (f.visibleWhen && !isFieldVisible(f, cleaned)) delete cleaned[f.key];
  }
  return cleaned;
}

/** Champs modifiés par l'humain (comparaison JSON) — protégés d'une nouvelle étude IA. */
export function diffHumanModifiedFields(
  stepKey: ElementStepKey,
  before: ElementData,
  after: ElementData,
): HumanModifiedFields {
  const out: HumanModifiedFields = {};
  for (const f of ELEMENT_CONFIGS[stepKey].fields) {
    if (f.type === 'file') continue;
    if (JSON.stringify(before[f.key]) !== JSON.stringify(after[f.key])) out[f.key] = true;
  }
  return out;
}

/**
 * Défauts serveur des offres (O) : numéro OF-001, avatars cibles, langue,
 * mécanisme d'attraction par défaut « Douleur / solution », etc.
 */
export async function applyOffresDefaults(
  requestId: string,
  stableId: string,
  data: ElementData,
): Promise<ElementData> {
  const out: ElementData = { ...data };
  const n = parseInt(stableId.replace(/^O-/, ''), 10) || 1;
  if (!out.numeroOffre) out.numeroOffre = `OF-${String(n).padStart(3, '0')}`;
  if (!out.avatarsCibles) {
    const avatars = await listElements(requestId, 'profile');
    const idx = Math.max(1, Math.min(n, Math.max(avatars.length, 1)));
    out.avatarsCibles = [`AV-${String(idx).padStart(2, '0')}`];
  }
  if (!out.langues) out.langues = 'Français';
  if (!out.mecanismeAttraction) out.mecanismeAttraction = 'Douleur / solution';
  if (!out.mecanismeActivation) out.mecanismeActivation = 'Aucun';
  if (!out.statutOffre) out.statutOffre = 'À valider';
  return out;
}

/** Défauts serveur des architectures de capture (CA-001, OF-001, O-01…). */
export function applyCapturesDefaults(stableId: string, data: ElementData): ElementData {
  const out: ElementData = { ...data };
  const n = parseInt(stableId.replace(/^CAP-/, ''), 10) || 1;
  if (!out.codeArchitecture) out.codeArchitecture = `CA-${String(n).padStart(3, '0')}`;
  if (!out.numeroOffre) out.numeroOffre = `OF-${String(n).padStart(3, '0')}`;
  if (!out.offreCible) out.offreCible = `O-${String(n).padStart(2, '0')}`;
  if (!out.langues) out.langues = 'Français';
  if (!out.type) out.type = 'Facebook Lead Form';
  if (!out.statutArchitecture) out.statutArchitecture = 'À valider';
  return out;
}

/** Défauts serveur des publicités (RE-001, AD-01, bouton Meta par défaut…). */
export function applyRedactionsDefaults(stableId: string, data: ElementData): ElementData {
  const out: ElementData = { ...data };
  const n = parseInt(stableId.replace(/^AD-/, ''), 10) || 1;
  if (!out.numeroPublicite) out.numeroPublicite = `RE-${String(n).padStart(3, '0')}`;
  if (!out.numeroOffre) out.numeroOffre = `OF-${String(n).padStart(3, '0')}`;
  if (!out.offreCible) out.offreCible = `O-${String(n).padStart(2, '0')}`;
  if (!out.codeArchitecture) out.codeArchitecture = `CA-${String(n).padStart(3, '0')}`;
  if (!out.captureCible) out.captureCible = `CAP-${String(n).padStart(2, '0')}`;
  if (!out.langue) out.langue = 'Français';
  if (!out.format) out.format = 'Image statique';
  if (!out.boutonMeta) out.boutonMeta = 'En savoir plus';
  if (!out.priorite) out.priorite = 'Réserve';
  if (!out.statutPublicite) out.statutPublicite = 'À valider';
  if (!out.combinaisonActive) out.combinaisonActive = 'H1 + B1 + C1';
  return out;
}

function renderFieldValue(value: unknown, type: ElementField['type']): string | null {
  if (value === undefined || value === null || value === '') return null;
  if (Array.isArray(value)) {
    if (!value.length) return null;
    if (type === 'repeatable' || type === 'components' || type === 'variants' || type === 'objects' || type === 'numberedVariants') {
      return `\n${value.map((v) => {
        if (v && typeof v === 'object' && !Array.isArray(v)) {
          return `  - ${Object.entries(v as Record<string, unknown>).map(([k, x]) => `${k}: ${Array.isArray(x) ? x.join(' ; ') : typeof x === 'boolean' ? (x ? 'oui' : 'non') : String(x ?? '')}`).join(' | ')}`;
        }
        return `  - ${String(v)}`;
      }).join('\n')}`;
    }
    return value.join(', ');
  }
  if (value && typeof value === 'object') {
    const parts = Object.entries(value as Record<string, unknown>).map(([lang, v]) => {
      if (v && typeof v === 'object' && !Array.isArray(v)) {
        return `${lang} : ${Object.entries(v as Record<string, unknown>).map(([k, x]) => `${k} = ${Array.isArray(x) ? x.join(' ; ') : String(x ?? '')}`).join(' | ')}`;
      }
      return `${lang} : ${String(v ?? '')}`;
    });
    return parts.length ? `\n${parts.map((p) => `  - ${p}`).join('\n')}` : null;
  }
  return String(value);
}

/** Rend le Markdown de l'étape à partir de ses éléments (source de vérité : les éléments). */
export function renderElementsMarkdown(stepKey: ElementStepKey, elements: StructuredElement[]): string {
  const cfg = ELEMENT_CONFIGS[stepKey];
  const lines: string[] = [`# ${cfg.plural}`, ''];

  for (const el of elements) {
    lines.push(`## ${el.stableId} — ${elementTitle(el)}`, '');
    for (const f of cfg.fields) {
      if (!isFieldVisible(f, el.data)) continue;
      const text = renderFieldValue(el.data[f.key], f.type);
      if (text) lines.push(`- **${f.label}** : ${text}`);
    }
    if (el.status !== 'VALIDATED') lines.push('- **Statut** : À valider');
    lines.push('');
  }

  return lines.join('\n').trim();
}

export function elementTitle(el: StructuredElement): string {
  const d = el.data;
  const localized = d.textesParLangue && typeof d.textesParLangue === 'object' && !Array.isArray(d.textesParLangue)
    ? (d.textesParLangue as Record<string, unknown>)
    : null;
  const firstLocalized = localized ? (localized.Français || localized.Anglais || Object.values(localized)[0]) : null;
  const fromLocalized = firstLocalized && typeof firstLocalized === 'object' && !Array.isArray(firstLocalized)
    ? (firstLocalized as Record<string, unknown>).nomOffre
    : null;
  const capLoc = d.contenuParLangue && typeof d.contenuParLangue === 'object' && !Array.isArray(d.contenuParLangue)
    ? (d.contenuParLangue as Record<string, unknown>)
    : null;
  const capFirst = capLoc ? (capLoc.Français || capLoc.Anglais || Object.values(capLoc)[0]) : null;
  const capHeadline = capFirst && typeof capFirst === 'object' && !Array.isArray(capFirst)
    ? ((capFirst as Record<string, unknown>).headlineOptin || (capFirst as Record<string, unknown>).hook)
    : null;
  const candidate =
    (Array.isArray(fromLocalized) ? fromLocalized[0] : fromLocalized) ||
    capHeadline ||
    (d.numeroPublicite && el.stableId.startsWith('AD-')
      ? `${d.numeroPublicite} · ${d.angle || 'Publicité'}${d.avatarCible ? ` · ${d.avatarCible}` : ''}`
      : null) ||
    d.numeroOffre || d.messageGlobal || d.nom || d.titre || d.probleme || d.headlineOptin || d.statement || d.label || d.title ||
    (el.stableId.startsWith('O-') && Array.isArray(d.avatarsCibles) ? `Offre pour ${(d.avatarsCibles as string[]).join(', ')}` : '') ||
    (d.offreCible ? `Capture ${d.offreCible}` : '') ||
    (d.avatarCible ? `Offre pour ${d.avatarCible}` : '');
  return typeof candidate === 'string' && candidate.trim()
    ? candidate.trim().replace(/\s+/g, ' ').slice(0, 90)
    : el.stableId;
}

/* ---------- Normalisation des sorties IA ---------- */

type RawElement = Partial<Record<string, unknown>>;

export function normalizeElements(
  stepKey: ElementStepKey,
  raw: RawElement[],
  existingIds: string[],
  forceStableId?: string,
): StructuredElement[] {
  const cfg = ELEMENT_CONFIGS[stepKey];
  const taken = [...existingIds];
  return raw.map((item, index) => {
    const data: ElementData = {};
    for (const f of cfg.fields) {
      if (f.type === 'file') continue; // documents téléversés : jamais générés par l'IA
      const value = item[f.key];
      if (value === undefined || value === null || value === '') continue;
      if (f.type === 'localized') {
        if (value && typeof value === 'object' && !Array.isArray(value)) {
          const out: Record<string, unknown> = {};
          for (const [lang, v] of Object.entries(value as Record<string, unknown>)) {
            const inner = normalizeObjectValue(v);
            if (inner) out[lang] = inner;
            else if (String(v ?? '').trim()) out[lang] = String(v).trim();
          }
          if (Object.keys(out).length) data[f.key] = out;
        } else if (typeof value === 'string' && String(value).trim()) {
          data[f.key] = String(value).trim();
        }
      } else if (f.type === 'components' || f.type === 'variants' || f.type === 'objects' || f.type === 'numberedVariants') {
        const list = normalizeObjectList(value);
        if (list.length) data[f.key] = list;
      } else if (f.type === 'list' || f.type === 'repeatable') {
        const list = Array.isArray(value)
          ? value.map((v) => String(v).trim()).filter(Boolean)
          : String(value).split(f.type === 'repeatable' ? /\r?\n|\|\|/ : /[,;]+/).map((v) => v.trim()).filter(Boolean);
        if (list.length) data[f.key] = list;
      } else {
        const text = String(value).trim();
        if (text) data[f.key] = text;
      }
    }
    const stableId = forceStableId || nextStableId(taken, cfg.prefix);
    taken.push(stableId);
    // Captures : CA-001 / OF-001 / O-01 alignés sur le numéro de l'élément.
    if (stepKey === 'captures') Object.assign(data, applyCapturesDefaults(stableId, data));
    // Rédactions : RE-001 / CA-xxx / CAP-xx / bouton Meta par défaut.
    if (stepKey === 'redactions') Object.assign(data, applyRedactionsDefaults(stableId, data));
    // Offres : fallback de traçabilité si l'IA n'a pas fourni les avatars.
    if (stepKey === 'offres' && !data.avatarsCibles && !data.avatarCible) {
      data.avatarsCibles = [`AV-${stableId.replace(/^O-/, '')}`];
    }
    return {
      id: `gen-${index}`,
      stableId,
      order: index,
      data,
      previousData: null,
      status: 'A_VALIDER',
      source: 'agent',
    };
  });
}

function stripFences(text: string) {
  return text.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
}

/** Extrait un objet JSON d'une réponse IA même si du texte l'entoure. */
function extractJson<T>(text: string): T | null {
  const stripped = stripFences(text);
  try {
    return JSON.parse(stripped) as T;
  } catch {
    const start = stripped.indexOf('{');
    const end = stripped.lastIndexOf('}');
    if (start !== -1 && end > start) {
      try {
        return JSON.parse(stripped.slice(start, end + 1)) as T;
      } catch {
        return null;
      }
    }
    return null;
  }
}

/** Trouve la liste d'éléments quel que soit le wrapper ({elements:[...]}, {offers:[...]}, [...]). */
function extractElementsList(raw: string): RawElement[] | null {
  const json = extractJson<unknown>(raw);
  if (json && typeof json === 'object') {
    if (Array.isArray(json) && json.length && typeof json[0] === 'object' && json[0] !== null) {
      return json as RawElement[];
    }
    for (const value of Object.values(json as Record<string, unknown>)) {
      if (Array.isArray(value) && value.length && typeof value[0] === 'object' && value[0] !== null && !Array.isArray(value[0])) {
        return value as RawElement[];
      }
    }
  }
  // Dernier recours : premier tableau [...] contenant des objets.
  const s = raw.indexOf('[');
  const e = raw.lastIndexOf(']');
  if (s !== -1 && e > s) {
    try {
      const arr = JSON.parse(raw.slice(s, e + 1));
      if (Array.isArray(arr) && arr.length && typeof arr[0] === 'object' && arr[0] !== null) return arr as RawElement[];
    } catch {
      /* ignore */
    }
  }
  return null;
}

/* ---------- Génération IA d'une étape structurée (1 appel : contenu + éléments) ---------- */

type AiContext = {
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

export async function generateStructuredStep(
  stepKey: StructuredStepKey,
  request: AiContext,
  previous: PreviousStep[],
): Promise<{ content: string; elements: StructuredElement[]; apiError?: string }> {
  const cfg = ELEMENT_CONFIGS[stepKey];
  const basePrompt = buildStepPrompt(stepKey, request, previous);
  const prompt = `${basePrompt}

RÉPONSE OBLIGATOIRE — réponds UNIQUEMENT avec un objet JSON valide (sans texte autour, sans balises Markdown) de la forme:
{"elements":[{...}, {...}]}

Spécification des éléments (${cfg.plural}):
${cfg.aiSpec}

Champs autorisés par élément : ${cfg.fields.filter((f) => f.type !== 'file').map((f) => f.key + (['repeatable', 'list'].includes(f.type) ? ' (tableau)' : ['localized', 'components', 'variants', 'objects', 'numberedVariants'].includes(f.type) ? ' (objet / tableau d’objets selon la spec)' : '')).join(', ')}.
Ne produis PAS de champ "content" ni de "stableId" : les IDs et le rendu sont générés côté serveur.
Contraintes de contenu : ${
    stepKey === 'offres'
      ? 'une offre par problème et segment, textes propres à chaque langue, aucune invention de prix/résultat/témoignage/capacité/condition,'
      : stepKey === 'captures'
        ? 'une architecture par offre validée, pas toujours le même type, textes naturels par langue, aucune invention de preuve/résultat/garantie/promesse,'
        : stepKey === 'concept'
          ? 'au moins 2 concepts par couple avatar + offre + capture, 2 familles différentes, champs 1-8 remplis dans l ordre, aucun hook/body/CTA, preuve ancrée sur champ 10 avatar + source ou HYPOTHÈSE, respecter familles autorisées/place du service par niveau,'
          : stepKey === 'redactions'
            ? 'au moins 2 publicités par couple avatar + offre, 2 angles réellement différents et 1 seul problème central, hook/body/CTA séparés et numérotés, longueurs strictes, texte principal P.P.S., conformité Meta, aucune invention de preuve/prix/garantie,'
            : 'écris en français,'
  } sois concret et spécifique au client, aucune banalité.`;

  if (!process.env.CLAUDE_API_KEY) {
    const fallback = await generateStepArtifacts(stepKey, request, previous);
    return { content: fallback.content, elements: [], apiError: 'Génération structurée indisponible (clé API absente).' };
  }

  let parsed: RawElement[] | null = null;
  let apiError: string | undefined;
  let raw = '';
  try {
    raw = await callClaude(prompt, stepKey === 'offres' ? 16000 : 12000);
    parsed = extractElementsList(raw);
    if (!parsed) {
      // Retry : rappel strict du format attendu.
      raw = await callClaude(
        `${prompt}\n\nIMPORTANT: ta réponse précédente n'était pas au format attendu. Réponds EXACTEMENT avec {"elements":[{...}]} — un objet JSON unique, aucun autre texte, aucun Markdown.`,
        stepKey === 'offres' ? 16000 : 12000,
      );
      parsed = extractElementsList(raw);
    }
    if (!parsed) {
      apiError = `Réponse IA non exploitable (format attendu {"elements":[...]}). Extrait: ${raw.slice(0, 200).replace(/\s+/g, ' ')}`;
    }
  } catch (error: any) {
    apiError = error?.message || 'Erreur IA inconnue';
  }

  if (!parsed) {
    // Repli : génération Markdown classique, sans éléments structurés.
    const fallback = await generateStepArtifacts(stepKey, request, previous);
    return { content: fallback.content, elements: [], apiError };
  }

  const elements = normalizeElements(stepKey, parsed, []);
  return { content: renderElementsMarkdown(stepKey, elements), elements, apiError };
}

/* ---------- Régénération ciblée d'un seul élément (ne touche pas aux autres) ---------- */

export async function regenerateElement(
  requestId: string,
  stepKey: ElementStepKey,
  elementId: string,
): Promise<{ element: StructuredElement | null; error?: string; invalidated?: { stepKey: string; title: string; stepOrder: number }[] }> {
  const element = await prisma.workflowElement.findFirst({
    where: { id: elementId, requestId, stepKey },
  });
  if (!element) return { element: null, error: 'Élément introuvable' };

  const cfg = ELEMENT_CONFIGS[stepKey];
  const siblings = await listElements(requestId, stepKey);
  const request = await prisma.request.findUnique({
    where: { id: requestId },
    include: { services: { orderBy: { order: 'asc' } } },
  });
  if (!request) return { element: null, error: 'Demande introuvable' };
  const ctx = toAiContext(request);

  const steps = await prisma.workflowStep.findMany({
    where: { requestId },
    orderBy: { stepOrder: 'asc' },
  });
  const previous = steps
    .filter((s) => s.stepOrder < (steps.find((x) => x.stepKey === stepKey)?.stepOrder ?? 0) && s.content)
    .map((s) => ({ title: s.title, content: s.content }));

  const prompt = `Contexte client:
- Compagnie: ${ctx.companyName}
- Service: ${ctx.service}
- Région: ${ctx.region}
- Contexte: ${ctx.extraContext || 'N/A'}

Étapes précédentes:
${previous.map((p) => `### ${p.title}\n${p.content}`).join('\n\n') || 'Aucune'}

Tu es l'agent "${WORKFLOW_AGENT_LABELS[stepKey] || 'responsable de cette étape'}". Tu dois régénérer UN SEUL élément de type ${cfg.singular} (ID stable ${element.stableId}) sans en modifier aucun autre.

Élément actuel à régénérer:
${JSON.stringify(parseData(element.data), null, 2)}

Autres éléments de l'étape (pour cohérence, ne les réécris pas):
${siblings
  .filter((s) => s.stableId !== element.stableId)
  .map((s) => `- ${s.stableId} : ${elementTitle(s)}`)
  .join('\n') || 'Aucun'}

RÉPONSE OBLIGATOIRE — UNIQUEMENT un objet JSON valide:
{"data":{...}}
Champs autorisés : ${cfg.fields.filter((f) => f.type !== 'file').map((f) => f.key).join(', ')}.
${stepKey === 'profile' ? `Spec de la fiche avatar : ${cfg.aiSpec}\nÉcris cette fiche dans LA LANGUE de l'élément (« ${String(parseData(element.data).langue || 'Français')} »), en respectant les étiquettes de preuve [CITATION P-xx] / [TRADUCTION P-xx] / [RÉSUMÉ P-xx] / [HYPOTHÈSE] et en ne changeant ni le problème permanent, ni l'événement déclencheur, ni la langue.` : stepKey === 'offres' ? `Spec de l'offre : ${cfg.aiSpec}\nÉcris une offre par problème et segment, avec textes propres à chaque langue, sans inventer de prix, résultat, témoignage, capacité ou condition. Respecte les champs modifiés par l'humain indiqués ci-dessus : ne les écrase pas.` : stepKey === 'captures' ? `Spec de l'architecture de capture : ${cfg.aiSpec}\nRespecte l'offre associée (${String(parseData(element.data).numeroOffre || '')} / ${String(parseData(element.data).offreCible || '')}), le type d'architecture, les langues, et ne change ni l'offre ciblée ni l'identifiant CA. Ne respecte que les champs non modifiés à la main par l'humain.` : stepKey === 'redactions' ? `Spec de la publicité : ${cfg.aiSpec}\nRespecte le problème central, l'angle, le format et la langue (${String(parseData(element.data).langue || '')}), l'offre ${String(parseData(element.data).numeroOffre || '')} et la capture ${String(parseData(element.data).codeArchitecture || '')}. Ne change pas les promesses validées. Ne respecte que les champs non modifiés à la main par l'humain.` : 'Écris en français, concret et spécifique au client.'}`;

  let data: ElementData;
  try {
    const raw = await callClaude(prompt, stepKey === 'profile' ? 10000 : stepKey === 'offres' ? 12000 : 4000);
    const json = extractJson<{ data?: unknown } | RawElement>(raw);
    const source = (json && typeof json === 'object' && 'data' in (json as any) && (json as any).data && typeof (json as any).data === 'object'
      ? (json as any).data
      : json) as RawElement;
    // ID stable forcé : les défauts (Offre ciblée / Service ciblé) sont dérivés
    // du VRAI numéro de l'élément, jamais d'un ID temporaire.
    const [normalized] = normalizeElements(stepKey, [source], [element.stableId], element.stableId);
    normalized.stableId = element.stableId;
    data = normalized.data;
    if (stepKey === 'profile') data = await applyProfileDefaults(requestId, element.stableId, data);
    if (stepKey === 'offres') data = await applyOffresDefaults(requestId, element.stableId, data);
    if (stepKey === 'captures') data = applyCapturesDefaults(element.stableId, data);
    if (stepKey === 'redactions') data = applyRedactionsDefaults(element.stableId, data);
    if (!Object.keys(data).length) throw new Error('Objet vide');
  } catch (error: any) {
    return { element: null, error: `Régénération impossible : ${error?.message || 'erreur IA'}` };
  }

  // Champs modifiés par l'humain : conservés tels quels ; la proposition IA est
  // enregistrée séparément dans proposedData pour comparaison côte à côte.
  const modified = element.humanModified ? (parseData(element.humanModified) as HumanModifiedFields) : {};
  const protectedKeys = Object.keys(modified).filter((k) => k !== 'contextePdf' && modified[k]);
  const dataBefore = parseData(element.data);
  const merged: ElementData = { ...data };
  const conflictingProposal: ElementData = {};
  for (const key of protectedKeys) {
    if (dataBefore[key] !== undefined) {
      merged[key] = dataBefore[key];
      if (JSON.stringify(data[key]) !== JSON.stringify(dataBefore[key])) {
        conflictingProposal[key] = data[key];
      }
    }
  }

  const updated = await prisma.workflowElement.update({
    where: { id: element.id },
    data: {
      data: JSON.stringify(merged),
      previousData: element.data, // l'entrée précédente reste consultable
      proposedData: Object.keys(conflictingProposal).length ? JSON.stringify(conflictingProposal) : null,
      status: 'A_VALIDER',
      source: 'regenerate',
    },
  });

  const synced = await syncStepContentFromElements(requestId, stepKey, 'agent');
  return { element: toElement(updated), invalidated: synced.invalidated };
}

const WORKFLOW_AGENT_LABELS: Record<string, string> = {
  profile: 'Architecte de l’avatar client',
  offres: 'Architecte des offres',
  captures: 'Architecte des captures',
  redactions: 'Architecte publicitaire',
  images: 'Architecte des images',
};

/**
 * Repli de l'étape OFFRES : crée UN espace d'offre PAR avatar ciblé
 * (les offres sont créées par défaut, à compléter/valider par l'humain).
 */
export async function createDefaultOfferSpaces(requestId: string): Promise<StructuredElement[]> {
  const avatars = await listElements(requestId, 'profile');
  const existing = await listElements(requestId, 'offres');
  if (!avatars.length || existing.length) return existing;

  const created: StructuredElement[] = [];
  for (let i = 0; i < avatars.length; i++) {
    const stableId = `O-${String(i + 1).padStart(2, '0')}`;
    const row = await prisma.workflowElement.create({
      data: {
        requestId,
        stepKey: 'offres',
        stableId,
        order: i,
        data: JSON.stringify({ avatarCible: avatars[i].stableId }),
        status: 'A_VALIDER',
        source: 'agent',
      },
    });
    created.push(toElement(row));
  }
  return created;
}

/**
 * Repli de l'étape CAPTURES : crée une espace de capture PAR offre
 * (« toutes les architectures ont leur espace créé ») si l'IA n'a rien renvoyé.
 */
export async function createDefaultCaptureSpaces(requestId: string): Promise<StructuredElement[]> {
  const offers = await listElements(requestId, 'offres');
  const existing = await listElements(requestId, 'captures');
  if (!offers.length || existing.length) return existing;

  const created: StructuredElement[] = [];
  for (let i = 0; i < offers.length; i++) {
    const stableId = `CAP-${String(i + 1).padStart(2, '0')}`;
    const row = await prisma.workflowElement.create({
      data: {
        requestId,
        stepKey: 'captures',
        stableId,
        order: i,
        data: JSON.stringify(applyCapturesDefaults(stableId, { offreCible: `O-${String(i + 1).padStart(2, '0')}` })),
        status: 'A_VALIDER',
        source: 'agent',
      },
    });
    created.push(toElement(row));
  }
  return created;
}

/* ---------- Synchronisation du contenu Markdown de l'étape + version + cascade ---------- */

export async function syncStepContentFromElements(
  requestId: string,
  stepKey: ElementStepKey,
  source: 'manual' | 'agent' | 'auto' = 'manual',
  createdById?: string,
  options?: { content?: string; studyJson?: string },
): Promise<{ content: string; invalidated: { stepKey: string; title: string; stepOrder: number }[] }> {
  const elements = await listElements(requestId, stepKey);
  // Instantané des éléments (source de vérité) pour une restauration fidèle.
  const elementsJson = JSON.stringify(
    elements.map((el) => ({
      stableId: el.stableId,
      order: el.order,
      data: el.data,
      status: el.status,
      source: el.source,
      previousData: el.previousData,
      proposedData: el.proposedData,
      humanModified: el.humanModified,
    })),
  );

  const step = await prisma.workflowStep.findUnique({
    where: { requestId_stepKey: { requestId, stepKey } },
  });

  // Ces étapes incluent l'étude associée et ne sont PAS uniquement dérivées
  // des éléments (sauf surcharge explicite).
  const deriveContent = !['profile', 'offres', 'captures', 'redactions', 'images'].includes(stepKey);
  let studyJson = options?.studyJson;
  let content = options?.content;
  if (content === undefined && stepKey === 'offres') {
    try {
      const { loadOfferStudy } = await import('@/lib/offer-study');
      const { renderOffresDocument } = await import('@/lib/offer-document');
      const { state } = await loadOfferStudy(requestId);
      studyJson = JSON.stringify(state);
      content = renderOffresDocument(state, elements);
    } catch {
      content = step?.content || renderElementsMarkdown('offres', elements);
    }
  } else if (content === undefined && stepKey === 'captures') {
    try {
      const { loadCaptureStudy } = await import('@/lib/capture-study');
      const { renderCapturesDocument } = await import('@/lib/capture-study');
      const { state } = await loadCaptureStudy(requestId);
      studyJson = JSON.stringify(state);
      content = renderCapturesDocument(state, elements);
    } catch {
      content = step?.content || renderElementsMarkdown('captures', elements);
    }
  } else if (content === undefined && stepKey === 'redactions') {
    try {
      const { loadRedactionStudy } = await import('@/lib/redaction-study');
      const { renderRedactionsDocument } = await import('@/lib/redaction-study');
      const { state } = await loadRedactionStudy(requestId);
      studyJson = JSON.stringify(state);
      content = renderRedactionsDocument(state, elements);
    } catch {
      content = step?.content || renderElementsMarkdown('redactions', elements);
    }
  } else if (content === undefined && stepKey === 'images') {
    try {
      const { loadImageStudy } = await import('@/lib/image-study');
      const { renderImagesDocument } = await import('@/lib/image-study');
      const { state } = await loadImageStudy(requestId);
      studyJson = JSON.stringify(state);
      content = renderImagesDocument(state, elements);
    } catch {
      content = step?.content || renderElementsMarkdown('images', elements);
    }
  } else if (content === undefined) {
    content = deriveContent ? renderElementsMarkdown(stepKey, elements) : step?.content || '';
  }

  let invalidated: { stepKey: string; title: string; stepOrder: number }[] = [];
  if (step) {
    const updated = await prisma.workflowStep.update({
      where: { id: step.id },
      data: {
        ...(options?.content || deriveContent ? { content } : {}),
        elementsJson,
        ...(step.status === 'PENDING' ? { status: 'GENERATED' } : {}),
      },
    });
    await createStepVersion(requestId, stepKey, { ...updated, studyJson }, source, createdById);
    // Une étape validée dont les éléments changent invalide la suite.
    if (step.status === 'VALIDATED') {
      invalidated = await cascadeInvalidation(requestId, step.stepOrder);
    }
  }

  return { content: content || '', invalidated };
}
