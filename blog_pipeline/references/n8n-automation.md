# The n8n publishing loop

A workflow that runs three times a day, picks a topic, generates an article,
publishes it, and fails loudly when it cannot.

```
Three Times A Day  ->  Pick Topic  ->  Write Article  ->  Build Payload
                                                              |
                                                              v
                                                          Publish
                                                              |
                                                              v
                                                        Slug Taken?
                                                       /           \
                                                     true          false
                                                      |              |
                                                  Fix Slug           |
                                                      |              |
                                                Publish Retry        |
                                                      \             /
                                                       \           /
                                                        v         v
                                                          Report
```

Nine nodes. `n8n/blog-autopublish.workflow.json` is importable as is; edit the
publish URL, the model endpoint and the topic list.

## Node 1: the trigger

```json
{
    "rule": {
        "interval": [{ "field": "cronExpression", "expression": "0 9,14,19 * * *" }]
    }
}
```

Three times a day at 9, 14 and 19 in the workflow timezone.

Set `TZ` on the n8n container, not in the node. n8n reads the process timezone for
cron, and a node-level timezone is not a thing. If the container is on UTC and
your audience is in New York, `0 9 * * *` publishes at 4 AM local.

Verify it once, out loud: run the workflow manually at 09:05 and check that
`published_at` in the row is what you expect. Every scheduling bug in this file
is the same bug.

## Node 2: pick a topic

```js
const TOPICS = [
  { topic: 'How missed calls turn into lost revenue', region: 'us' },
  { topic: 'What a dispatch team actually needs from software', region: 'us' },
  // ...
];

const now = new Date();
const start = new Date(now.getFullYear(), 0, 0);
const dayOfYear = Math.floor((now - start) / 86400000);
const slot = now.getHours() >= 19 ? 2 : now.getHours() >= 14 ? 1 : 0;
const index = (dayOfYear * 3 + slot) % TOPICS.length;

return [{ json: { ...TOPICS[index], pickedAt: now.toISOString() } }];
```

A curated list, not "ask the model what to write about". The model picks the same
five subjects every time and they are always the ones already published. A list
of twelve topics rotating by day and slot gives you four days without a repeat and
a month before the cycle closes.

The `region` tag is for the prompt: "us" gets US spelling and US examples,
"global" stays neutral. Without it a blog targeting US trades drifts into
"optimise" and "£".

Deterministic rotation, not random. A retry of the same run picks the same topic,
so a failure at 14:00 does not consume two slots.

## Node 3: write the article

An HTTP Request node against any OpenAI-compatible endpoint:

```json
{
    "method": "POST",
    "url": "https://api.openai.com/v1/chat/completions",
    "authentication": "predefinedCredentialType",
    "nodeCredentialType": "openAiApi",
    "specifyBody": "json",
    "options": { "timeout": 120000 }
}
```

### `response_format: json_object`

```js
response_format: { type: 'json_object' }
```

Without it, a model asked for JSON replies with JSON wrapped in prose:

```
Here's the article you requested:

{
  "title": ...
}

Let me know if you'd like any changes!
```

`json_object` constrains the decoder so the first token is `{`. It does not
guarantee valid JSON, and it does not guarantee the keys you asked for, so
`Build Payload` still validates.

### The system prompt is the real fix

```js
'body: 900 to 1400 words of GitHub Flavored Markdown. Start with ##, never with #.',
'body rules:',
'- No preamble. Do not write "Meta Title:", "Meta Description:" or any SEO header.',
'- Do not open with a horizontal rule.',
'- Tables must be GFM: a header row, then a delimiter row of --- separated by pipes.',
'- Never draw ASCII or box-drawing tables.',
'- Never emit diagram markers, mermaid blocks, or [NODE_DIAGRAM: ...] JSON.',
'- Use ## and ### headings only. No #### and deeper.',
```

Every line corresponds to a defect that the renderer had to repair. The repair
still runs, because a prompt is a request and not a constraint, but a prompt that
asks for the right shape produces far less to repair.

"Start with `##`, never with `#`" matters because the page renders the title in an
`<h1>`. A body that starts with `# Title` produces two `<h1>` elements, which is
an accessibility problem and a small SEO one.

### The timeout

```json
{ "timeout": 120000 }
```

n8n's default HTTP timeout is 300 seconds, which is long enough that a stuck
request holds the execution open for five minutes. 120 seconds is longer than any
1,400 word generation and short enough to fail the run rather than pile up.

## Node 4: build the payload

This node is where the article either becomes publishable or the run stops. It is
long, and every line is a check that would otherwise be a 400 from the API after
the generation was already paid for.

```js
const response = $input.first().json;

if (response.statusCode && response.statusCode >= 400) {
  throw new Error('Model call failed: ' + response.statusCode + ' ' + JSON.stringify(response.body).slice(0, 400));
}

const raw = response.body?.choices?.[0]?.message?.content;
if (!raw) throw new Error('Model returned no content');

let article;
try {
  article = typeof raw === 'string' ? JSON.parse(raw) : raw;
} catch {
  throw new Error('Model did not return JSON: ' + String(raw).slice(0, 300));
}
```

The HTTP node is configured with `neverError: true` and `fullResponse: true`, so
a 429 or a 500 arrives here as data rather than throwing in the node. That is
deliberate: the error message can then include the body, which is where the
provider puts the reason.

### Slug cleaning

```js
function cleanSlug(value) {
  return String(value || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
    .replace(/-+$/g, '');
}
```

`normalize('NFKD')` then strip non-ASCII is what turns `Café` into `cafe` rather
than `caf`. The second `.replace(/-+$/g, '')` after the slice is because the slice
can cut in the middle of a hyphen run.

The `.slice(0, 60)` is not just tidiness: the publish API caps the slug at 200 and
the unique index is on `lower(slug)`, so a truncated slug is less likely to
collide with a longer one.

### The pre-flight checks

```js
if (!title) throw new Error('Model returned no title');
if (!slug) throw new Error('Could not derive a slug from: ' + title);
if (body.length < 400) throw new Error('Body too short: ' + body.length + ' characters');
```

`body.length < 400` catches the model that returns a title, an excerpt and three
sentences, which happens more often than it should when the prompt is long and the
topic is thin. Publishing a 200 word post is worse than skipping a slot.

### The fallbacks

```js
const excerpt = String(article.excerpt || body.replace(/[#*_>`]/g, '').slice(0, 180)).trim();
const metaDescription = String(article.metaDescription || excerpt).slice(0, 500);
const keywords = Array.isArray(article.keywords)
  ? article.keywords.map((k) => String(k).trim()).filter(Boolean).slice(0, 6)
  : [];
```

Every field has a derived default, because a missing `metaDescription` should not
fail a publish. Every field is also sliced to the schema maximum, so the API's
validation is a backstop rather than the first line.

`Array.isArray` before `.map` is not defensive noise: a model that returns
`"keywords": "ai, automation"` as a string would throw on `.map` and take the whole
run down.

## Node 5: publish

```json
{
    "method": "POST",
    "url": "https://example.com/api/blog/publish",
    "authentication": "genericCredentialType",
    "genericAuthType": "httpHeaderAuth",
    "sendHeaders": true,
    "options": { "response": { "response": { "neverError": true, "fullResponse": true } } }
}
```

### The credential

Create a Header Auth credential in n8n:

| Field | Value |
| --- | --- |
| Name | `Authorization` |
| Value | `Bearer <BLOG_ADMIN_KEY>` |

Not a query parameter, not a body field. The key in a URL ends up in n8n's
execution log, in a proxy log and in any error report, and it is the entire
security model of the endpoint.

Do not paste the key into the node's JSON either. That file gets committed.

### `neverError: true`

The default is to throw on a 4xx, which loses the response body. With
`neverError`, a 409 arrives as `statusCode: 409` and the next node can branch on
it. That is the whole reason `Slug Taken?` exists.

## Node 6: the 409 branch

```json
{
    "leftValue": "={{ $json.statusCode }}",
    "rightValue": 409,
    "operator": { "type": "number", "operation": "equals" }
}
```

409 is the only status that is worth retrying with a changed payload. Everything
else either succeeded or needs a human.

## Node 7: fix the slug

```js
const upstream = $('Build Payload').first().json;
const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
const retrySlug = (upstream.slug + '-' + stamp).slice(0, 200);

return [{ json: { payload: { ...upstream.payload, slug: retrySlug } } }];
```

The suffix is the UTC date, which makes the retry idempotent. Running the workflow
twice on the same day produces the same retry slug, so the second attempt 409s
again and `Report` fails loudly instead of creating `post-2-2-2`.

`$('Build Payload')` reaches back to a specific earlier node by name. `$json` here
is the 409 response, not the payload, so the payload has to be fetched. That is
the most common n8n mistake in a branch: assuming `$json` is still the item that
entered the `if`.

No attempt is made to decide whether the existing row is the same article. That
would need a GET endpoint, and a duplicate publish is worth seeing in the
execution log rather than silently swallowing.

## Node 8: publish retry

Identical to `Publish`, pointed at the fixed payload. Two nodes rather than a loop,
because a loop in n8n needs a `Wait` or a `Split In Batches` and the failure mode
of a runaway loop is worse than the duplication.

## Node 9: report

```js
const status = $json.statusCode;
const body = $json.body || {};

if (status === 201) {
  return [{ json: { ok: true, status, slug: body.post?.slug, url: '/blog/' + body.post?.slug } }];
}

if (status === 401) {
  throw new Error('Publish rejected the key. Check the Authorization header credential.');
}

if (status === 409) {
  throw new Error('Slug still taken after retry: ' + (body.slug || 'unknown') + '. The article is probably already published.');
}

if (status === 413) {
  throw new Error('Article exceeds the publish body limit. Shorten the prompt word count.');
}

if (status === 400) {
  throw new Error('Validation failed: ' + JSON.stringify(body.details || body).slice(0, 500));
}

throw new Error('Publish failed with ' + status + ': ' + JSON.stringify(body).slice(0, 500));
```

Every non-success throws. A workflow that returns `{ ok: false }` is a green
execution with no post, and nobody looks at a green execution.

The error strings are written for the person reading the execution log at 7 AM:
what failed, and what to change. "Publish failed with 401" is not enough; "check
the Authorization header credential" is.

## Things that will bite

**The publish URL is a placeholder.** `https://example.com/api/blog/publish`
appears twice. Change both. A workflow that publishes to example.com looks
identical to one that works, because the 404 is on the other end.

**Node versions move.** The JSON pins `typeVersion` for each node. Importing into
a much newer n8n can leave a field unselected rather than erroring. Open each node
after import and confirm the fields are populated.

**`$json` after an `if`.** Inside a branch, `$json` is the item that entered the
branch, which is the item the `if` received, not what the `if` decided. For
anything else, use `$('Node Name')`.

**The execution log keeps the payload.** A 1,400 word article is in the n8n
database after every run. Prune executions on a schedule or the database grows by
a few megabytes a day.

**No retry on 5xx.** `neverError: true` means a 500 is data, and `Report` throws,
so the execution fails and n8n's own retry setting applies if you enable it. Turn
on "Retry On Fail" with 2 retries and a 5 second delay on `Publish` only. Retrying
`Write Article` costs another generation.

## Testing it before trusting the schedule

1. Import the workflow.
2. Open `Publish` and `Publish Retry`, set the URL.
3. Create the Header Auth credential.
4. Replace `TOPICS` with real topics.
5. Run it manually once, at 09:05, and check:
   - the execution is green
   - `published_at` is 09:05 and not 04:05
   - the post is live at `/blog/<slug>` immediately, without waiting an hour
   - `/sitemap.xml` lists it
6. Run it again immediately. The second run should hit the 409 branch, publish
   `<slug>-<date>`, and succeed. If it silently no-ops, the branch is wrong.
7. Run it a third time. This one should fail in `Report` with "Slug still taken
   after retry", which is the idempotency working.

Step 6 is the one people skip, and it is the one that proves the retry path.

## Checklist

- [ ] `TZ` is set on the container, and a manual run confirms it
- [ ] the topic list is curated and rotates deterministically
- [ ] `response_format: json_object` is set
- [ ] the prompt forbids the SEO preamble, ASCII tables and diagram markers
- [ ] `neverError` and `fullResponse` are on for both model and publish
- [ ] the key is a Header Auth credential, never in the node JSON
- [ ] `Build Payload` validates before publishing
- [ ] the 409 retry suffix is deterministic
- [ ] `Report` throws on every non-success
- [ ] both publish URLs are updated
- [ ] a second manual run exercises the 409 path
- [ ] execution pruning is configured
