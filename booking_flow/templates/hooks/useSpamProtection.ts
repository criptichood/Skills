import { useState, useCallback } from 'react';

interface SpamProtectionOptions {
    timeoutMinutes?: number;
    maxSubmissions?: number; // Optional: max submissions per timeframe
}

export const useSpamProtection = (key: string, options: SpamProtectionOptions = {}) => {
    const { timeoutMinutes = 5 } = options;
    const [isBlocked, setIsBlocked] = useState(false);

    const checkIsBlocked = useCallback(() => {
        if (typeof window === 'undefined') return false;

        const lastSubmission = localStorage.getItem(`last_submission_${key}`);
        if (lastSubmission) {
            const lastTime = parseInt(lastSubmission, 10);
            const now = Date.now();
            const diffMinutes = (now - lastTime) / (1000 * 60);

            if (diffMinutes < timeoutMinutes) {
                setIsBlocked(true);
                return true;
            }
        }

        setIsBlocked(false);
        return false;
    }, [key, timeoutMinutes]);

    const recordSubmission = useCallback(() => {
        if (typeof window === 'undefined') return;
        localStorage.setItem(`last_submission_${key}`, Date.now().toString());
        setIsBlocked(true);
    }, [key]);

    return { isBlocked, checkIsBlocked, recordSubmission };
};
