import { z } from 'zod';

import { PAID_BILLING_PLAN_KEYS } from './billing.js';

export const structuredErrorSchema = z.object({
  code: z.string().min(1),
  message: z.string().min(1),
  correlationId: z.string().min(1),
  details: z.record(z.string(), z.unknown()).optional(),
});

const emailSchema = z
  .string()
  .trim()
  .email()
  .max(254)
  .transform((value) => value.toLowerCase());
const passwordSchema = z.string().min(12).max(128);
const challengeTokenSchema = z
  .string()
  .min(32)
  .max(128)
  .regex(/^[A-Za-z0-9_-]+$/);
const challengeIdSchema = z.string().min(1).max(64);
export const phoneNumberSchema = z
  .string()
  .trim()
  .transform((value) => value.replace(/[\s().-]/g, ''))
  .pipe(z.string().regex(/^\+[1-9]\d{7,14}$/));
const organizationNameSchema = z.string().trim().min(2).max(100);
const identifierSchema = z.string().min(1).max(64);

export const billingCheckoutSchema = z
  .object({
    plan: z.enum(PAID_BILLING_PLAN_KEYS),
  })
  .strict();

export type BillingCheckoutInput = z.infer<typeof billingCheckoutSchema>;

export const signUpSchema = z
  .object({
    email: emailSchema,
    password: passwordSchema,
    displayName: z.string().trim().min(1).max(80).optional(),
  })
  .strict();

export const signInSchema = z
  .object({
    email: emailSchema,
    password: passwordSchema,
  })
  .strict();

export const verifyEmailSchema = z
  .object({ challengeId: challengeIdSchema, token: challengeTokenSchema })
  .strict();
export const changeEmailSchema = z
  .object({ email: emailSchema, currentPassword: passwordSchema })
  .strict();
export const requestPhoneVerificationSchema = z
  .object({ phoneNumber: phoneNumberSchema, currentPassword: passwordSchema })
  .strict();
export const verifyPhoneSchema = z
  .object({ challengeId: challengeIdSchema, code: z.string().regex(/^\d{6}$/) })
  .strict();
export const forgotPasswordSchema = z.object({ email: emailSchema }).strict();
export const resetPasswordSchema = z
  .object({
    challengeId: challengeIdSchema,
    token: challengeTokenSchema,
    password: passwordSchema,
    confirmPassword: passwordSchema,
  })
  .strict()
  .refine((value) => value.password === value.confirmPassword, {
    path: ['confirmPassword'],
    message: 'Passwords must match',
  });
export const changePasswordSchema = z
  .object({
    currentPassword: passwordSchema,
    password: passwordSchema,
    confirmPassword: passwordSchema,
  })
  .strict()
  .refine((value) => value.password === value.confirmPassword, {
    path: ['confirmPassword'],
    message: 'Passwords must match',
  });
export const updateProfileSchema = z
  .object({ displayName: z.string().trim().min(1).max(80) })
  .strict();

export const createOrganizationSchema = z
  .object({
    name: organizationNameSchema,
    slug: z
      .string()
      .trim()
      .min(2)
      .max(63)
      .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
      .optional(),
  })
  .strict();

export const updateOrganizationSchema = z
  .object({
    name: organizationNameSchema,
  })
  .strict();

export const switchOrganizationSchema = z.object({ organizationId: identifierSchema }).strict();

export const membershipRoleSchema = z.enum(['owner', 'admin', 'member']);

export const addMembershipSchema = z
  .object({
    email: emailSchema,
    role: z.enum(['admin', 'member']),
  })
  .strict();

export const updateMembershipSchema = z
  .object({
    role: membershipRoleSchema,
  })
  .strict();

export const organizationParamsSchema = z.object({ organizationId: identifierSchema }).strict();

export const membershipParamsSchema = z
  .object({ organizationId: identifierSchema, membershipId: identifierSchema })
  .strict();

export const siteParamsSchema = z
  .object({ organizationId: identifierSchema, siteId: identifierSchema })
  .strict();

export const siteIdParamsSchema = z.object({ siteId: identifierSchema }).strict();

export const createSiteSchema = z
  .object({
    name: z.string().trim().min(2).max(100),
    url: z.string().trim().min(1).max(2_048),
  })
  .strict();

export const updateSiteSchema = z
  .object({
    name: z.string().trim().min(2).max(100),
  })
  .strict();

export const scanBudgetSchema = z
  .object({
    version: z.literal(1),
    maximumPages: z.number().int().min(1).max(25),
    maximumCrawlDepth: z.number().int().min(0).max(2),
    maximumRedirects: z.number().int().min(0).max(3),
    maximumTotalRuntimeMs: z.number().int().min(1).max(120_000),
    perPageTimeoutMs: z.number().int().min(1).max(15_000),
    maximumResponseBytes: z
      .number()
      .int()
      .min(1)
      .max(2 * 1_024 * 1_024),
    maximumRequestsPerPage: z.number().int().min(1).max(50),
    crawlerConcurrency: z.number().int().min(1).max(2),
  })
  .strict();

export const requestScanSchema = z
  .object({
    maximumPages: z.number().int().min(1).optional(),
    maximumCrawlDepth: z.number().int().min(0).optional(),
  })
  .strict();

export const scanJobSchema = z
  .object({
    schemaVersion: z.literal(2),
    organizationId: identifierSchema,
    siteId: identifierSchema,
    scanId: identifierSchema,
    budget: scanBudgetSchema,
  })
  .strict();

export const scanIdParamsSchema = z.object({ scanId: identifierSchema }).strict();

export const issueIdParamsSchema = z.object({ issueId: identifierSchema }).strict();

export const issueStatusSchema = z.enum([
  'open',
  'fixed',
  'regressed',
  'ignored',
  'needs_manual_review',
]);

export const issueImpactSchema = z.enum([
  'minor',
  'moderate',
  'serious',
  'critical',
  'needs_review',
]);

export const issueQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).max(10_000).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(25),
    status: issueStatusSchema.optional(),
    impact: issueImpactSchema.optional(),
    rule: z.string().trim().min(1).max(100).optional(),
    route: z.string().trim().min(1).max(2_048).optional(),
    search: z.string().trim().min(1).max(200).optional(),
    sort: z
      .enum(['lastSeen', 'firstSeen', 'impact', 'status', 'route', 'rule'])
      .default('lastSeen'),
    direction: z.enum(['asc', 'desc']).default('desc'),
  })
  .strict();

export const updateIssueSchema = z.discriminatedUnion('action', [
  z
    .object({ action: z.literal('ignore'), reason: z.string().trim().min(1).max(500).optional() })
    .strict(),
  z.object({ action: z.literal('unignore') }).strict(),
]);

export const scanHistoryQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).max(10_000).default(1),
    limit: z.coerce.number().int().min(1).max(50).default(20),
    status: z.enum(['queued', 'running', 'completed', 'partial', 'failed', 'cancelled']).optional(),
  })
  .strict();

export const manualCheckIdParamsSchema = z.object({ manualCheckId: identifierSchema }).strict();

export const artifactIdParamsSchema = z.object({ artifactId: identifierSchema }).strict();

export const organizationErasureSchema = z
  .object({ confirmation: z.literal('ERASE ORGANIZATION') })
  .strict();

export const manualCheckStatusSchema = z.enum([
  'not_started',
  'pass',
  'fail',
  'not_applicable',
  'needs_review',
]);

export const updateManualCheckSchema = z
  .object({
    status: manualCheckStatusSchema,
    notes: z.string().trim().max(2_000).nullable().optional(),
  })
  .strict();

const supportTextSchema = (minimum: number, maximum: number) =>
  z
    .string()
    .trim()
    .min(minimum)
    .max(maximum)
    .refine(
      (value) =>
        [...value].every((character) => {
          const code = character.charCodeAt(0);
          return code === 9 || code === 10 || code === 13 || (code >= 32 && code !== 127);
        }),
      { message: 'Control characters are not allowed.' },
    );

export const supportRequestSchema = z
  .object({
    name: supportTextSchema(2, 100),
    email: emailSchema,
    subject: supportTextSchema(3, 120).refine((value) => !/[\r\n]/.test(value), {
      message: 'Subject must be a single line.',
    }),
    message: supportTextSchema(20, 5_000),
  })
  .strict();

export const idempotencyKeySchema = z
  .string()
  .trim()
  .min(8)
  .max(128)
  .regex(/^[A-Za-z0-9._-]+$/);

export type StructuredError = z.infer<typeof structuredErrorSchema>;
export type ScanJob = z.infer<typeof scanJobSchema>;
export type ScanBudget = z.infer<typeof scanBudgetSchema>;
export type RequestScanInput = z.infer<typeof requestScanSchema>;
export type SignUpInput = z.infer<typeof signUpSchema>;
export type SignInInput = z.infer<typeof signInSchema>;
export type VerifyEmailInput = z.infer<typeof verifyEmailSchema>;
export type ChangeEmailInput = z.infer<typeof changeEmailSchema>;
export type RequestPhoneVerificationInput = z.infer<typeof requestPhoneVerificationSchema>;
export type VerifyPhoneInput = z.infer<typeof verifyPhoneSchema>;
export type ForgotPasswordInput = z.infer<typeof forgotPasswordSchema>;
export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>;
export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;
export type UpdateProfileInput = z.infer<typeof updateProfileSchema>;
export type CreateOrganizationInput = z.infer<typeof createOrganizationSchema>;
export type UpdateOrganizationInput = z.infer<typeof updateOrganizationSchema>;
export type SwitchOrganizationInput = z.infer<typeof switchOrganizationSchema>;
export type AddMembershipInput = z.infer<typeof addMembershipSchema>;
export type UpdateMembershipInput = z.infer<typeof updateMembershipSchema>;
export type CreateSiteInput = z.infer<typeof createSiteSchema>;
export type UpdateSiteInput = z.infer<typeof updateSiteSchema>;
export type IssueQueryInput = z.infer<typeof issueQuerySchema>;
export type UpdateIssueInput = z.infer<typeof updateIssueSchema>;
export type ScanHistoryQueryInput = z.infer<typeof scanHistoryQuerySchema>;
export type UpdateManualCheckInput = z.infer<typeof updateManualCheckSchema>;
export type OrganizationErasureInput = z.infer<typeof organizationErasureSchema>;
export type SupportRequestInput = z.infer<typeof supportRequestSchema>;
