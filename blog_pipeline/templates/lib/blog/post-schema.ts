import { z } from 'zod';

/**
 * The publish contract, in one file.
 *
 * Every field has an upper bound. The version this replaces had `body: z.string().min(1)`
 * with no maximum, so a single request could store an article of any size, and
 * every page that rendered it paid for it on each ISR regeneration.
 *
 * `slug` is kebab-case only. That restriction is what makes the slug safe to put
 * in a URL, in a `revalidatePath` call and in a SQL equality check. It also means
 * the lookup can use `eq` rather than `ilike`, which is the next file's problem.
 */

const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** 200,000 characters is roughly 35,000 words. Longer than any blog post. */
const MAX_ARTICLE_CHARS = 200_000;

export const SlugSchema = z
    .string()
    .min(1)
    .max(200)
    .regex(SLUG_PATTERN, 'Slug must be kebab-case: lowercase letters, digits and single hyphens');

/**
 * A timestamp the API will accept.
 *
 * `Date.parse` accepts '2026-11-12', 'Nov 12 2026' and a few oddities, which is
 * fine: the value is stored in a `timestamptz` column and Postgres is the real
 * parser. What it must not accept is a value that produces `Invalid Date`, which
 * is what a bad string turns into.
 */
const DateSchema = z
    .string()
    .trim()
    .max(64)
    .refine((value) => !Number.isNaN(Date.parse(value)), 'Must be a parseable date');

/** Fields every write shares. */
const OptionalMetaFields = {
    image_url: z.string().url().max(2000).optional(),
    metaDescription: z.string().max(500).optional(),
    keywords: z.array(z.string().trim().min(1).max(100)).max(30).optional(),
    featuredImage: z.string().url().max(2000).optional(),
    author: z.string().trim().max(200).optional(),
    source: z.string().trim().max(200).optional(),
    publishedAt: DateSchema.optional(),
};

const ArticleFields = {
    title: z.string().trim().min(1).max(200),
    excerpt: z.string().trim().min(1).max(500),
    body: z.string().min(1).max(MAX_ARTICLE_CHARS),
};

export const CreateSchema = z.object({
    ...ArticleFields,
    slug: SlugSchema,
    ...OptionalMetaFields,
});

/** PUT replaces the article fields and keeps the rest unless they are sent. */
export const UpdateSchema = z.object({
    ...ArticleFields,
    slug: SlugSchema,
    ...OptionalMetaFields,
});

/**
 * PATCH takes the slug as the matcher and every other field as optional.
 *
 * `slug` stays required: it is how the row is found. Renaming a slug is a
 * different operation with different consequences (old URLs 404, the sitemap
 * changes, inbound links break), so it is not something a partial update should
 * do by accident.
 */
export const PatchSchema = z.object({
    slug: SlugSchema,
    title: ArticleFields.title.optional(),
    excerpt: ArticleFields.excerpt.optional(),
    body: ArticleFields.body.optional(),
    ...OptionalMetaFields,
});

export type CreateInput = z.infer<typeof CreateSchema>;
export type UpdateInput = z.infer<typeof UpdateSchema>;
export type PatchInput = z.infer<typeof PatchSchema>;

/**
 * The camelCase to snake_case map for a full write.
 *
 * Only for POST and PUT, where every article field is present. PATCH builds its
 * own object from the keys that were actually sent: running a full map over a
 * partial input would set `keywords` to `[]` and `author` to `null` for every
 * field the caller left out, which is a silent data loss.
 */
export function mapPostFields(data: CreateInput | UpdateInput) {
    return {
        title: data.title,
        slug: data.slug,
        excerpt: data.excerpt,
        body: data.body,
        image_url: data.image_url ?? null,
        featured_image: data.featuredImage ?? null,
        meta_description: data.metaDescription ?? null,
        keywords: data.keywords ?? [],
        author: data.author ?? null,
        source: data.source ?? null,
    };
}
