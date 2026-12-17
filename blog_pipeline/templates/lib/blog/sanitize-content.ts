const META_FIELD_RE = /^[*_]{0,3}\s*Meta\s+(?:Title|Description|Keywords|Author|Canonical\s*URL)\s*:\s*/i;

/**
 * Remove the SEO preamble an LLM puts at the top of a generated article.
 *
 * A prompt that asks for "an article with meta title and description" reliably
 * produces this:
 *
 *     **Meta Title:** How AI Receptionists Beat Voicemail
 *     **Meta Description:** Missed calls cost businesses...
 *
 *     ---
 *
 *     ## The Cost of a Missed Call
 *
 * The metadata belongs in the `meta_description` column, which the publish API
 * already has. Left in the body it renders as bold paragraphs at the top of the
 * page, and it is the single most common defect in AI-generated content.
 *
 * Strip it at render time rather than at write time, because posts already in
 * the database have it and a migration that rewrites article bodies is a much
 * bigger risk than a regex on the way out.
 *
 * The trailing rule is removed too: the model puts a `---` under the metadata
 * block, and once the metadata lines are gone that rule is a horizontal line
 * with nothing above it.
 */
export function stripMetaFields(markdown: string): string {
    const lines = markdown.split('\n');
    const filtered = lines.filter((line) => !META_FIELD_RE.test(line.trim()));
    const joined = filtered.join('\n');

    return joined
        .replace(/^(?:\s*(?:---+|\*{3,}|_{3,})\s*[\n\r]+)+/, '')
        .replace(/^[\s\n\r]+/, '');
}

const PLACEHOLDER_RE = /%%(?:NODE|FLOW)_DIAGRAM_\d+%%/g;

/**
 * Remove diagram markers that have no renderer behind them.
 *
 * The publishing pipeline in the project this came from lets the model emit
 * `[NODE_DIAGRAM: {"nodes": [...], "edges": [...]}]`, which a parser turns into
 * a placeholder and a React Flow component renders. If you do not ship that
 * component, the markers reach the page as literal text and a post ends with a
 * paragraph reading `%%NODE_DIAGRAM_0%%`.
 *
 * This is the safety net, not the feature. Keep it even if you do implement the
 * diagrams: it catches the malformed JSON that the parser refuses to accept.
 *
 * The node-diagram form is assumed to be on its own line. If a model emits one
 * inside a sentence, the whole line goes, which is the right trade: a missing
 * sentence beats a page full of JSON.
 */
export function stripDiagramMarkers(markdown: string): string {
    return markdown
        .split('\n')
        .filter((line) => !line.includes('[NODE_DIAGRAM:'))
        .join('\n')
        .replace(PLACEHOLDER_RE, '')
        // A fenced block that contained nothing but a placeholder is now empty.
        .replace(/^```[^\n]*\n\s*\n```$/gm, '')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
}
