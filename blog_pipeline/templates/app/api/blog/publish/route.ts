import { NextResponse } from 'next/server';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { CreateSchema, UpdateSchema, PatchSchema, mapPostFields } from '@/lib/blog/post-schema';
import { checkAdminKey, isBodyTooLarge, MAX_BODY_BYTES } from '@/lib/blog/auth';
import { revalidatePost } from '@/lib/blog/revalidate';

/**
 * The publish endpoint. One route, three verbs, one admin key.
 *
 *   POST   create           201, 409 on an existing slug
 *   PUT    replace by slug  200, 404 when the slug is unknown
 *   PATCH  partial by slug  200, 404 when the slug is unknown
 *
 * It exists so an automation can publish without a human in a dashboard. That
 * makes the key the entire security model, and it makes every failure mode a
 * 4xx that the automation can act on rather than a 500 it has to guess about.
 */

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

function getAdmin(): SupabaseClient | null {
    if (!supabaseUrl || !supabaseServiceKey) return null;
    return createClient(supabaseUrl, supabaseServiceKey, {
        auth: { persistSession: false, autoRefreshToken: false },
    });
}

/**
 * Find by slug, case-insensitively, without `ilike`.
 *
 * `ilike('slug', slug)` was the original. It has two problems:
 *
 *   - `%` and `_` are wildcards. The slug schema forbids both today, so the
 *     lookup is safe today. The day someone relaxes the schema to allow a dot or
 *     an underscore, `ilike` starts matching rows nobody asked for.
 *   - the column has a case-sensitive UNIQUE constraint, so 'My-Post' and
 *     'my-post' can both exist. `ilike` then matches two rows, `maybeSingle()`
 *     returns an error, and the route only checked `existing.data`, which is
 *     null. The error was read as "not found", and POST tried to insert.
 *
 * `eq` on a lowercased value plus a unique index on `lower(slug)` is the same
 * case-insensitivity with none of that.
 */
async function findPostBySlug(supabase: SupabaseClient, slug: string) {
    return supabase
        .from('blog_posts')
        .select('id, slug, published_at')
        .eq('slug', slug.toLowerCase())
        .maybeSingle<{ id: string; slug: string; published_at: string }>();
}

/** A fixed sentence for the client, the detail for the log. */
function unauthorized(reason: string | undefined) {
    console.warn('[blog/publish] rejected:', reason);
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
}

function unconfigured() {
    console.error('[blog/publish] NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY is missing');
    return NextResponse.json({ error: 'Server misconfigured' }, { status: 500 });
}

async function readJson(request: Request): Promise<{ ok: true; value: unknown } | { ok: false; response: NextResponse }> {
    if (isBodyTooLarge(request)) {
        return {
            ok: false,
            response: NextResponse.json(
                { error: `Request body exceeds ${MAX_BODY_BYTES} bytes` },
                { status: 413 }
            ),
        };
    }

    try {
        return { ok: true, value: await request.json() };
    } catch {
        return {
            ok: false,
            response: NextResponse.json({ error: 'Invalid JSON request payload' }, { status: 400 }),
        };
    }
}

// ---------------------------------------------------------------------------
// POST: create
// ---------------------------------------------------------------------------

export async function POST(request: Request) {
    const auth = checkAdminKey(request);
    if (!auth.ok) return unauthorized(auth.reason);

    const parsedBody = await readJson(request);
    if (!parsedBody.ok) return parsedBody.response;

    const parsed = CreateSchema.safeParse(parsedBody.value);
    if (!parsed.success) {
        return NextResponse.json(
            { error: 'Validation failed', details: parsed.error.flatten().fieldErrors },
            { status: 400 }
        );
    }

    const admin = getAdmin();
    if (!admin) return unconfigured();

    const existing = await findPostBySlug(admin, parsed.data.slug);

    // Check the error. Ignoring it is how a broken lookup becomes a failed
    // insert with a confusing 409 from the constraint instead of a clear one.
    if (existing.error) {
        console.error('[blog/publish] slug lookup failed:', existing.error);
        return NextResponse.json({ error: 'Lookup failed' }, { status: 500 });
    }

    if (existing.data) {
        return NextResponse.json(
            { error: 'A post with this slug already exists', slug: existing.data.slug },
            { status: 409 }
        );
    }

    const { data, error } = await admin
        .from('blog_posts')
        .insert({
            ...mapPostFields(parsed.data),
            published_at: parsed.data.publishedAt ?? new Date().toISOString(),
        })
        .select()
        .single();

    if (error) {
        // The lookup above can lose a race with a concurrent create. The unique
        // index is the real guard, so map it to the same 409.
        if (error.code === '23505') {
            return NextResponse.json(
                { error: 'A post with this slug already exists', slug: parsed.data.slug },
                { status: 409 }
            );
        }
        console.error('[blog/publish] insert failed:', error);
        return NextResponse.json({ error: 'Database error' }, { status: 500 });
    }

    revalidatePost({ slug: data.slug });

    return NextResponse.json({ success: true, post: data }, { status: 201 });
}

// ---------------------------------------------------------------------------
// PUT: replace
// ---------------------------------------------------------------------------

export async function PUT(request: Request) {
    const auth = checkAdminKey(request);
    if (!auth.ok) return unauthorized(auth.reason);

    const parsedBody = await readJson(request);
    if (!parsedBody.ok) return parsedBody.response;

    const parsed = UpdateSchema.safeParse(parsedBody.value);
    if (!parsed.success) {
        return NextResponse.json(
            { error: 'Validation failed', details: parsed.error.flatten().fieldErrors },
            { status: 400 }
        );
    }

    const admin = getAdmin();
    if (!admin) return unconfigured();

    const existing = await findPostBySlug(admin, parsed.data.slug);
    if (existing.error) {
        console.error('[blog/publish] slug lookup failed:', existing.error);
        return NextResponse.json({ error: 'Lookup failed' }, { status: 500 });
    }
    if (!existing.data) {
        return NextResponse.json({ error: 'Post not found' }, { status: 404 });
    }

    const { data, error } = await admin
        .from('blog_posts')
        .update({
            ...mapPostFields(parsed.data),
            // Keep the original publication date unless the caller sets one.
            // Overwriting it on every edit would reorder the listing and reset
            // the sitemap's lastModified for no reason.
            published_at: parsed.data.publishedAt ?? existing.data.published_at,
        })
        .eq('id', existing.data.id)
        .select()
        .single();

    if (error) {
        console.error('[blog/publish] update failed:', error);
        return NextResponse.json({ error: 'Database error' }, { status: 500 });
    }

    // The stored slug, not the requested one.
    revalidatePost({ slug: data.slug, previousSlug: existing.data.slug });

    return NextResponse.json({ success: true, post: data }, { status: 200 });
}

// ---------------------------------------------------------------------------
// PATCH: partial
// ---------------------------------------------------------------------------

/** Request field to column. Anything not in this map cannot be patched. */
const PATCHABLE = [
    ['title', 'title'],
    ['excerpt', 'excerpt'],
    ['body', 'body'],
    ['image_url', 'image_url'],
    ['featuredImage', 'featured_image'],
    ['metaDescription', 'meta_description'],
    ['keywords', 'keywords'],
    ['author', 'author'],
    ['source', 'source'],
] as const;

export async function PATCH(request: Request) {
    const auth = checkAdminKey(request);
    if (!auth.ok) return unauthorized(auth.reason);

    const parsedBody = await readJson(request);
    if (!parsedBody.ok) return parsedBody.response;

    const parsed = PatchSchema.safeParse(parsedBody.value);
    if (!parsed.success) {
        return NextResponse.json(
            { error: 'Validation failed', details: parsed.error.flatten().fieldErrors },
            { status: 400 }
        );
    }

    const admin = getAdmin();
    if (!admin) return unconfigured();

    const existing = await findPostBySlug(admin, parsed.data.slug);
    if (existing.error) {
        console.error('[blog/publish] slug lookup failed:', existing.error);
        return NextResponse.json({ error: 'Lookup failed' }, { status: 500 });
    }
    if (!existing.data) {
        return NextResponse.json({ error: 'Post not found' }, { status: 404 });
    }

    // Only the keys that were sent. A full map here would blank every field the
    // caller left out.
    const patch: Record<string, unknown> = {};
    for (const [source, column] of PATCHABLE) {
        const value = parsed.data[source];
        if (value !== undefined) patch[column] = value;
    }
    if (parsed.data.publishedAt !== undefined) {
        patch.published_at = parsed.data.publishedAt;
    }

    if (Object.keys(patch).length === 0) {
        return NextResponse.json({ error: 'No fields to update' }, { status: 400 });
    }

    const { data, error } = await admin
        .from('blog_posts')
        .update(patch)
        .eq('id', existing.data.id)
        .select()
        .single();

    if (error) {
        console.error('[blog/publish] patch failed:', error);
        return NextResponse.json({ error: 'Database error' }, { status: 500 });
    }

    revalidatePost({ slug: data.slug, previousSlug: existing.data.slug });

    return NextResponse.json({ success: true, post: data }, { status: 200 });
}
