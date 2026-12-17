const FENCE_RE = /^(`{3,}|~{3,})/;
const DELIMITER_CELL_RE = /^[:-\s]+$/;

/**
 * Normalize a single table delimiter cell like `: - -`, `- - -`, or `---`
 * into a canonical GFM alignment cell (`:---`, `---`, `---:`, `:---:`).
 * Returns the cell unchanged when it is not a valid alignment pattern.
 */
function normalizeDelimiterCell(cell: string): string {
    const compact = cell.replace(/\s+/g, '');
    if (!/^:?-+:?$/.test(compact)) return cell;
    const left = compact.startsWith(':') ? ':' : '';
    const right = compact.endsWith(':') ? ':' : '';
    return `${left}---${right}`;
}

/**
 * Return true when a trimmed line looks like a GFM table delimiter row
 * (every non-empty cell consists only of `:`, `-`, and whitespace, with at
 * least one dash present).
 */
function isDelimiterRow(line: string): boolean {
    const cells = line
        .split('|')
        .map((cell) => cell.trim())
        .filter((cell) => cell.length > 0);

    if (cells.length === 0) return false;
    return cells.every((cell) => DELIMITER_CELL_RE.test(cell) && cell.includes('-'));
}

/**
 * Normalize a potentially collapsed table row that contains `| |` separators
 * into separate rows.
 */
function expandCollapsedRow(line: string): string[] {
    // Split on `| |` boundaries (one or more pipes with optional whitespace)
    // but keep the leading/trailing pipes
    const parts = line
        .replace(/\|\s*(?:\|\s*)+(?=[^|\n])/g, '|\n| ')
        .split('\n');
    
    const rows: string[] = [];
    for (const part of parts) {
        const trimmed = part.trim();
        if (!trimmed) continue;
        if (/^\|\s*\|\s*$/.test(trimmed)) continue;
        const fixed = trimmed.startsWith('|') ? trimmed : `| ${trimmed}`;
        const fixed2 = fixed.endsWith('|') ? fixed : `${fixed} |`;
        rows.push(fixed2);
    }
    return rows;
}

/**
 * Repair GFM table delimiter rows that use spaces between dashes, e.g.
 * `| : - - | : - - |`, which remark-gfm rejects and would otherwise render as
 * a plain paragraph. Also expands collapsed single-line tables with `| |` row
 * separators. Fenced code block contents are left untouched.
 */
export function normalizeTableDelimiters(markdown: string): string {
    const lines = markdown.split('\n');
    const result: string[] = [];
    let fence = '';

    for (const line of lines) {
        const fenceMatch = FENCE_RE.exec(line.trim());
        if (fenceMatch) {
            const marker = fenceMatch[0].startsWith('~') ? '~' : '`';
            if (!fence || fence !== marker) {
                fence = fence ? '' : marker;
            }
        }

        if (fence) {
            result.push(line);
            continue;
        }

        // First, check if this line is a collapsed table (contains `| |` row separators)
        if (line.startsWith('|') && line.includes('| |') && line.length > 80) {
            const expanded = expandCollapsedRow(line);
            for (const expandedLine of expanded) {
                // Process each expanded line for delimiter normalization
                if (isDelimiterRow(expandedLine)) {
                    const cells = expandedLine
                        .split('|')
                        .map((cell) => cell.trim())
                        .filter((cell) => cell.length > 0)
                        .map(normalizeDelimiterCell);
                    result.push(`| ${cells.join(' | ')} |`);
                } else {
                    result.push(expandedLine);
                }
            }
            continue;
        }

        // Standard delimiter row normalization
        if (isDelimiterRow(line)) {
            const cells = line
                .split('|')
                .map((cell) => cell.trim())
                .filter((cell) => cell.length > 0)
                .map(normalizeDelimiterCell);
            result.push(`| ${cells.join(' | ')} |`);
            continue;
        }

        result.push(line);
    }

    return result.join('\n');
}