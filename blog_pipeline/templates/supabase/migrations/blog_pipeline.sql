-- ---------------------------------------------------------------------------
-- blog_pipeline: the table, the constraints and the policies.
--
-- Safe to re-run. Works on a fresh database and on a table that already has
-- posts, with two exceptions called out in the pre-flight section.
-- ---------------------------------------------------------------------------

-- ---------------------------------------------------------------------------
-- 1. The table.
--
-- `slug` is the URL and the lookup key, so it is NOT NULL and unique. The
-- original had `slug TEXT NOT NULL UNIQUE`, which is case-sensitive: 'My-Post'
-- and 'my-post' could both exist, and a case-insensitive lookup then matched
-- two rows. Section 3 fixes that.
--
-- `updated_at` did not exist. Without it, editing a post left its sitemap entry
-- dated to the original publication, and Google reads an unchanged lastModified
-- as an unchanged page.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.blog_posts (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    title TEXT NOT NULL,
    slug TEXT NOT NULL,
    excerpt TEXT NOT NULL,
    body TEXT NOT NULL,
    image_url TEXT,
    meta_description TEXT,
    keywords TEXT[] NOT NULL DEFAULT '{}',
    featured_image TEXT,
    author TEXT,
    source TEXT,
    published_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Columns added after the first version of the table.
ALTER TABLE public.blog_posts
    ADD COLUMN IF NOT EXISTS meta_description TEXT,
    ADD COLUMN IF NOT EXISTS keywords TEXT[] NOT NULL DEFAULT '{}',
    ADD COLUMN IF NOT EXISTS featured_image TEXT,
    ADD COLUMN IF NOT EXISTS author TEXT,
    ADD COLUMN IF NOT EXISTS source TEXT,
    ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

-- ---------------------------------------------------------------------------
-- 2. updated_at, maintained by the database.
--
-- The publish API sets it too, but a psql edit, a seed script and a future admin
-- tool do not go through the API. A trigger is the only place that catches all
-- of them.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.touch_blog_post_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS blog_posts_touch_updated_at ON public.blog_posts;
CREATE TRIGGER blog_posts_touch_updated_at
    BEFORE UPDATE ON public.blog_posts
    FOR EACH ROW
    EXECUTE FUNCTION public.touch_blog_post_updated_at();

-- ---------------------------------------------------------------------------
-- 3. One slug, case-insensitively.
--
-- PRE-FLIGHT. If this returns rows, the unique index below will refuse to build.
-- Resolve them first: pick the row to keep and rename or delete the other.
--
--   select lower(slug) as normalised, count(*), array_agg(slug) as slugs
--   from public.blog_posts
--   group by lower(slug)
--   having count(*) > 1;
-- ---------------------------------------------------------------------------
DROP INDEX IF EXISTS public.idx_blog_posts_slug;

CREATE UNIQUE INDEX IF NOT EXISTS blog_posts_slug_lower_unique
    ON public.blog_posts (lower(slug));

-- The lookup is always `.eq('slug', slug.toLowerCase())`. A plain index on
-- `slug` cannot serve that; the expression index above can.

-- ---------------------------------------------------------------------------
-- 4. The listing query.
--
-- `where published_at <= now() order by published_at desc limit 7`. The
-- descending index covers the filter and the sort in one scan.
-- ---------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS blog_posts_published_at_idx
    ON public.blog_posts (published_at DESC);

-- ---------------------------------------------------------------------------
-- 5. Row level security.
--
-- THIS IS THE PART THAT WAS DANGEROUS.
--
-- The original migration shipped:
--
--   CREATE POLICY "Service role can manage blog posts"
--   ON public.blog_posts
--   FOR ALL
--   USING (true)
--   WITH CHECK (true);
--
-- No `TO` clause. A policy with no `TO` applies to PUBLIC, which includes
-- `anon`. Supabase grants anon SELECT, INSERT, UPDATE and DELETE on public
-- tables by default, and permissive policies are OR'd together. So that policy
-- gave anyone holding the anon key (which ships in the browser bundle) full
-- write access to the blog. The comment above it said "Only service role can
-- manage posts" and it was false.
--
-- The service role bypasses RLS entirely, so it never needed a policy. The only
-- policy a non-service caller needs is the public read.
-- ---------------------------------------------------------------------------
ALTER TABLE public.blog_posts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Service role can manage blog posts" ON public.blog_posts;
DROP POLICY IF EXISTS "Admins and Managers can manage blog posts" ON public.blog_posts;
DROP POLICY IF EXISTS "Public can read blog posts" ON public.blog_posts;

-- Public read, published only. This is the policy that makes the blog a blog.
CREATE POLICY "Public can read published posts"
    ON public.blog_posts
    FOR SELECT
    TO anon, authenticated
    USING (published_at <= NOW());

-- Dashboard write access, gated on the JWT claim. Note `TO authenticated`: the
-- policy applies to logged-in users only, and the role check inside does the
-- rest.
CREATE POLICY "Admins and Managers can manage blog posts"
    ON public.blog_posts
    FOR ALL
    TO authenticated
    USING ((auth.jwt() -> 'app_metadata' ->> 'role') IN ('admin', 'manager'))
    WITH CHECK ((auth.jwt() -> 'app_metadata' ->> 'role') IN ('admin', 'manager'));

-- Defence in depth. Even if a future edit re-adds a permissive policy, anon has
-- no privilege to use it for writes.
REVOKE INSERT, UPDATE, DELETE ON public.blog_posts FROM anon;
REVOKE INSERT, UPDATE, DELETE ON public.blog_posts FROM authenticated;

GRANT SELECT ON public.blog_posts TO anon, authenticated;
GRANT ALL ON public.blog_posts TO service_role;

-- ---------------------------------------------------------------------------
-- 6. What is not here.
--
-- `content`: the project this came from has a second article column that no page
-- renders. If your table has it, either delete it or make the post page read it.
-- Storing two copies of every article is a way to serve the stale one.
--
--   -- ALTER TABLE public.blog_posts DROP COLUMN IF EXISTS content;
--
-- `lead_magnet_slug`: the post page in the original project selected and
-- branched on this column, and no migration creates it. It was always
-- `undefined`, so the lead magnet block was dead code that TypeScript believed.
--
--   -- ALTER TABLE public.blog_posts ADD COLUMN IF NOT EXISTS lead_magnet_slug TEXT;
-- ---------------------------------------------------------------------------
