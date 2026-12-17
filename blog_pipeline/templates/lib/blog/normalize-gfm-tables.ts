/**
 * Mirrors editor lib/gfmTableNormalize.ts:15 - normalize before remarkGfm.
 * Handles: ": - -" -> ":---", "- - :" -> "---:", "----" -> "---",
 * and collapsed single-line tables with "| |" row separators.
 */
export function normalizeGfmTables(md: string): string {
    const out = md
        .replace(/:\s*-\s*-/g, ':---')
        .replace(/-\s*-\s*:/g, '---:')
        .replace(/:\s*-\b/g, ':---')
        .replace(/\b-\s*:/g, '---:')
        .replace(/-{4,}/g, '---');

    const lines = out.split('\n');
    const res: string[] = [];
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
        } else if (l.trim().startsWith('|') && /:\s*-/.test(l)) {
            res.push(l.replace(/:\s*-\s*-/g, ':---'));
        } else res.push(l);
    }
    return res.join('\n');
}