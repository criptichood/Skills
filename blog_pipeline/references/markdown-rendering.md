# Rendering AI-generated markdown

An article written by a model is not the markdown a human writes. It is
consistently malformed in the same four ways, and each one produces a specific
visible defect. Fixing them at render time is cheaper and safer than fixing them
at write time, because posts already in the database get the fix too.

## The four failure modes

| What the model writes | What the page shows | Repair |
| --- | --- | --- |
| `**Meta Title:** ...` preamble | bold SEO text above the article | `stripMetaFields` |
| `\| : - - \|` delimiter row | the whole table as a paragraph of pipes | `normalizeGfmTables` |
| a box-drawing table in a fence | a grey block that overflows on a phone | `AsciiTable` |
| `%%NODE_DIAGRAM_0%%` | literal percent signs at the end of the post | `stripDiagramMarkers` |

Plus one that is not a defect but a constraint: `pre` and `img` overrides have to
produce valid HTML inside a `<p>`.

## The pipeline

```ts
const normalized = useMemo(() => {
    const gfm = normalizeGfmTables(content);
    const sanitized = stripMetaFields(gfm);
    const withoutMarkers = stripDiagramMarkers(sanitized);
    return normalizeTableDelimiters(withoutMarkers);
}, [content]);
```

Order matters.

1. `normalizeGfmTables` first, because it is a blunt regex over the whole
   document and it must see the original text.
2. `stripMetaFields` next, because the metadata preamble can contain pipes and
   dashes that would confuse pass 4.
3. `stripDiagramMarkers` after that, because the markers can be inside fences and
   pass 4 needs to see fences.
4. `normalizeTableDelimiters` last, because it parses line by line and needs the
   document already reduced to real content.

All four are pure string functions, memoised on `content`. On a 3,000 word
article the whole pipeline is sub-millisecond.

## Pass 1: `normalizeGfmTables`

```ts
export function normalizeGfmTables(md: string): string {
    const out = md
        .replace(/:\s*-\s*-/g, ':---')
        .replace(/-\s*-\s*:/g, '---:')
        .replace(/:\s*-\b/g, ':---')
        .replace(/\b-\s*:/g, '---:')
        .replace(/-{4,}/g, '---');
    // ...
}
```

A GFM table is a header row, a delimiter row, then data:

```
| Name | Cost |
| --- | --- |
| one  | two  |
```

`remark-gfm` requires the delimiter cell to be `-`, `:-`, `-:` or `:-:`, with at
least one dash and no internal whitespace. Models write `| : - - |`, `| - - - |`,
`| ---- |`, `| :-: |` and `| -:- |`. None of those parse. When the delimiter row
fails, GFM does not render a broken table; it renders the header row and every
data row as one paragraph of pipe characters. A five column pricing table becomes
a wall of `|` on a phone.

The regexes collapse the whitespace variants to canonical form. `-{4,}` to `---`
is for models that pad the delimiter to match column width, which is harmless in
appearance and rejected by the parser.

### The single-line table

Models also emit a table as one long line with `| |` between rows:

```
| A | B | | --- | --- | | 1 | 2 |
```

That is not a table either. The second half of the function:

```ts
for (const l of lines) {
    if (l.trim().startsWith('|') && l.includes('| |') && l.length > 120) {
        const withBreaks = l.replace(/\|\s*(?:\|\s*)+(?=\S)/g, '|\n| ');
        for (let p of withBreaks.split('\n')) {
            p = p.trim();
            if (!p.replace(/[\|\s]/g, '')) continue;
            if (!p.startsWith('|')) p = '| ' + p;
            if (!p.endsWith('|')) p += ' |';
            if (/^\|\s*\|\s*$/.test(p)) continue;
            res.push(p);
        }
    }
}
```

The `length > 120` guard is what stops it from mangling a legitimate two column
table that happens to contain an empty cell. A real table on one line is long; a
`| |` in a normal table is short.

## Pass 2: `stripMetaFields`

```ts
const META_FIELD_RE = /^[*_]{0,3}\s*Meta\s+(?:Title|Description|Keywords|Author|Canonical\s*URL)\s*:\s*/i;

export function stripMetaFields(markdown: string): string {
    const lines = markdown.split('\n');
    const filtered = lines.filter((line) => !META_FIELD_RE.test(line.trim()));
    const joined = filtered.join('\n');

    return joined
        .replace(/^(?:\s*(?:---+|\*{3,}|_{3,})\s*[\n\r]+)+/, '')
        .replace(/^[\s\n\r]+/, '');
}
```

Ask a model for "an article with a meta title and description" and it produces:

```
**Meta Title:** How AI Receptionists Beat Voicemail
**Meta Description:** Missed calls cost businesses billions every year.

---

## The Cost of a Missed Call
```

The metadata already has a home: the `meta_description` column, which the publish
API populates. Left in the body it renders as two bold paragraphs at the top of
the article, directly under the H1, which looks like a broken template.

The second regex removes the trailing rule. Once the metadata lines are gone,
that `---` is a horizontal line with nothing above it.

The `[*_]{0,3}` prefix handles `**Meta Title:**`, `__Meta Title:__` and plain
`Meta Title:`. The `\s*` before the colon handles `Meta Title :`.

### Why not strip it at write time

Because the posts are already in the database. A migration that rewrites article
bodies is a much bigger risk than a regex on the way out, and it cannot be
undone. The n8n workflow also strips it before publishing, so new posts arrive
clean; this pass is the safety net for everything that did not.

Do both. The write-time strip saves the bytes; the read-time strip saves the
page.

## Pass 3: `stripDiagramMarkers`

```ts
const PLACEHOLDER_RE = /%%(?:NODE|FLOW)_DIAGRAM_\d+%%/g;

export function stripDiagramMarkers(markdown: string): string {
    return markdown
        .split('\n')
        .filter((line) => !line.includes('[NODE_DIAGRAM:'))
        .join('\n')
        .replace(PLACEHOLDER_RE, '')
        .replace(/^```[^\n]*\n\s*\n```$/gm, '')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
}
```

The project this came from lets the model emit
`[NODE_DIAGRAM: {"nodes": [...], "edges": [...]}]`, which a parser converts into
a `%%NODE_DIAGRAM_0%%` placeholder and a React Flow component renders. If you do
not ship that component, the markers reach the page as literal text.

Two removals, because there are two shapes: the raw marker (when the parser
rejected the JSON) and the placeholder (when it did not).

Then two cleanups. A fenced block whose only content was a placeholder is now
empty, and an empty fence renders as a grey rectangle. Three or more newlines
collapse to two, because removing a line leaves the paragraph spacing doubled.

The node-diagram form is assumed to be on its own line. If a model emits one
inside a sentence, the whole line goes. That is the right trade: a missing
sentence beats a page full of JSON.

## Pass 4: `normalizeTableDelimiters`

The last pass is a small line-oriented state machine, not a regex.

```ts
const FENCE_RE = /^(`{3,}|~{3,})/;
const DELIMITER_CELL_RE = /^[:-\s]+$/;

function normalizeDelimiterCell(cell: string): string {
    const compact = cell.replace(/\s+/g, '');
    if (!/^:?-+:?$/.test(compact)) return cell;
    const left = compact.startsWith(':') ? ':' : '';
    const right = compact.endsWith(':') ? ':' : '';
    return `${left}---${right}`;
}
```

It tracks whether it is inside a fence and skips those lines, so a shell snippet
containing `|---|` is not rewritten. It finds delimiter rows by shape (every cell
is only `:`, `-` and whitespace, with at least one dash) rather than by position,
because the row above it is not always the header: a model sometimes inserts a
blank line between them.

This pass exists because pass 1 is regex-based and cannot know context. Pass 1
catches the common cases in one sweep; pass 4 catches what survived, with the
context to do it safely.

## The `pre` override

```tsx
pre: ({ children }) => {
    const codeText = extractCodeText(children);

    if (isAsciiTable(codeText)) {
        return <AsciiTable source={codeText} />;
    }

    return (
        <pre className="bg-gray-100 rounded-xl p-4 overflow-x-auto mb-4 text-sm font-mono text-[#0a192f]">
            {children}
        </pre>
    );
}
```

Models draw tables with box characters:

```
┌──────────┬─────────┐
│ Service  │ Cost    │
├──────────┼─────────┤
│ Intake   │ $2,400  │
└──────────┴─────────┘
```

It renders correctly in a monospace block on a desktop. On a phone it is a
horizontally scrolling grey rectangle, and the alignment is destroyed the moment
the reader rotates.

`isAsciiTable` is a shape test, deliberately conservative:

```ts
export function isAsciiTable(source: string): boolean {
    const lines = source.split('\n');

    // 1. first non-empty line must be a horizontal border
    const firstContent = lines.find((l) => l.trim().length > 0);
    if (!firstContent || !isBorderLine(firstContent)) return false;

    // 2. at least one line must contain a box character
    if (!lines.some((l) => BOX_CHAR_RE.test(l))) return false;

    // 3. at least one data line exists
    // ...
}
```

Three conditions, all required. A false positive turns a legitimate code block
into a table, which is much worse than a false negative, which leaves the block
as a block. `parseAsciiTable` then returns `null` rather than guessing when the
column count is inconsistent.

`AsciiTable` renders a single-column table as a checklist card and a multi-column
one as a real table, reusing the same classes as the GFM `table` override so the
two are indistinguishable.

### `extractCodeText`

```tsx
function extractCodeText(children: React.ReactNode): string {
    if (typeof children === 'string') return children;
    if (Array.isArray(children)) return children.map(extractCodeText).join('');
    if (React.isValidElement(children)) {
        return extractCodeText((children.props as { children?: React.ReactNode }).children);
    }
    return '';
}
```

`react-markdown` wraps a fenced block's content in a `<code>` element before the
`pre` override sees it, so `children` is not a string. Walking the tree is the
only way to get the source. Type-casting `children.props` is unavoidable here;
the element is always a `<code>` with `children`.

## The `img` override

```tsx
img: ({ src, alt }) => {
    if (!src || typeof src !== 'string') return null;
    if (imageUrl && src === imageUrl) return null;
    return (
        <span className="block w-full rounded-2xl overflow-hidden my-8 bg-gray-50">
            <Image src={src} alt={alt || ''} width={800} height={450}
                   className="w-full h-auto object-cover" unoptimized />
        </span>
    );
},
```

Two things.

**`<span>`, not `<div>`.** An `img` in markdown is inside a `<p>`. A `<div>`
inside a `<p>` is invalid HTML, and the browser's parser closes the `<p>` early,
so the DOM React hydrates does not match the DOM it rendered. The error is a
hydration mismatch with no useful message.

**The duplicate check.** The hero image is rendered by the page. A model that was
given the image URL often repeats it as the first line of the body.

`unoptimized` on `next/image` for remote URLs: without a configured
`images.remotePatterns` entry, the optimizer 400s on an arbitrary host. If your
image host is fixed, configure the pattern and drop `unoptimized`.

## The empty paragraph

```tsx
p: ({ children }) => {
    const text = paragraphText(children);
    if (text === null && React.Children.count(children) === 1) return null;
    return <p className="text-gray-600 font-medium leading-relaxed mb-4">{children}</p>;
},
```

After `stripDiagramMarkers` removes a marker that was on its own line, an empty
paragraph can survive. It renders as a margin with nothing in it. The guard is
narrow on purpose: only when there is exactly one child and it has no text.

## The diagram layer (not shipped)

The original renders two kinds of marker as React Flow diagrams:

```
[NODE_DIAGRAM: {"title":"Intake","nodes":[{"id":"a","label":"Call","type":"input"},...],"edges":[{"source":"a","target":"b"}]}]
[A] --> [B]
```

The pipeline is:

1. **Extract.** Scan the markdown for `[NODE_DIAGRAM:` and the arrow form.
2. **Validate.** Parse the JSON and check it with Zod. A diagram with an edge
   pointing at a node that does not exist is rejected, not rendered.
3. **Replace.** Swap the marker for `%%NODE_DIAGRAM_0%%` and keep the parsed
   diagram in an array.
4. **Render.** When `react-markdown` hits a paragraph whose entire text is a
   placeholder, render `<NodeDiagram data={...} />` instead of the paragraph.
5. **Layout.** React Flow needs positions. The component computes them from the
   graph shape: a layered left-to-right layout with the decision nodes offset
   vertically, plus `useReactFlow().fitView()` in an effect.

It is genuinely nice, and it is why this skill strips the markers instead of
shipping it: `@xyflow/react` is a 60 KB dependency for a feature that only
triggers when a prompt asks for a diagram, and a half-ported version that renders
nothing is worse than one that removes the marker.

If you want it, the schema is the part worth copying:

```ts
const NodeSchema = z.object({
    id: z.string().min(1),
    label: z.string().min(1),
    description: z.string().optional(),
    type: z.string().optional(),
});

const EdgeSchema = z.object({
    source: z.string().min(1),
    target: z.string().min(1),
    label: z.string().optional(),
});
```

Then check every `edge.source` and `edge.target` against the node ids. React Flow
does not error on a dangling edge; it renders a line to nowhere.

Keep `stripDiagramMarkers` even if you implement the diagrams. It catches the
malformed JSON that the parser refuses.

## Where to run the pipeline

At render time, in the client component, memoised on `content`.

Not in the database: the fix has to apply to existing posts.

Not in `generateMetadata`: metadata only needs the excerpt, and the body repair is
a client concern because `BlogBody` is a client component (it needs
`useMemo` and the React Flow refs, in the full version).

Not on the server before passing it down: the server component would then send
both the raw and the repaired string, or re-run the repair on every request
without memoisation.

## Testing it

The pipeline is pure functions, so it is testable without a browser:

```ts
import { normalizeGfmTables } from '@/lib/blog/normalize-gfm-tables';
import { stripMetaFields, stripDiagramMarkers } from '@/lib/blog/sanitize-content';

// a broken delimiter becomes a valid one
console.assert(
    normalizeGfmTables('| a | b |\n| : - - | - - : |\n| 1 | 2 |')
        .includes('| :--- | ---: |')
);

// the preamble and its trailing rule go
console.assert(
    stripMetaFields('**Meta Title:** X\n**Meta Description:** Y\n\n---\n\n## H')
        === '## H'
);

// a placeholder in a fence leaves no empty block
console.assert(!stripDiagramMarkers('```\n%%NODE_DIAGRAM_0%%\n```').includes('```'));
```

The cases that matter are the ones with surrounding context. A regex that works
on `| : - - |` alone can still eat the first line of the next paragraph.

## Checklist

- [ ] all four passes run, in that order, memoised on content
- [ ] `stripMetaFields` also removes the trailing horizontal rule
- [ ] `normalizeGfmTables` handles `| : - - |`, `| ---- |` and the single-line form
- [ ] `normalizeTableDelimiters` skips fenced blocks
- [ ] diagram markers are stripped even if diagrams are implemented
- [ ] `isAsciiTable` requires a border line, a box character and a data line
- [ ] `img` renders inside a `<span>`, never a `<div>`
- [ ] the hero image is not duplicated in the body
- [ ] empty paragraphs are dropped
- [ ] a rejected diagram is removed, not rendered as text
- [ ] the repair runs at render, not only at write
