import { getClientIp, hashClientIp } from '@/lib/security/origin';
import { consume } from '@/lib/security/rate-limit';
import { scanForMaliciousPatterns } from '@/utils/sanitize';

export interface SubmissionGuardResult {
    allowed: boolean;
    ipHash: string;
    clientIp: string;
    error?: string;
    status?: number;
}

interface GuardOptions {
    route: string;
    burstLimit?: number; // Max requests within burst window
    burstWindowMs?: number; // Burst window (e.g. 20s)
    sustainedLimit?: number; // Max requests within sustained window
    sustainedWindowMs?: number; // Sustained window (e.g. 10m)
}

const DEFAULT_OPTIONS: GuardOptions = {
    route: 'generic',
    burstLimit: 5,
    burstWindowMs: 20_000, // 20 seconds
    sustainedLimit: 30,
    sustainedWindowMs: 600_000, // 10 minutes
};

/**
 * Intelligent submission guard for public lead capture and booking routes.
 *
 * Designed specifically for ad conversion traffic:
 * 1. Non-blocking for real users: Never locks out office/corporate NAT networks
 * 2. Catches automated rapid burst attacks (spambots, denial-of-wallet loops)
 * 3. Scans for injection / malicious exploits without leaking internal server state
 */
export function checkSubmissionGuard(
    request: Request,
    payloadStrings: string[],
    customOptions?: Partial<GuardOptions>
): SubmissionGuardResult {
    const options = { ...DEFAULT_OPTIONS, ...customOptions };
    const clientIp = getClientIp(request);
    const ipHash = hashClientIp(clientIp);

    // 1. Scan payload strings for malicious injection signatures
    for (const text of payloadStrings) {
        if (!text) continue;
        const scan = scanForMaliciousPatterns(text);
        if (scan.isSuspicious) {
            console.warn(
                `[SECURITY_ALERT] Malicious intent detected on route [${options.route}] from IP hash [${ipHash}]. Pattern matched: ${scan.pattern}`
            );
            return {
                allowed: false,
                ipHash,
                clientIp,
                error: 'Submission contains invalid or prohibited characters.',
                status: 400,
            };
        }
    }

    // 2. Burst rate limit check (catches instant rapid bot succession)
    const burstKey = `burst:${options.route}:${ipHash}`;
    const burstResult = consume(burstKey, options.burstLimit!, options.burstWindowMs!);
    if (!burstResult.allowed) {
        console.warn(
            `[SECURITY_RATE_LIMIT] Burst limit exceeded on route [${options.route}] by IP hash [${ipHash}]. Retry after ${burstResult.retryAfterSeconds}s.`
        );
        return {
            allowed: false,
            ipHash,
            clientIp,
            error: 'Too many requests. Please wait a moment before trying again.',
            status: 429,
        };
    }

    // 3. Sustained rate limit check (allows shared office NAT, blocks automated scrapers)
    const sustainedKey = `sustained:${options.route}:${ipHash}`;
    const sustainedResult = consume(sustainedKey, options.sustainedLimit!, options.sustainedWindowMs!);
    if (!sustainedResult.allowed) {
        console.warn(
            `[SECURITY_RATE_LIMIT] Sustained limit exceeded on route [${options.route}] by IP hash [${ipHash}].`
        );
        return {
            allowed: false,
            ipHash,
            clientIp,
            error: 'Submission rate limit reached for this session. Please try again later.',
            status: 429,
        };
    }

    return {
        allowed: true,
        ipHash,
        clientIp,
    };
}
