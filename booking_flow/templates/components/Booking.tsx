"use client";
import React, { useState } from 'react';
import { useBooking } from '@/hooks/useBooking';
import CalendarView from '@/components/booking/CalendarView';
import TimeSlotSelector from '@/components/booking/TimeSlotSelector';
import BookingForm from '@/components/booking/BookingForm';
import BookingSuccess from '@/components/booking/BookingSuccess';
import { MEETING_MINUTES } from '@/lib/booking/slots';

/**
 * The section that owns the four step views.
 *
 * The step itself lives in useBooking as `view`, not here, because submitting
 * the details step can move the visitor backwards: a 409 from the API sends them
 * back to the slot picker with a refreshed list. Keeping that transition next to
 * the request that causes it is what stops the two from disagreeing.
 */

const NEXT_STEPS = [
  {
    title: 'Pick a time',
    body: `Choose a ${MEETING_MINUTES} minute slot in your own timezone. Past slots and taken slots are filtered out before you see them.`,
  },
  {
    title: 'Tell us about the work',
    body: 'A short form, then one request. The booking is stored and confirmed by email in the same call, so there is no half-finished state to retry.',
  },
  {
    title: 'Get the calendar invite',
    body: 'The confirmation email and the success screen both carry a calendar link built in the timezone you picked.',
  },
];

const Booking = () => {
  const [hasStarted, setHasStarted] = useState(false);

  const {
    currentMonth,
    selectedDate,
    selectedTime,
    view,
    formData,
    errors,
    handlePrevMonth,
    handleNextMonth,
    handleDateSelect,
    setSelectedTime,
    setView,
    handleInputChange,
    handleConfirmBooking,
    resetBooking,
    isSubmitting,
    submissionError,
    timezone,
    setTimezone,
    bookedSlots,
    isLoadingSlots,
  } = useBooking();

  return (
    <section className="py-16 md:py-24 px-6 md:px-12">
      <div className="max-w-4xl mx-auto">
        <div className="mb-8 md:mb-12 text-center">
          <div className="inline-flex items-center space-x-2 bg-teal-50 px-3.5 py-1.5 rounded-full border border-teal-100 mb-4">
            <span className="text-xs font-semibold uppercase tracking-[0.18em] text-teal-800">
              Book a call
            </span>
          </div>
          <h2 className="text-3xl sm:text-4xl md:text-5xl font-bold text-[#0a192f] tracking-tight mb-3 md:mb-4">
            Pick a time that works for you
          </h2>
          <p className="text-gray-600 text-base md:text-lg font-medium max-w-2xl mx-auto">
            A {MEETING_MINUTES} minute call. Choose your timezone, pick a slot, and the
            confirmation lands in your inbox before you close the tab.
          </p>
        </div>

        <div id="booking" className="scroll-mt-24 relative">
          <div className="absolute -inset-px bg-gradient-to-br from-teal-400/15 via-teal-300/5 to-emerald-400/15 rounded-2xl" />
          <div className="relative bg-white/80 backdrop-blur-xl rounded-2xl shadow-sm border border-gray-100/80 overflow-hidden">
            <div className="absolute top-0 left-8 right-8 h-0.5 bg-gradient-to-r from-transparent via-teal-400/30 to-transparent rounded-full" />
            <div className="p-4 md:p-12">
              {view === 'calendar' && (
                <CalendarView
                  currentMonth={currentMonth}
                  selectedDate={selectedDate}
                  onPrevMonth={handlePrevMonth}
                  onNextMonth={handleNextMonth}
                  onDateSelect={(day) => {
                    setHasStarted(true);
                    handleDateSelect(day);
                  }}
                  onNextStep={() => setView('time')}
                />
              )}
              {view === 'time' && (
                <TimeSlotSelector
                  selectedTime={selectedTime}
                  onTimeSelect={setSelectedTime}
                  onBack={() => setView('calendar')}
                  onNext={() => setView('details')}
                  timezone={timezone}
                  setTimezone={setTimezone}
                  selectedDate={selectedDate}
                  bookedSlots={bookedSlots}
                  isLoadingSlots={isLoadingSlots}
                />
              )}
              {view === 'details' && (
                <BookingForm
                  formData={formData}
                  errors={errors}
                  onChange={handleInputChange}
                  onSubmit={handleConfirmBooking}
                  onBack={() => setView('time')}
                  isSubmitting={isSubmitting}
                  errorMessage={submissionError}
                />
              )}
              {view === 'success' && (
                <BookingSuccess
                  email={formData.email}
                  date={selectedDate}
                  time={selectedTime}
                  timezone={timezone}
                  onReset={() => {
                    setHasStarted(false);
                    resetBooking();
                  }}
                />
              )}
            </div>
          </div>
        </div>

        {!hasStarted && (
          <div className="mt-10 md:mt-12 bg-white/90 backdrop-blur-sm rounded-2xl p-6 md:p-8 border border-gray-100 shadow-sm">
            <div className="text-center md:text-left mb-6">
              <span className="text-[10px] font-bold uppercase tracking-wider text-teal-600">
                How it works
              </span>
              <h3 className="text-lg md:text-xl font-bold text-[#0a192f] mt-1">
                Three steps, no back and forth
              </h3>
            </div>
            <div className="grid sm:grid-cols-3 gap-6">
              {NEXT_STEPS.map((step, index) => (
                <div key={step.title} className="space-y-2">
                  <div className="w-8 h-8 rounded-lg bg-teal-50 text-teal-700 flex items-center justify-center font-bold text-xs">
                    {String(index + 1).padStart(2, '0')}
                  </div>
                  <h4 className="text-sm font-bold text-[#0a192f]">{step.title}</h4>
                  <p className="text-xs text-gray-600 font-medium leading-relaxed">{step.body}</p>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </section>
  );
};

export default Booking;
