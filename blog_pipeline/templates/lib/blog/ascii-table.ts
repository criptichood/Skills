const BORDER_CHARS = new Set([
    '-', '=', '─', '═', '│', '║',
    '┌', '┐', '└', '┘', '├', '┤', '┬', '┴', '┼',
    '╔', '╗', '╚', '╝', '╠', '╣', '╦', '╩', '╬',
    '+',
]);

const BOX_CHAR_RE = /[─═│║┌┐└┘├┤┬┴┼╔╗╚╝╠╣╦╩╬+]/;

function isBorderLine(line: string): boolean {
    const trimmed = line.trim();
    if (!trimmed) return false;
    for (const ch of trimmed) {
        if (ch !== ' ' && ch !== '\t' && !BORDER_CHARS.has(ch)) return false;
    }
    return true;
}

export function isAsciiTable(source: string): boolean {
    const lines = source.split('\n');

    // 1. First non-empty line must be a horizontal border/separator line
    const firstContent = lines.find((l) => l.trim().length > 0);
    if (!firstContent || !isBorderLine(firstContent)) return false;

    // 2. At least one line must contain a box-drawing character or '+'
    if (!lines.some((l) => BOX_CHAR_RE.test(l))) return false;

    // 3. At least one data line exists (non-empty and not a border)
    const hasData = lines.some((l) => l.trim().length > 0 && !isBorderLine(l));
    return hasData;
}

export interface ParsedAsciiTable {
    header: string[];
    rows: string[][];
}

export function parseAsciiTable(source: string): ParsedAsciiTable | null {
    if (!isAsciiTable(source)) return null;

    const dataLines = source
        .split('\n')
        .map((l) => l.trim())
        .filter((l) => l.length > 0 && !isBorderLine(l));

    if (dataLines.length === 0) return null;

    const rows = dataLines.map((line) => {
        // Replace box-drawing vertical borders with pipes before splitting
        const cells = line
            .replace(/[│║]/g, '|')
            .split('|')
            .map((cell) => cell.trim());

        // Drop empty leading/trailing cells (the outer borders)
        if (cells.length > 1 && cells[0] === '') cells.shift();
        if (cells.length > 1 && cells[cells.length - 1] === '') cells.pop();

        // Strip leftover dashes from cell edges
        return cells.map((c) => c.replace(/^[-─═]+/, '').replace(/[-─═]+$/, '').trim());
    });

    // Normalize every row to the same column count (pad missing cells)
    const colCount = Math.max(...rows.map((r) => r.length));
    const normalized = rows.map((r) => {
        const padded = r.slice();
        while (padded.length < colCount) padded.push('');
        return padded;
    });

    // First data row is the header, the rest are body rows
    const [header, ...body] = normalized;
    if (!header) return null;

    return { header, rows: body };
}
