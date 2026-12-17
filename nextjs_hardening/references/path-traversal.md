# Path containment

Any route that turns a database value into a file path is one bad row away from
arbitrary file read. The row does not have to be attacker-written: a typo in an
admin panel is enough.

```ts
// file_path comes from the database and is stored as '/guides/foo.pdf'
const filePath = path.resolve(publicDir, magnet.file_path.replace(/^\/+/, ''));
```

If `file_path` is `../.env.local`, `path.resolve` happily walks out of `public/`
and the route returns your service role key and your AI key to whoever holds a
valid download token.

## The check

```ts
const publicDir = path.resolve(process.cwd(), 'public');
const filePath = path.resolve(publicDir, magnet.file_path.replace(/^\/+/, ''));

if (filePath !== publicDir && !filePath.startsWith(publicDir + path.sep)) {
    console.error('[download] refusing path outside public/', { filePath });
    return NextResponse.json({ error: 'File unavailable' }, { status: 404 });
}
```

Four details, all load-bearing:

**`path.resolve` first, then compare.** Comparing raw strings lets `a/../b` and
`a/./b` through. Resolve normalises the path; only then is the comparison
meaningful.

**Strip leading slashes.** `path.resolve('/base', '/etc/passwd')` returns
`/etc/passwd`, because an absolute second argument discards the first. Removing
the leading slashes forces it to be treated as relative.

**`publicDir + path.sep`, not `publicDir` alone.** A bare
`startsWith(publicDir)` also matches `/var/www/public-secret/keys.txt`. With the
separator, only real children pass.

**Keep the `filePath !== publicDir` case.** It only arises from an empty
`file_path`, and it would otherwise allow reading the directory itself.

## Return 404, not 403

```ts
return NextResponse.json({ error: 'File unavailable' }, { status: 404 });
```

`403` confirms the path exists and is off-limits. `404` reveals nothing. Use the
same message as "file not found" so the two cases are indistinguishable.

## Then check it is a file

```ts
const stats = await stat(filePath);
if (!stats.isFile()) return NextResponse.json({ error: 'File unavailable' }, { status: 404 });
```

`readFile` on a directory throws a confusing `EISDIR`. Checking first turns that
into a clean 404.

## What this does not cover

**Symlinks.** If `public/guides/link.pdf` is a symlink to `/etc/passwd`, the
resolved string is still inside `public/` and the check passes. `fs.realpath`
then re-check:

```ts
const real = await realpath(filePath);
if (!real.startsWith(publicDir + path.sep)) { /* refuse */ }
```

Do this if untrusted users can create files under `public/`. Usually they cannot,
which is why it is not in the default template.

**Windows case-insensitivity and short names.** `path.resolve` does not
lowercase, and `C:\PROGRA~1` bypasses string comparison. If you deploy on Windows,
compare with `path.relative()` instead:

```ts
const rel = path.relative(publicDir, filePath);
if (rel.startsWith('..') || path.isAbsolute(rel)) { /* refuse */ }
```

`path.relative` handles case and separators correctly on every platform, so it is
the more portable choice. The `startsWith` version is used above because it is
easier to read, not because it is better.

## The filename in the response header

```ts
'Content-Disposition': `attachment; filename="${path.basename(filePath)}"`
```

`path.basename` strips every directory component, so a crafted filename cannot
inject a second header or a path. Even so, a filename containing `"` breaks the
quoted string. Sanitise it if filenames are user-controlled:

```ts
const safeName = path.basename(filePath).replace(/["\\\r\n]/g, '');
```

## Prefer not to serve from disk at all

If the files live in object storage, return a signed URL with a short expiry and
let the storage service handle containment. The route then does a database lookup
and a redirect, and there is no path arithmetic to get wrong.

Serving from `public/` is fine for a handful of marketing PDFs. It stops being
fine the moment any of the path comes from a user.
