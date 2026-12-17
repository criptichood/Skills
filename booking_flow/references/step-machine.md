# The step machine

Four views, one state value, and one transition that goes backwards.

```
            onDateSelect              onNextStep            onSubmit
  calendar  ----------->  calendar -> time  -----> details --------> success
      ^                       |                       |
      |                       |  onBack               | onBack
      +-----------------------+-----------------------+

  details --409--> time        (refreshed slots, cleared selection)
  success --reset--> calendar  (everything cleared)
```

`view` lives in `useBooking`, not in `Booking.tsx`. That is deliberate: the
submit handler is what triggers the backward transition, and it already lives in
the hook. Splitting them means the component has to guess why the hook changed
the view.

## The state

```ts
export type BookingView = 'calendar' | 'time' | 'details' | 'success';
```

Four values, no `idle`, no `error`. Errors are a separate string, because a
failed submit does not leave the details view.

| State | Cleared when |
| --- | --- |
| `currentMonth` | never, except on reset |
| `selectedDate` | month change, reset |
| `selectedTime` | date change, reset, 409 |
| `bookedSlots` | date change, refetch |
| `submissionError` | any input change, reset, new submit |

## Month navigation clears the selection

```ts
const handlePrevMonth = () => {
    if (!currentMonth) return;
    setCurrentMonth(new Date(currentMonth.getFullYear(), currentMonth.getMonth() - 1, 1));
    setSelectedDate(null);
    setSelectedTime(null);
};
```

Always day `1` when navigating. `new Date(2026, 0, 31)` followed by a month
forward is 3 March, not 28 February, and the calendar then shows the wrong month
entirely.

Clearing the date on navigation is not optional. Without it, the visitor sees a
selected day in a month they are no longer looking at, and the Next button is
live with a date that is not on screen.

## The date comparison

```ts
const newDate = new Date(currentMonth.getFullYear(), currentMonth.getMonth(), day);
const today = new Date();
today.setHours(0, 0, 0, 0);
if (newDate >= today) { /* accept */ }
```

Both sides are local midnight, so the comparison is a date comparison, not a
time comparison. Comparing a date at midnight against `new Date()` directly makes
today look like it is in the past from 00:00:01 onwards, which disables the
current day for the whole day.

This is browser local time, not the booking timezone. That is correct here: the
calendar grid is the visitor's calendar. The booking timezone applies to the
slots, and `isPastSlot` handles that.

## The 409 path

The one transition worth getting right:

```ts
if (response.status === 409) {
    await loadSlots(dateKey);
    setSelectedTime(null);
    setView('time');
    setSubmissionError('That time was just taken. Please choose another slot.');
    return;
}
```

Three things in that block, all load-bearing:

1. **Refetch before showing the list.** Otherwise the taken slot is still
   rendered, the visitor picks it again, and the loop repeats.
2. **Clear `selectedTime`.** A stale selection keeps the Next button enabled on a
   slot that no longer exists.
3. **`return` inside the `try`.** The `finally` still runs, so `isSubmitting`
   resets and the form is not stuck on "Processing...".

The alternative, showing the error on the details step, leaves the visitor with
no way forward except reloading the page.

## Reset

```ts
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
```

Spread the constants. Assigning the shared object means a later `setFormData`
that mutates in place would corrupt the module constant for every subsequent
booking on the page.

Re-detect the timezone on reset. The visitor may have travelled, or changed the
selector and then wanted to start over.

## Hydration

`currentMonth` and `timezone` both start as fixed values and are set in an
effect:

```ts
const [currentMonth, setCurrentMonth] = useState<Date | null>(null);
const [timezone, setTimezone] = useState<string>('America/New_York');

useEffect(() => {
    const detected = detectTimezone();
    if (detected) setTimezone(detected);
    setCurrentMonth(new Date());
}, []);
```

`new Date()` during render gives the server one value and the client another, and
React reports a hydration mismatch on every visit that crosses a second
boundary. `null` renders nothing, the effect fills it in, and the first paint
matches.

This is the one place `react-hooks/set-state-in-effect` is worth silencing. It is
initialisation from a browser-only source, not derived state.

## What is not in this flow

- **No slot holds.** A slot is not reserved while the visitor fills the form. It
  is claimed at submit, and the loser gets a 409. Holds need a server-side
  expiry, a background cleanup and a "your hold expires in 4:32" timer, and for a
  single booking page the 409 path is cheaper and honest.
- **No cancellations.** Add a signed link with a token, and remember the partial
  unique index frees the slot when `status` becomes `cancelled`.
- **No admin view.** The dashboard reads `booking_requests` directly, filtered by
  the admin/manager JWT role.
