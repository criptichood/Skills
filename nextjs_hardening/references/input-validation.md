# Input validation

Three layers, in order, and none of them is redundant.

```
1. Zod schema        shape and type, at the route boundary
2. Submission guard  abuse: burst, sustained, injection patterns
3. escapeHtml        output encoding, at the point of rendering
```

## 1. Zod at the boundary

```ts
const parsed = ContactApiSchema.safeParse(body);
if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message }, { status: 400 });
}
const { first_name, last_name, email } = parsed.data;
```

`safeParse`, not `parse`. `parse` throws, and a throw inside a route handler
becomes the generic 500 path, which loses the 400.

`parsed.data` is the only value you should use afterwards. Destructuring `body`
instead of `parsed.data` is the single most common way this layer gets bypassed:
the schema validates, then the code reads the unvalidated original.

Use `z.preprocess((val) => val ?? '')` for fields the client may omit, so the
schema reports a useful error instead of "expected string, received undefined".

### One schema, two consumers

The client card validates the same shape before submitting, for fast feedback.
The server validates again because the client is not trusted. Keep the Zod schema
as the source of truth and import it in both places. Do not hand-write a regex in
the component and a different one in the schema: they will disagree, and the
disagreement will be invisible until a real user hits it.

## 2. The submission guard

```ts
const guard = checkSubmissionGuard(request, [first_name, last_name, email, message], {
    route: 'contact',
    burstLimit: 5,
    burstWindowMs: 20_000,
    sustainedLimit: 30,
});
if (!guard.allowed) {
    return NextResponse.json({ error: guard.error }, { status: guard.status });
}
```

Three jobs in one call:

- scan payload strings for injection signatures
- burst limit per IP hash
- sustained limit per IP hash

Pass the actual string values, not `JSON.stringify(body)`. The scanner looks for
header injection and SQL patterns, and JSON punctuation gets in the way.

### What the scanner is and is not

```ts
const MALICIOUS_PATTERNS = [
    /<\s*script\b/i,
    /javascript\s*:/i,
    /data\s*:\s*text\/html/i,
    /on(error|load|click|mouseover|submit|focus)\s*=/i,
    /<\s*iframe\b/i,
    /(\bunion\b[\s\S]+\bselect\b)/i,
    /(;\s*drop\s+table)/i,
    /(\bexec\s*\(|\bexecute\s*\()/i,
    /(\bwaitfor\s+delay\b|\bbenchmark\s*\()/i,
    /(\r|\n)(bcc:|cc:|to:|content-type:)/i,
];
```

This is a **tripwire, not a filter**. It catches lazy automated attacks and it
logs them. It cannot catch a determined one, and it produces false positives on
people writing about SQL.

Two consequences:

- It must never be the only defence. Parameterised queries and output encoding
  are the real defences.
- Its false positives must be rare enough that you do not have to disable it. A
  visitor asking "can you fix my `onerror=` handler" is a legitimate message that
  this will reject. Accept that, or narrow the pattern.

The header-injection pattern is the most valuable one here, because the payload
strings go into an email. A newline followed by `bcc:` is a real attack against
a naive mailer.

## 3. Output encoding

```ts
export function escapeHtml(str) {
    if (!str) return '';
    return String(str).replace(/[&<>"'`/]/g, (match) => HTML_ESCAPE_MAP[match] || match);
}
```

Apply it where the value enters HTML: email templates, any `dangerouslySetInnerHTML`,
any string interpolated into an attribute.

Escaping on input is wrong. You do not know what context the value will be read
in, and double-escaping turns `O'Brien` into `O&#x27;Brien` in your database
forever. Escape on output.

React escapes text children automatically. The risk is:
- email HTML built by string concatenation
- `dangerouslySetInnerHTML`
- markdown rendered from model output
- URLs placed in `href` or `src`

For markdown from an LLM, map every element explicitly and add
`rel="noopener noreferrer"` to links. Never let a model output raw HTML.

## Validation is not sanitisation

Rejecting bad input is stronger than cleaning it. If a field must be one of three
values, use an enum and refuse the rest, rather than stripping the unexpected
characters. Silent cleaning produces data that looks valid and is not.
