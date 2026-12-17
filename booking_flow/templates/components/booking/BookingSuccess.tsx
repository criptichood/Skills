import React, { useMemo } from 'react';
import { formatDate } from '@/utils/formatters';
import { buildGoogleCalendarUrl } from '@/lib/booking/calendar-link';
import { toDateKey } from '@/lib/booking/slots';
import { formatTimezoneLabel } from '@/utils/timezones';
import { Check, Calendar, Clock, Mail, ExternalLink, RotateCcw } from 'lucide-react';

interface BookingSuccessProps {
    email: string;
    date: Date | null;
    time: string | null;
    timezone: string;
    onReset: () => void;
}

const BookingSuccess = ({ email, date, time, timezone, onReset }: BookingSuccessProps) => {
    // Same builder as the confirmation email, so the button here and the button
    // in the inbox create an event at the same hour in the same zone.
    const gCalUrl = useMemo(() => {
        if (!date || !time) return '';
        return buildGoogleCalendarUrl({
            dateKey: toDateKey(date),
            slot: time,
            timeZone: timezone,
            title: 'Discovery call',
            details: 'Booking confirmed from the website.',
        });
    }, [date, time, timezone]);

    return (
        <div className="w-full max-w-xl mx-auto py-8 md:py-12 px-4 sm:px-6 flex flex-col items-center text-center animate-in fade-in slide-in-from-bottom-6 duration-500">
            <div className="relative mb-6">
                <div className="w-20 h-20 md:w-24 md:h-24 bg-gradient-to-tr from-teal-500 to-emerald-400 rounded-full flex items-center justify-center shadow-md">
                    <Check className="w-10 h-10 md:w-12 md:h-12 text-white" strokeWidth={3} />
                </div>
                <div className="absolute -inset-2 bg-teal-400/20 rounded-full animate-ping pointer-events-none" style={{ animationDuration: '2s' }} />
            </div>

            <div className="space-y-2 mb-8">
                <span className="inline-block text-[11px] font-bold uppercase tracking-widest text-teal-700 bg-teal-50 border border-teal-200/60 px-3.5 py-1 rounded-full mb-2">
                    Consultation Scheduled
                </span>
                <h3 className="text-2xl sm:text-3xl md:text-4xl font-bold text-[#0a192f] tracking-tight">
                    You&apos;re on the Calendar!
                </h3>
                <p className="text-gray-600 text-sm sm:text-base max-w-md mx-auto font-medium leading-relaxed">
                    We have reserved your slot and sent a meeting confirmation directly to your inbox.
                </p>
            </div>

            <div className="w-full bg-gray-50/90 border border-gray-200/80 rounded-2xl p-5 md:p-6 mb-8 text-left shadow-sm space-y-3.5">
                <div className="flex items-center gap-3.5 text-sm sm:text-base text-[#0a192f]">
                    <div className="w-9 h-9 rounded-xl bg-teal-100/70 border border-teal-200/80 flex items-center justify-center shrink-0 text-teal-700">
                        <Calendar className="w-4 h-4 md:w-5 md:h-5" />
                    </div>
                    <div>
                        <div className="text-[10px] font-bold uppercase tracking-wider text-gray-500">Scheduled Date</div>
                        <div className="font-bold text-[#0a192f]">{date ? formatDate(date) : 'Confirmed Date'}</div>
                    </div>
                </div>

                <div className="flex items-center gap-3.5 text-sm sm:text-base text-[#0a192f]">
                    <div className="w-9 h-9 rounded-xl bg-teal-100/70 border border-teal-200/80 flex items-center justify-center shrink-0 text-teal-700">
                        <Clock className="w-4 h-4 md:w-5 md:h-5" />
                    </div>
                    <div>
                        <div className="text-[10px] font-bold uppercase tracking-wider text-gray-500">Time Slot</div>
                        <div className="font-bold text-[#0a192f]">{time || 'Confirmed Time'} (45 mins)</div>
                        <div className="text-[11px] text-gray-500 font-medium">{formatTimezoneLabel(timezone)}</div>
                    </div>
                </div>

                <div className="flex items-center gap-3.5 text-sm sm:text-base text-[#0a192f]">
                    <div className="w-9 h-9 rounded-xl bg-teal-100/70 border border-teal-200/80 flex items-center justify-center shrink-0 text-teal-700">
                        <Mail className="w-4 h-4 md:w-5 md:h-5" />
                    </div>
                    <div className="min-w-0 flex-1">
                        <div className="text-[10px] font-bold uppercase tracking-wider text-gray-500">Confirmation Sent To</div>
                        <div className="font-bold text-[#0a192f] truncate">{email}</div>
                    </div>
                </div>
            </div>

            <div className="w-full flex flex-col sm:flex-row items-center justify-center gap-3">
                {gCalUrl && (
                    <a
                        href={gCalUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="w-full sm:w-auto inline-flex items-center justify-center gap-2 bg-[#0a192f] hover:bg-teal-700 text-white px-6 py-3.5 rounded-xl font-bold text-xs sm:text-sm shadow-md hover:shadow-lg transition-all active:scale-[0.98]"
                    >
                        <span>Add to Google Calendar</span>
                        <ExternalLink className="w-4 h-4 text-teal-400" />
                    </a>
                )}
                <button
                    type="button"
                    onClick={onReset}
                    className="w-full sm:w-auto inline-flex items-center justify-center gap-2 bg-white hover:bg-gray-100 text-gray-700 border border-gray-200 px-6 py-3.5 rounded-xl font-bold text-xs sm:text-sm shadow-sm transition-all active:scale-[0.98]"
                >
                    <RotateCcw className="w-4 h-4 text-gray-500" />
                    <span>Book Another Consultation</span>
                </button>
            </div>
        </div>
    );
};

export default BookingSuccess;
