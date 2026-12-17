import React, { useState, useEffect, useCallback } from 'react';
import { validateEmail } from '@/utils/validators';
import { formatPhoneNumber } from '@/utils/formatters';
import { useSpamProtection } from '@/hooks/useSpamProtection';
import { detectTimezone } from '@/utils/timezones';
import { toDateKey } from '@/lib/booking/slots';

export type BookingView = 'calendar' | 'time' | 'details' | 'success';

const LIMITS = {
  NAME: 50,
  EMAIL: 100,
  NOTES: 1000,
  PHONE_DIGITS: 10,
};

const EMPTY_FORM = {
  firstName: '',
  lastName: '',
  email: '',
  phone: '',
  company: '',
  notes: '',
};

const EMPTY_ERRORS = {
  firstName: '',
  lastName: '',
  email: '',
  phone: '',
  company: '',
  notes: '',
};

export const useBooking = () => {
  const [currentMonth, setCurrentMonth] = useState<Date | null>(null);
  const [selectedDate, setSelectedDate] = useState<Date | null>(null);
  const [selectedTime, setSelectedTime] = useState<string | null>(null);
  const [view, setView] = useState<BookingView>('calendar');
  const [timezone, setTimezone] = useState<string>('America/New_York');

  const [formData, setFormData] = useState(EMPTY_FORM);
  const [errors, setErrors] = useState(EMPTY_ERRORS);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submissionError, setSubmissionError] = useState('');
  const [bookedSlots, setBookedSlots] = useState<string[]>([]);
  const [isLoadingSlots, setIsLoadingSlots] = useState(false);

  // Cosmetic only. It stops a double click, and it is trivially bypassed by
  // clearing localStorage. The real limit is per email in the API route.
  const { checkIsBlocked, recordSubmission } = useSpamProtection('booking_request', {
    timeoutMinutes: 5,
  });

  useEffect(() => {
    const detected = detectTimezone();
    if (detected) {
      // The zone comes from the browser, so it cannot be read during render
      // without breaking hydration.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setTimezone(detected);
    }
    setCurrentMonth(new Date());
  }, []);

  const loadSlots = useCallback(async (dateKey: string) => {
    setIsLoadingSlots(true);
    try {
      const response = await fetch(`/api/booking/availability?date=${dateKey}`, {
        cache: 'no-store',
      });
      const data = await response.json().catch(() => ({}));
      setBookedSlots(Array.isArray(data.bookedSlots) ? data.bookedSlots : []);
    } catch {
      // A failed availability check must not block the form. The unique index
      // in the database is what actually prevents a double booking.
      setBookedSlots([]);
    } finally {
      setIsLoadingSlots(false);
    }
  }, []);

  useEffect(() => {
    if (!selectedDate) {
      // Resetting when the selection clears, not derived state.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setBookedSlots([]);
      return;
    }
    void loadSlots(toDateKey(selectedDate));
  }, [selectedDate, loadSlots]);

  const handlePrevMonth = () => {
    if (!currentMonth) return;
    setCurrentMonth(new Date(currentMonth.getFullYear(), currentMonth.getMonth() - 1, 1));
    setSelectedDate(null);
    setSelectedTime(null);
  };

  const handleNextMonth = () => {
    if (!currentMonth) return;
    setCurrentMonth(new Date(currentMonth.getFullYear(), currentMonth.getMonth() + 1, 1));
    setSelectedDate(null);
    setSelectedTime(null);
  };

  const handleDateSelect = (day: number) => {
    if (!currentMonth) return;
    const newDate = new Date(currentMonth.getFullYear(), currentMonth.getMonth(), day);
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    if (newDate >= today) {
      setSelectedDate(newDate);
      if (!selectedDate || newDate.getTime() !== selectedDate.getTime()) {
        setSelectedTime(null);
      }
    }
  };

  const handleInputChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      const { name, value } = e.target;
      let newValue = value;

      if (name === 'firstName' || name === 'lastName') {
        if (value.length > LIMITS.NAME) return;
        if (value && !/^[a-zA-Z\s\-'.]*$/.test(value)) return;
      }

      if (name === 'email' && value.length > LIMITS.EMAIL) return;
      if (name === 'company' && value.length > 100) return;
      if (name === 'notes' && value.length > LIMITS.NOTES) return;

      if (name === 'phone') {
        const digits = value.replace(/\D/g, '').slice(0, LIMITS.PHONE_DIGITS);
        newValue = formatPhoneNumber(digits);
      }

      setFormData((prev) => ({ ...prev, [name]: newValue }));

      if (errors[name as keyof typeof errors]) {
        setErrors((prev) => ({ ...prev, [name]: '' }));
      }
    },
    [errors]
  );

  const handleConfirmBooking = async () => {
    if (!selectedDate || !selectedTime) {
      setSubmissionError('Pick a date and a time before submitting.');
      setView('calendar');
      return;
    }

    const newErrors = { ...EMPTY_ERRORS };
    let hasError = false;

    if (!formData.firstName.trim()) {
      newErrors.firstName = 'First name is required';
      hasError = true;
    }
    if (!formData.lastName.trim()) {
      newErrors.lastName = 'Last name is required';
      hasError = true;
    }
    if (!formData.email.trim() || !validateEmail(formData.email)) {
      newErrors.email = 'Valid email is required';
      hasError = true;
    }

    const phoneDigits = formData.phone.replace(/\D/g, '');
    if (phoneDigits.length !== LIMITS.PHONE_DIGITS) {
      newErrors.phone = 'Valid 10-digit phone number is required';
      hasError = true;
    }

    if (hasError) {
      setErrors(newErrors);
      return;
    }

    if (checkIsBlocked()) {
      setSubmissionError('You have made a booking request recently. Please wait a few minutes.');
      return;
    }

    const dateKey = toDateKey(selectedDate);
    setIsSubmitting(true);
    setSubmissionError('');

    try {
      // One request. The route owns the database write, the rate limit and both
      // emails. The browser never inserts a row itself.
      const response = await fetch('/api/booking', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          date: dateKey,
          time: selectedTime,
          first_name: formData.firstName,
          last_name: formData.lastName,
          company: formData.company,
          email: formData.email,
          phone: formData.phone,
          notes: formData.notes,
          timezone,
        }),
      });

      // Someone else took the slot between the availability fetch and this
      // request. Send the visitor back to a refreshed slot list rather than
      // failing on the details step with no way forward.
      if (response.status === 409) {
        await loadSlots(dateKey);
        setSelectedTime(null);
        setView('time');
        setSubmissionError('That time was just taken. Please choose another slot.');
        return;
      }

      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        throw new Error(
          typeof data.error === 'string' ? data.error : 'Failed to request booking. Please try again.'
        );
      }

      recordSubmission();
      setView('success');
      // Analytics hook point: the original fired a Meta Pixel Schedule event
      // here. Call your own tracker instead of importing one into the hook.
    } catch (error: unknown) {
      console.error('Booking error:', error);
      const message =
        error instanceof Error ? error.message : 'Failed to request booking. Please try again.';
      setSubmissionError(message);
    } finally {
      setIsSubmitting(false);
    }
  };

  const resetBooking = () => {
    setView('calendar');
    setSelectedDate(null);
    setSelectedTime(null);
    setFormData({ ...EMPTY_FORM });
    setErrors({ ...EMPTY_ERRORS });
    setSubmissionError('');
    const detected = detectTimezone();
    if (detected) setTimezone(detected);
  };

  return {
    currentMonth,
    selectedDate,
    selectedTime,
    view,
    formData,
    errors,
    isSubmitting,
    submissionError,
    timezone,
    setTimezone,
    handlePrevMonth,
    handleNextMonth,
    handleDateSelect,
    setSelectedTime,
    setView,
    handleInputChange,
    handleConfirmBooking,
    resetBooking,
    bookedSlots,
    isLoadingSlots,
  };
};
