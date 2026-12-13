import { z } from 'https://esm.sh/zod@3.23.8';
import { STYLE_PRESETS } from './style-presets.ts';
import { DETAIL_MAX, LANGUAGE_CODES, SECTION_IDS, SITE_TYPE_IDS, TONE_IDS } from './generator-options.ts';

const STYLE_PRESET_IDS = new Set(STYLE_PRESETS.map((p) => p.id));

const trimmedString = (max: number) => z.string().trim().max(max);

// Optional generation options from the chat's Options panel. Every field is optional;
// an empty object means "behave as before".
export const generateOptionsSchema = z.object({
  business: z.object({
    name: trimmedString(120).optional().nullable(),
    type: trimmedString(80).optional().nullable(),
    location: trimmedString(120).optional().nullable(),
    phone: trimmedString(40).optional().nullable(),
    address: trimmedString(200).optional().nullable(),
    hours: trimmedString(300).optional().nullable(),
  }).optional().nullable(),
  // Kind of site (ticket 05); null/absent = business, as before.
  siteType: z.enum(SITE_TYPE_IDS).optional().nullable(),
  // The site type's own fields (generator-options.json siteTypes), e.g. a portfolio's
  // name, profession, projects and contact. Unknown keys are dropped.
  details: z.object(Object.fromEntries(
    Object.entries(DETAIL_MAX).map(([k, max]) => [k, trimmedString(max).optional().nullable()]),
  )).optional().nullable(),
  // A style the user described in words ("dark and moody, neon accents"); used when no
  // preset is chosen.
  styleText: trimmedString(300).optional().nullable(),
  // A preset id from style-presets.json; null/absent = random pick.
  styleId: z.string().refine((id) => STYLE_PRESET_IDS.has(id), 'unknown style').optional().nullable(),
  // Replaces the preset's accent colour.
  brandColor: z.string().regex(/^#[0-9a-f]{6}$/i).optional().nullable(),
  tone: z.enum(TONE_IDS).optional().nullable(),
  // Extra sections on top of the base ones (hero, trust, services, testimonial, CTA, footer).
  sections: z.array(z.enum(SECTION_IDS)).max(SECTION_IDS.length).optional().nullable(),
  // Language code; null/absent = detect from location/name/prompt.
  language: z.enum(LANGUAGE_CODES).optional().nullable(),
});
export type GenerateOptions = z.infer<typeof generateOptionsSchema>;

export const generateSiteSchema = z.object({
  prompt: z.string().trim().min(1).max(4000),
  options: generateOptionsSchema.optional().nullable(),
  // Set by the Options panel's buttons: 'build' = Rebuild, 'edit' = Apply changes.
  // Absent = the server classifies the message (edit vs new build) as before.
  action: z.enum(['edit', 'build']).optional().nullable(),
  // site_assets ids (own images and inspiration) to use; the server loads only the
  // caller's rows and caps them (_shared/site-assets.ts).
  assetIds: z.array(z.string().uuid()).max(40).optional().nullable(),
  businessName: trimmedString(120).optional().nullable(),
  businessType: trimmedString(80).optional().nullable(),
  clientLocation: trimmedString(120).optional().nullable(),
  sessionId: z.string().uuid().optional().nullable(),
  leadId: z.string().uuid().optional().nullable(),
  currentHtml: z.string().max(500_000).optional().nullable(),
  history: z
    .array(
      z.object({
        role: z.enum(['user', 'assistant', 'system']),
        // Same cap as a prompt: history is past prompts plus short assistant notes.
        content: z.string().max(4000),
      }),
    )
    .max(40)
    .optional()
    .nullable(),
});
export type GenerateSiteInput = z.infer<typeof generateSiteSchema>;

// generate-project (phase-1 spec, "API contract"). A build with a leadId is business
// mode (ticket 06); without one, free mode. target arrives with a later ticket.
export const generateProjectSchema = z.object({
  // Required for a build; a repair has no prompt (see the refine below).
  prompt: z.string().trim().max(4000).optional().nullable(),
  // Repair (ticket 04): the bundler's errors for the project's current version. The
  // engine rewrites only the files they name.
  projectId: z.string().uuid().optional().nullable(),
  repair: z.object({
    errors: z.array(z.object({
      file: z.string().max(300).optional().nullable(),
      line: z.number().int().optional().nullable(),
      column: z.number().int().optional().nullable(),
      message: z.string().max(2000),
    })).min(1).max(20),
  }).optional().nullable(),
  options: generateOptionsSchema.optional().nullable(),
  sessionId: z.string().uuid().optional().nullable(),
  leadId: z.string().uuid().optional().nullable(),
  // The chat's uploaded images (ticket 07); the server keeps only the caller's own.
  assetIds: z.array(z.string().uuid()).max(40).optional().nullable(),
  // With a projectId and a prompt the message is classified as an edit or a new project
  // (ticket 08); 'build' (the brief card) skips the classifier and builds a new project.
  action: z.enum(['build', 'edit']).optional().nullable(),
  history: z
    .array(z.object({ role: z.enum(['user', 'assistant', 'system']), content: z.string().max(4000) }))
    .max(40)
    .optional()
    .nullable(),
}).refine((d) => (d.repair ? Boolean(d.projectId) : Boolean(d.prompt)), {
  message: 'A build needs a prompt; a repair needs a projectId.',
});
export type GenerateProjectInput = z.infer<typeof generateProjectSchema>;

// extract-brief: one chat message to read; hasSite = a site is already on screen.
export const extractBriefSchema = z.object({
  prompt: z.string().trim().min(1).max(4000),
  hasSite: z.boolean().optional().default(false),
});
export type ExtractBriefInput = z.infer<typeof extractBriefSchema>;

// What Haiku is allowed to return. Never fails: a missing, empty or wrong value becomes
// null (or intent 'new'), and an over-long string is cut, so one bad field keeps the rest.
const briefField = (max: number) =>
  z.preprocess(
    (v) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null),
    z.string().nullable(),
  );
export const briefAnswerSchema = z.object({
  intent: z.enum(['new', 'edit']).catch('new'),
  business: z.preprocess(
    (v) => (v && typeof v === 'object' ? v : {}),
    z.object({
      name: briefField(120),
      type: briefField(80),
      location: briefField(120),
      phone: briefField(40),
      address: briefField(200),
      hours: briefField(300),
    }),
  ),
  language: z.preprocess(
    (v) => (typeof v === 'string' && (LANGUAGE_CODES as string[]).includes(v) ? v : null),
    z.string().nullable(),
  ),
  // Ticket 05: the kind of site, its own fields and a style described in words.
  siteType: z.preprocess(
    (v) => (typeof v === 'string' && (SITE_TYPE_IDS as string[]).includes(v) ? v : null),
    z.string().nullable(),
  ),
  details: z.preprocess(
    (v) => (v && typeof v === 'object' ? v : {}),
    z.object(Object.fromEntries(Object.entries(DETAIL_MAX).map(([k, max]) => [k, briefField(max)]))),
  ),
  style: briefField(300),
});
export type BriefAnswer = z.infer<typeof briefAnswerSchema>;

export const scrapeLeadsSchema = z.object({
  businessType: z.string().trim().min(1).max(80),
  city: z.string().trim().min(1).max(80),
  radius: z.enum(['1mi', '5mi', '10mi', '25mi']).optional(),
  maxResults: z.coerce.number().int().min(1).max(100).optional(),
  websiteFilter: z.enum(['without', 'both']).optional(),
});
export type ScrapeLeadsInput = z.infer<typeof scrapeLeadsSchema>;

export const createCheckoutSchema = z.object({
  origin: z.string().url().max(500).optional(),
});
export type CreateCheckoutInput = z.infer<typeof createCheckoutSchema>;

export const createPortalSchema = z.object({
  origin: z.string().url().max(500).optional(),
});
export type CreatePortalInput = z.infer<typeof createPortalSchema>;
