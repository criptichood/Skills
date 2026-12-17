# Error leakage

The default `catch` block in a Next.js route handler is a disclosure bug:

```ts
} catch (error) {
    return NextResponse.json({ error: String(error) }, { status: 500 });
}
```

That returns driver messages, table names, column names, sometimes connection
strings. It costs nothing to fix and it is the most common finding in an audit of
a marketing site's API layer.

## The shape

```ts
} catch (error) {
    // Full detail server-side, for you.
    console.error('Contact submission error:', error);
    // Fixed text client-side, for them.
    return NextResponse.json(
        { error: 'Failed to send your message. Please try again.' },
        { status: 500 }
    );
}
```

Three rules:

1. `console.error` gets the real error. Vercel logs are private.
2. The response gets a fixed string. No interpolation, no `error.message`.
3. The status code carries the meaning, not the body.

## What a status code may reveal

| Status | Safe to reveal |
| --- | --- |
| 400 | yes, the input was malformed |
| 401 / 403 | yes, but not *which* check failed |
| 404 | yes, but not whether the row exists versus is hidden |
| 409 | yes, a duplicate exists |
| 410 | yes, the token expired |
| 413 | yes, the payload was too large |
| 429 | yes, plus `Retry-After` |
| 500 | nothing beyond "something failed" |

The 404 case is the subtle one. `Download link invalid` is correct for both "no
such token" and "row exists but is not yours". Distinguishing them turns the
endpoint into an enumeration oracle.

## Validation errors are the exception

Field-level validation messages are meant to be read by the visitor:

```ts
if (!parsed.success) {
    const firstError = parsed.error.issues[0]?.message || 'Invalid contact data provided.';
    return NextResponse.json({ error: firstError }, { status: 400 });
}
```

That is fine because the message comes from **your** schema, not from a library
or a driver. Be careful that a schema message cannot be derived from user input.

The safe pattern for anything else:

```ts
try {
    body = await request.json();
} catch {
    return NextResponse.json({ error: 'Invalid JSON request payload' }, { status: 400 });
}
```

Note the empty `catch`. A JSON parse error message includes a snippet of the
payload, which is user input being reflected back.

## Server actions leak differently

A server action that throws sends a generic error to the client in production,
but the full stack appears in the development overlay and in the logs. Do not
rely on that: return a result object instead of throwing, so the behaviour is
identical in both environments.

```ts
export async function submitContactLead(data) {
    try {
        ...
        return { success: true };
    } catch (error) {
        if (error instanceof z.ZodError) {
            return { success: false, error: 'Validation failed: ' + flatten(error) };
        }
        return { success: false, error: 'An unexpected error occurred.' };
    }
}
```

Zod issue messages are yours, so flattening them is safe. Everything else becomes
one fixed sentence.

## Missing environment variables

```ts
if (!serviceKey) {
    return NextResponse.json({ error: 'Server misconfigured' }, { status: 500 });
}
```

`Server misconfigured` says nothing an attacker can use, and it tells you
instantly what happened when you read the logs. Do not name the variable.

## Client-side

The browser console is public. `console.error('[Chat] Server error:', errorData)`
is fine when `errorData` is your own sanitised body. It is not fine if you log the
raw `Response` or a stack trace that includes internal URLs.

## Checklist

- [ ] every `catch` returns a fixed string
- [ ] `console.error` keeps the detail
- [ ] no `error.message` in any response body
- [ ] 404 does not distinguish "missing" from "forbidden"
- [ ] server actions return `{ success, error }` instead of throwing
- [ ] no environment variable names in responses
- [ ] client logs only your own sanitised payloads
