import { z } from 'zod';

export const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(6),
});

export const createUserSchema = z.object({
  name: z.string().min(2),
  email: z.string().email(),
  password: z.string().min(6),
  role: z.enum(['SUPER_ADMIN', 'CONSULTANT']).default('CONSULTANT'),
});

const optionalUrl = z
  .string()
  .trim()
  .max(500, 'Lien trop long')
  .refine((v) => v === '' || /^https?:\/\/\S+$/i.test(v), 'Doit commencer par http:// ou https://')
  .optional()
  .nullable();

const hexColor = z
  .string()
  .trim()
  .regex(/^#[0-9A-Fa-f]{6}$/, 'Format hexadécimal requis (ex : #4F46E5)');

const companyImageSchema = z.object({
  path: z.string().min(1, 'Image requise'),
  label: z.enum(['AVANT', 'APRES', 'AVANT_APRES', 'PENDANT', 'EQUIPE', 'AUTRE'], {
    message: 'Choisissez une étiquette',
  }),
});

const serviceFields = z.object({
  description: z.string().trim().min(5, 'Description du service requise (5 caractères min.)'),
  serviceType: z.enum(['RESIDENTIEL', 'EN_LIGNE_PARTICULIERS', 'EN_LIGNE_ENTREPRISES'], {
    message: 'Type de service requis',
  }),
  salesStructure: z.enum(['VENTE_SUR_PLACE', 'VENTE_A_DISTANCE', 'HYBRIDE']).optional().nullable(),
  coverageArea: z.string().trim().max(300).optional().nullable(),
  languages: z.enum(['FR', 'EN', 'FR_EN'], {
    message: 'Sélectionnez au moins une langue',
  }),
  activity: z.enum(['SAISONNIERE', 'ANNUELLE'], {
    message: 'Activité requise',
  }),
  activeMonths: z.array(z.number().int().min(1).max(12)).default([]),
  extraContext: z.string().trim().max(5000).optional().nullable(),
  extraDocPath: z.string().optional().nullable(),
});

const serviceSchema = serviceFields.superRefine((s, ctx) => {
  if (s.activity === 'SAISONNIERE' && s.activeMonths.length === 0) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['activeMonths'],
      message: 'Sélectionnez au moins un mois actif',
    });
  }
});

// Modification des services d'une demande existante (champs lus par l'étude client).
export const servicesUpdateSchema = z.object({
  services: z
    .array(
      serviceFields
        .pick({ description: true, serviceType: true, coverageArea: true, extraContext: true })
        .extend({ id: z.string().min(1) }),
    )
    .min(1, 'Aucun service à modifier')
    .max(4, 'Maximum 4 services'),
});

export const requestSchema = z.object({
  // 1. Informations de l'entreprise
  companyName: z.string().trim().min(2, 'Nom de compagnie requis'),
  languages: z.enum(['FR', 'EN', 'FR_EN'], {
    message: 'Langue(s) requise(s)',
  }),
  websiteUrl: optionalUrl,
  facebookUrl: optionalUrl,
  instagramUrl: optionalUrl,
  companyImages: z.array(companyImageSchema).default([]),
  socialProofText: z.string().trim().max(5000).optional().nullable(),
  socialProofImages: z.array(z.string().min(1)).default([]),
  extraContext: z.string().trim().max(10000).optional().nullable(),
  extraDocPath: z.string().optional().nullable(),

  // 2. Brand kit
  mainTypography: z.string().trim().min(1, 'Typographie principale requise'),
  secondaryTypography: z.string().trim().optional().nullable(),
  primaryColor: hexColor,
  secondaryColor: z.union([hexColor, z.literal('')]).optional().nullable(),
  logoPath: z.string().min(1, 'Logo requis'),

  // 3. Services (1 à 4)
  services: z
    .array(serviceSchema)
    .min(1, 'Ajoutez au moins un service')
    .max(4, 'Maximum 4 services'),
});

export const statusSchema = z.object({
  status: z.enum(['NOUVEAU', 'EN_COURS', 'TRAITE']),
});
