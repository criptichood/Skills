import React from 'react';
import { ArrowLeft } from 'lucide-react';

interface BookingFormData {
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  company: string;
  notes: string;
}

interface BookingFormErrors {
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  company: string;
  notes: string;
}

interface BookingFormProps {
  formData: BookingFormData;
  errors: BookingFormErrors;
  onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => void;
  onSubmit: () => void;
  onBack: () => void;
  isSubmitting?: boolean;
  errorMessage?: string;
}

const BookingForm = ({
  formData,
  errors,
  onChange,
  onSubmit,
  onBack,
  isSubmitting = false,
  errorMessage = ''
}: BookingFormProps) => {
  return (
    <div className="h-full flex flex-col animate-in slide-in-from-right-8 duration-500">
      <div className="flex flex-col md:flex-row md:items-center md:justify-between mb-6 md:mb-8 gap-1 md:gap-0">
        <button
          onClick={onBack}
          disabled={isSubmitting}
          aria-label="Back to time selection"
          className="flex items-center text-gray-400 hover:text-[#0a192f] transition-colors font-bold text-xs md:text-sm group disabled:opacity-50 order-1 min-h-[44px] px-2 py-1 cursor-pointer"
        >
          <ArrowLeft className="w-3.5 md:w-4 h-3.5 md:h-4 mr-1.5 md:mr-2 group-hover:-translate-x-1 transition-transform" />
          Times
        </button>
        <div className="inline-flex items-center justify-center gap-1.5 order-2">
          <span className="text-[10px] font-semibold uppercase tracking-[0.15em] text-gray-400">Step 3</span>
          <span className="text-gray-300 mx-1">/</span>
          <span className="text-xs font-semibold text-gray-800">Your details</span>
        </div>
      </div>

      <div className="space-y-6 max-w-md mx-auto w-full">
        <div className="grid grid-cols-2 gap-3 md:gap-4">
          <div className="space-y-1 md:space-y-1.5">
            <label htmlFor="booking-first-name" className="text-[10px] md:text-[11px] font-semibold text-gray-500 uppercase tracking-widest ml-1">First Name <span className="text-teal-500">*</span></label>
            <input
              id="booking-first-name"
              type="text"
              name="firstName"
              required
              value={formData.firstName}
              onChange={onChange}
              disabled={isSubmitting}
              placeholder="First name"
              className={`w-full px-3 md:px-5 py-2.5 md:py-3.5 bg-gray-50 border-0 ring-1 rounded-xl text-xs md:text-sm font-semibold text-[#0a192f] placeholder:text-gray-400 focus:outline-none focus:ring-2 transition-all ${errors.firstName ? 'ring-red-400 focus:ring-red-200' : 'ring-gray-200 focus:ring-teal-500/20'} disabled:opacity-70`}
            />
            {errors.firstName && <p className="text-[10px] text-red-500 font-bold ml-1">{errors.firstName}</p>}
          </div>
          <div className="space-y-1 md:space-y-1.5">
            <label htmlFor="booking-last-name" className="text-[10px] md:text-[11px] font-semibold text-gray-500 uppercase tracking-widest ml-1">Last Name <span className="text-teal-500">*</span></label>
            <input
              id="booking-last-name"
              type="text"
              name="lastName"
              required
              value={formData.lastName}
              onChange={onChange}
              disabled={isSubmitting}
              placeholder="Last name"
              className={`w-full px-3 md:px-5 py-2.5 md:py-3.5 bg-gray-50 border-0 ring-1 rounded-xl text-xs md:text-sm font-semibold text-[#0a192f] placeholder:text-gray-400 focus:outline-none focus:ring-2 transition-all ${errors.lastName ? 'ring-red-400 focus:ring-red-200' : 'ring-gray-200 focus:ring-teal-500/20'} disabled:opacity-70`}
            />
            {errors.lastName && <p className="text-[10px] text-red-500 font-bold ml-1">{errors.lastName}</p>}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 md:gap-4">
          <div className="space-y-1 md:space-y-1.5">
            <label htmlFor="booking-email" className="text-[10px] md:text-[11px] font-semibold text-gray-500 uppercase tracking-widest ml-1">Email <span className="text-teal-500">*</span></label>
            <input
              id="booking-email"
              type="email"
              name="email"
              required
              value={formData.email}
              onChange={onChange}
              disabled={isSubmitting}
              placeholder="name@company.com"
              className={`w-full px-3 md:px-5 py-2.5 md:py-3.5 bg-gray-50 border-0 ring-1 rounded-xl text-xs md:text-sm font-semibold text-[#0a192f] placeholder:text-gray-400 focus:outline-none focus:ring-2 transition-all ${errors.email ? 'ring-red-400 focus:ring-red-200' : 'ring-gray-200 focus:ring-teal-500/20'} disabled:opacity-70`}
            />
            {errors.email && <p className="text-[10px] text-red-500 font-bold ml-1">{errors.email}</p>}
          </div>

          <div className="space-y-1 md:space-y-1.5">
            <label htmlFor="booking-phone" className="text-[10px] md:text-[11px] font-semibold text-gray-500 uppercase tracking-widest ml-1">Phone <span className="text-teal-500">*</span></label>
            <input
              id="booking-phone"
              type="tel"
              name="phone"
              required
              value={formData.phone}
              onChange={onChange}
              disabled={isSubmitting}
              placeholder="(555) 000-0000"
              className={`w-full px-3 md:px-5 py-2.5 md:py-3.5 bg-gray-50 border-0 ring-1 rounded-xl text-xs md:text-sm font-semibold text-[#0a192f] placeholder:text-gray-400 focus:outline-none focus:ring-2 transition-all ${errors.phone ? 'ring-red-400 focus:ring-red-200' : 'ring-gray-200 focus:ring-teal-500/20'} disabled:opacity-70`}
            />
            {errors.phone && <p className="text-[10px] text-red-500 font-bold ml-1">{errors.phone}</p>}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 md:gap-4">
          <div className="space-y-1 md:space-y-1.5">
            <label htmlFor="booking-company" className="text-[10px] md:text-[11px] font-semibold text-gray-500 uppercase tracking-widest ml-1">Company (Optional)</label>
            <input
              id="booking-company"
              type="text"
              name="company"
              value={formData.company}
              onChange={onChange}
              disabled={isSubmitting}
              placeholder="Company name"
              className={`w-full px-3 md:px-5 py-2.5 md:py-3.5 bg-gray-50 border-0 ring-1 rounded-xl text-xs md:text-sm font-semibold text-[#0a192f] placeholder:text-gray-400 focus:outline-none focus:ring-2 transition-all ring-gray-200 focus:ring-teal-500/20 disabled:opacity-70`}
            />
          </div>

          <div className="space-y-1 md:space-y-1.5">
            <div className="flex justify-between items-center ml-1">
              <label htmlFor="booking-notes" className="text-[10px] md:text-[11px] font-semibold text-gray-500 uppercase tracking-widest">Notes (Optional)</label>
              <span className="text-[10px] text-gray-400 font-medium">{formData.notes.length}/1000</span>
            </div>
            <textarea
              id="booking-notes"
              name="notes"
              value={formData.notes}
              onChange={onChange}
              disabled={isSubmitting}
              placeholder="Any specific workflows or requirements?"
              rows={1}
              className={`w-full px-3 md:px-5 py-2.5 md:py-3.5 bg-gray-50 border-0 ring-1 rounded-xl text-xs md:text-sm font-semibold text-[#0a192f] placeholder:text-gray-400 focus:outline-none focus:ring-2 transition-all ring-gray-200 focus:ring-teal-500/20 disabled:opacity-70 resize-none min-h-[44px] md:min-h-[50px] overflow-y-auto`}
            />
          </div>
        </div>
      </div>

      <div className="mt-6 md:mt-10 border-t border-gray-100 pt-4 md:pt-8 flex items-center justify-between">
        <button
          onClick={onBack}
          disabled={isSubmitting}
          aria-label="Back to time selection"
          className="flex items-center gap-1.5 px-6 md:px-8 py-3 min-h-[44px] rounded-xl font-bold text-xs md:text-sm bg-gray-900 text-white shadow-md hover:shadow-lg hover:-translate-y-0.5 active:scale-95 transition-all disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:translate-y-0 cursor-pointer"
        >
          <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M15 19l-7-7 7-7" /></svg>
          Back
        </button>
        <button
          onClick={onSubmit}
          disabled={isSubmitting}
          className="bg-gradient-to-r from-teal-500 to-teal-600 text-white px-10 py-3.5 min-h-[44px] rounded-xl font-bold text-xs md:text-sm hover:shadow-[0_8px_20px_rgba(20,184,166,0.35)] hover:-translate-y-0.5 active:scale-95 transition-all disabled:opacity-70 disabled:cursor-not-allowed flex items-center justify-center gap-2 cursor-pointer"
        >
          {isSubmitting ? (
            <>
              <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin"></div>
              <span>Processing...</span>
            </>
          ) : (
            <span>Confirm Booking</span>
          )}
        </button>
      </div>
      {errorMessage && (
        <p className="text-red-500 text-sm font-semibold mt-3 animate-in fade-in text-center">{errorMessage}</p>
      )}
    </div>
  );
};

export default BookingForm;