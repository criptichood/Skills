import React from 'react';
import { SLOT_GRID, LUNCH_LABEL, selectableSlots, toDateKey } from '@/lib/booking/slots';
import { timezoneOptions } from '@/utils/timezones';

interface TimeSlotSelectorProps {
  selectedTime: string | null;
  onTimeSelect: (time: string) => void;
  onBack: () => void;
  onNext: () => void;
  timezone: string;
  setTimezone: (tz: string) => void;
  selectedDate: Date | null;
  bookedSlots: string[];
  isLoadingSlots: boolean;
}

const TimeSlotSelector = ({
  selectedTime,
  onTimeSelect,
  onBack,
  onNext,
  timezone,
  setTimezone,
  selectedDate,
  bookedSlots,
  isLoadingSlots
}: TimeSlotSelectorProps) => {
  // The grid, the "already passed" rule and the "already booked" rule all live
  // in lib/booking/slots.ts, so the server rejects exactly what the UI hides.
  const timeSlots = selectedDate
    ? selectableSlots(toDateKey(selectedDate), timezone, bookedSlots)
    : [...SLOT_GRID];

  // Offsets are computed now, not baked into the option list. Eastern is UTC-4
  // in July and UTC-5 in January, and a hardcoded label is wrong for one of them.
  const zones = timezoneOptions();

  return (
    <div className="h-full flex flex-col animate-in slide-in-from-right-8 duration-500">
      <div className="flex items-center justify-between mb-6">
        <button
          onClick={onBack}
          aria-label="Back to calendar date selection"
          className="flex items-center text-gray-400 hover:text-[#0a192f] transition-colors font-bold text-xs md:text-sm group min-h-[44px] px-2 py-1 cursor-pointer"
        >
          <svg className="w-4 h-4 mr-2 group-hover:-translate-x-1 transition-transform" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M15 19l-7-7 7-7" /></svg>
          Calendar
        </button>
        <div className="inline-flex items-center justify-center gap-1.5">
          <span className="text-[10px] font-semibold uppercase tracking-[0.15em] text-gray-400">Step 2</span>
          <span className="text-gray-300 mx-1">/</span>
          <span className="text-xs font-semibold text-gray-800">Choose a time</span>
        </div>
      </div>

      {selectedDate && (
        <div className="text-center mb-4 animate-in fade-in slide-in-from-bottom-2 duration-300">
          <span className="text-xs font-semibold text-teal-600 bg-teal-50 px-3 py-1.5 rounded-full">
            {selectedDate.toLocaleDateString('en-US', {
              weekday: 'long',
              year: 'numeric',
              month: 'long',
              day: 'numeric',
            })}
          </span>
        </div>
      )}

      <div className="mb-4 md:mb-6 relative">
        <label htmlFor="booking-timezone" className="text-[9px] md:text-[10px] font-semibold text-gray-500 uppercase tracking-widest mb-1 md:mb-1.5 block">Timezone</label>
        <select
          id="booking-timezone"
          value={timezone}
          onChange={(e) => setTimezone(e.target.value)}
          className="w-full pl-3 md:pl-4 pr-8 md:pr-10 py-2.5 md:py-3 bg-white border border-gray-200 rounded-xl text-xs md:text-sm font-semibold text-[#0a192f] appearance-none focus:outline-none focus:ring-2 focus:ring-teal-500/20 shadow-sm cursor-pointer hover:border-teal-400 transition-colors"
        >
          {zones.map((tz) => (
            <option key={tz.value} value={tz.value}>
              {tz.label}
            </option>
          ))}
        </select>
        <div className="absolute right-3 md:right-4 bottom-2.5 md:bottom-3.5 pointer-events-none text-gray-400">
          <svg className="w-3.5 md:w-4 h-3.5 md:h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 9l-7 7-7-7" /></svg>
        </div>
      </div>

      <div className="text-[10px] text-gray-400 font-medium mb-2 px-1">{LUNCH_LABEL}</div>

      {isLoadingSlots ? (
        <div className="flex items-center justify-center py-12">
          <div className="w-5 h-5 border-2 border-teal-500/30 border-t-teal-500 rounded-full animate-spin" />
        </div>
      ) : (
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 md:gap-4 overflow-y-auto max-h-[260px] md:max-h-[320px] pr-1 md:pr-2 custom-scrollbar">
        {timeSlots.length === 0 ? (
          <div className="col-span-full text-center py-8 text-gray-400 text-sm font-medium">
            No available slots for this date.
          </div>
        ) : (
        timeSlots.map((time) => {
          return (
            <button
              key={time}
              onClick={() => onTimeSelect(time)}
              aria-pressed={selectedTime === time}
              className={`min-h-[44px] py-3 px-2 md:px-4 rounded-xl border font-bold text-xs md:text-sm transition-all flex items-center justify-center cursor-pointer ${
                selectedTime === time
                  ? 'bg-[#0a192f] text-white border-[#0a192f] shadow-md transform scale-[1.02]'
                  : 'border-gray-200 text-gray-600 hover:border-teal-400 hover:text-teal-600 hover:bg-teal-50/30'
              }`}
            >
              {time}
            </button>
          );
        })
        )}
      </div>
      )}

      <div className="mt-auto pt-4 md:pt-8 border-t border-gray-100 flex items-center justify-between">
        <button
          onClick={onBack}
          aria-label="Back to calendar date selection"
          className="flex items-center gap-1.5 px-6 md:px-8 py-3 min-h-[44px] rounded-xl font-bold text-xs md:text-sm bg-gray-900 text-white shadow-md hover:shadow-lg hover:-translate-y-0.5 active:scale-95 transition-all cursor-pointer"
        >
          <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M15 19l-7-7 7-7" /></svg>
          Back
        </button>
        <button
          onClick={onNext}
          disabled={!selectedTime}
          className={`px-6 md:px-8 py-3 min-h-[44px] rounded-xl font-bold text-xs md:text-sm transition-all active:scale-95 flex items-center justify-center ${selectedTime
            ? 'bg-gradient-to-r from-teal-500 to-teal-600 text-white shadow-lg hover:shadow-[0_8px_20px_rgba(20,184,166,0.35)] hover:-translate-y-0.5 cursor-pointer'
            : 'bg-gray-100 text-gray-400 cursor-not-allowed shadow-none'
            }`}
        >
          Next Step
        </button>
      </div>
    </div>
  );
};

export default TimeSlotSelector;
