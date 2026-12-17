import React, { useEffect, useRef } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

interface CalendarViewProps {
  currentMonth: Date | null;
  selectedDate: Date | null;
  onPrevMonth: () => void;
  onNextMonth: () => void;
  onDateSelect: (day: number) => void;
  onNextStep: () => void;
}

const CalendarView = ({
  currentMonth,
  selectedDate,
  onPrevMonth,
  onNextMonth,
  onDateSelect,
  onNextStep
}: CalendarViewProps) => {
  const nextButtonRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (selectedDate && nextButtonRef.current) {
      nextButtonRef.current.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [selectedDate]);

  if (!currentMonth) return null;

  const monthNames = ["January", "February", "March", "April", "May", "June",
    "July", "August", "September", "October", "November", "December"
  ];
  const daysOfWeek = ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN'];

  const formatSelectedDate = (date: Date) => {
    return date.toLocaleDateString('en-US', {
      weekday: 'long',
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    });
  };

  const getDaysInMonth = (date: Date) => {
    return new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate();
  };

  const getFirstDayOfMonth = (date: Date) => {
    const day = new Date(date.getFullYear(), date.getMonth(), 1).getDay();
    return day === 0 ? 6 : day - 1;
  };

  const renderDays = () => {
    const daysInMonth = getDaysInMonth(currentMonth);
    const firstDay = getFirstDayOfMonth(currentMonth);
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const days = [];
    for (let i = 0; i < firstDay; i++) {
      days.push(<div key={`empty-${i}`} className="h-11 min-h-[44px]"></div>);
    }

    for (let d = 1; d <= daysInMonth; d++) {
      const dateToCheck = new Date(currentMonth.getFullYear(), currentMonth.getMonth(), d);
      const isPast = dateToCheck < today;
      const isSelected = selectedDate && dateToCheck.toDateString() === selectedDate.toDateString();
      const isToday = dateToCheck.toDateString() === today.toDateString();

      days.push(
        <div key={d} className="h-11 min-h-[44px] flex items-center justify-center p-0.5">
          <button
            onClick={() => !isPast && onDateSelect(d)}
            disabled={isPast}
            aria-label={`${monthNames[currentMonth.getMonth()]} ${d}, ${currentMonth.getFullYear()}`}
            className={`relative flex items-center justify-center transition-all duration-200 min-w-[44px] min-h-[44px] w-11 h-11
              ${isSelected
                ? 'bg-gradient-to-br from-teal-500 to-teal-600 text-white font-bold shadow-md rounded-xl'
                : isPast
                  ? 'text-gray-300 line-through decoration-gray-300/60 cursor-not-allowed'
                  : isToday
                    ? 'bg-teal-500 text-white font-bold rounded-full shadow-sm hover:shadow-md hover:scale-105'
                    : 'text-gray-700 font-medium rounded-lg hover:bg-gray-50 hover:text-gray-900'
              }`}
          >
            <span className="relative z-10 leading-none">{d}</span>
          </button>
        </div>
      );
    }
    return days;
  };

  return (
    <div className="animate-in slide-in-from-left-8 duration-500">
      <div className="mb-6 md:mb-8 text-center">
        <div className="inline-flex items-center justify-center gap-1.5">
          <span className="text-[10px] font-semibold uppercase tracking-[0.15em] text-gray-400">Step 1</span>
          <span className="text-gray-300 mx-1">/</span>
          <span className="text-xs font-semibold text-gray-800">Pick a date</span>
        </div>
      </div>

      {selectedDate && (
        <div className="text-center mb-4 animate-in fade-in slide-in-from-bottom-2 duration-300">
          <span className="text-xs font-semibold text-teal-600 bg-teal-50 px-3 py-1.5 rounded-full">
            {formatSelectedDate(selectedDate)}
          </span>
        </div>
      )}

      <div className="bg-white shadow-sm border border-gray-100/60 rounded-xl p-4 md:p-6">
        <div className="flex items-center justify-between mb-5 md:mb-6">
          <button
            onClick={onPrevMonth}
            aria-label="Previous month"
            className="w-11 h-11 min-w-[44px] min-h-[44px] flex items-center justify-center text-gray-400 hover:text-gray-700 transition-colors rounded-xl hover:bg-gray-50 cursor-pointer"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>
          <span className="text-sm md:text-[15px] font-bold text-gray-800 tracking-tight">
            {monthNames[currentMonth.getMonth()]} {currentMonth.getFullYear()}
          </span>
          <button
            onClick={onNextMonth}
            aria-label="Next month"
            className="w-11 h-11 min-w-[44px] min-h-[44px] flex items-center justify-center text-gray-400 hover:text-gray-700 transition-colors rounded-xl hover:bg-gray-50 cursor-pointer"
          >
            <ChevronRight className="w-5 h-5" />
          </button>
        </div>

        <div className="grid grid-cols-7 gap-y-1 md:gap-y-2 gap-x-0 text-center">
          {daysOfWeek.map(day => (
            <div key={day} className="text-[9px] md:text-[10px] font-semibold text-gray-400 tracking-widest mb-1 md:mb-1.5">{day}</div>
          ))}
          {renderDays()}
        </div>
      </div>

      <div className="mt-6 md:mt-8 flex justify-center h-12 md:h-14" ref={nextButtonRef}>
        {selectedDate && (
          <button
            onClick={onNextStep}
            className="group relative overflow-hidden bg-gradient-to-r from-teal-500 to-teal-600 text-white px-10 md:px-14 py-3.5 min-h-[44px] rounded-xl font-bold text-sm md:text-[15px] shadow-lg hover:shadow-[0_8px_24px_rgba(20,184,166,0.4)] hover:-translate-y-1 transition-all animate-in fade-in slide-in-from-bottom-4 duration-300 flex items-center justify-center cursor-pointer"
          >
            <span className="relative z-10 flex items-center gap-2">
              Next Step
              <svg className="w-3.5 md:w-4 h-3.5 md:h-4 group-hover:translate-x-1 transition-transform" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M5 12h14m-7-7l7 7-7 7" /></svg>
            </span>
            <div className="absolute inset-0 bg-gradient-to-r from-white/0 via-white/20 to-white/0 translate-x-[-100%] group-hover:translate-x-[100%] transition-transform duration-700" />
          </button>
        )}
      </div>
    </div>
  );
};

export default CalendarView;
