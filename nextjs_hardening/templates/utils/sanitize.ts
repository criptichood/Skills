/**
 * Input sanitization and security utilities.
 * Prevents HTML/XSS injection into emails or rendered DOM,
 * and detects malicious exploit patterns.
 */

const HTML_ESCAPE_MAP: Record<string, string> = {
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#x27;',
    '/': '&#x2F;',
    '`': '&#x60;',
};

/**
 * Escapes characters that have special meaning in HTML to prevent XSS / HTML injection.
 */
export function escapeHtml(str: string | null | undefined): string {
    if (!str) return '';
    return String(str).replace(/[&<>"'`/]/g, (match) => HTML_ESCAPE_MAP[match] || match);
}

/**
 * Strips dangerous null bytes and trims whitespace.
 */
export function sanitizeString(str: string | null | undefined): string {
    if (!str) return '';
    return String(str).replace(/\0/g, '').trim();
}

/**
 * Common high-risk malicious patterns for injection attacks:
 * - Script tags & event handlers
 * - SQL injection keywords & comments
 * - Command injection tokens
 * - CRLF header injection
 */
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
    /(\r|\n)(bcc:|cc:|to:|content-type:)/i, // Header injection
];

export interface MaliciousScanResult {
    isSuspicious: boolean;
    pattern?: string;
}

/**
 * Scans input text for known injection signatures.
 */
export function scanForMaliciousPatterns(text: string): MaliciousScanResult {
    if (!text) return { isSuspicious: false };

    for (const pattern of MALICIOUS_PATTERNS) {
        if (pattern.test(text)) {
            return {
                isSuspicious: true,
                pattern: pattern.source,
            };
        }
    }

    return { isSuspicious: false };
}
