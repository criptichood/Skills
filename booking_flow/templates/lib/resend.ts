import { Resend } from 'resend';

/**
 * A missing key must not break the build, so there is a placeholder. Sending
 * fails at runtime with a clear error from Resend instead, which is handled in
 * the routes that call it.
 */
export const resend = new Resend(process.env.RESEND_API_KEY || 're_missing_key');
