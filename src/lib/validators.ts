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

export const requestSchema = z.object({
  companyName: z.string().min(2, 'Nom de compagnie requis'),
  contactPhone: z.string().min(8, 'Téléphone requis'),
  service: z.string().min(2, 'Service requis'),
  region: z.string().min(2, 'Région requise'),
  extraContext: z.string().optional().nullable(),
  mainTypography: z.string().optional().nullable(),
  secondaryTypography: z.string().optional().nullable(),
  primaryColor: z.string().optional().nullable(),
  secondaryColor: z.string().optional().nullable(),
  logoPath: z.string().optional().nullable(),
  extraDocPath: z.string().optional().nullable(),
});

export const statusSchema = z.object({
  status: z.enum(['NOUVEAU', 'EN_COURS', 'TRAITE']),
});
