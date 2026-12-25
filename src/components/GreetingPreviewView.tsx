import React, { useState } from 'react';
import { Heart, Sparkles, Send, ArrowLeft, ShieldCheck, Loader2 } from 'lucide-react';

interface GreetingPreviewViewProps {
  sessionData: {
    sessionToken: string;
    accessCodeId: string;
    customerName: string;
    package?: { id: string; name: string; description: string } | null;
  };
  greetingData: {
    senderName: string;
    recipientName: string;
    senderGroup: string;
    recipientGroup: string;
    greetingMessage: string;
  };
  onBack: () => void;
  onSuccess: () => void;
}

export const GreetingPreviewView: React.FC<GreetingPreviewViewProps> = ({ sessionData, greetingData, onBack, onSuccess }) => {
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleFinalSubmit = async () => {
    setSubmitting(true);
    setError(null);

    try {
      const res = await fetch('/api/public/submit-greeting', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionToken: sessionData.sessionToken,
          accessCodeId: sessionData.accessCodeId,
          senderName: greetingData.senderName,
          recipientName: greetingData.recipientName,
          greetingMessage: greetingData.greetingMessage,
          senderGroup: greetingData.senderGroup,
          recipientGroup: greetingData.recipientGroup,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to submit greeting');
      }

      onSuccess();
    } catch (err: any) {
      setError(err.message || 'An error occurred during submission.');
      setSubmitting(false);
    }
  };

  return (
    <div className="max-w-3xl mx-auto px-4 py-12">
      <div className="space-y-6">
        
        {/* Top bar */}
        <div className="flex items-center justify-between">
          <button
            onClick={onBack}
            disabled={submitting}
            className="inline-flex items-center space-x-1.5 text-xs font-semibold text-emerald-800 hover:text-emerald-950 transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Edit Greeting Details</span>
          </button>
          <span className="text-xs bg-amber-100 text-amber-800 font-semibold px-3 py-1 rounded-full border border-amber-300">
            Step 2 of 2: Preview & Confirm
          </span>
        </div>

        {error && (
          <div className="p-4 bg-red-50 border border-red-200 rounded-xl text-red-700 text-sm">
            {error}
          </div>
        )}

        {/* Digital Greeting Card Preview Box */}
        <div className="bg-gradient-to-br from-emerald-900 via-emerald-950 to-gray-900 text-white rounded-3xl p-8 sm:p-12 shadow-2xl border-4 border-amber-400 relative overflow-hidden">
          
          {/* Decorative background Islamic geometry / glow */}
          <div className="absolute top-0 right-0 w-64 h-64 bg-amber-500/10 rounded-full blur-3xl pointer-events-none"></div>
          <div className="absolute bottom-0 left-0 w-64 h-64 bg-emerald-500/10 rounded-full blur-3xl pointer-events-none"></div>

          <div className="relative z-10 space-y-8">
            
            {/* Header branding */}
            <div className="flex items-center justify-between border-b border-emerald-800/60 pb-6">
              <div className="flex items-center space-x-3">
                <div className="w-12 h-12 rounded-full bg-white p-1 shadow flex items-center justify-center border-2 border-amber-400 overflow-hidden">
                  <img 
                    src="/assets/aistudio/WhatsApp_Image_2026-12-25_at_8.06.15_PM_da02ac78.jpeg" 
                    alt="PMC Logo" 
                    className="w-full h-full object-cover rounded-full"
                  />
                </div>
                <div>
                  <h2 className="text-amber-300 font-bold tracking-wider text-sm sm:text-base">PMC’26 DIGITAL GREETING CARD</h2>
                  <p className="text-xs text-emerald-300">PMC’26 Digital Greetings</p>
                </div>
              </div>
              <div className="hidden sm:flex items-center space-x-1.5 bg-emerald-800/60 border border-emerald-700 px-3 py-1.5 rounded-full text-xs text-amber-200">
                <Sparkles className="w-3.5 h-3.5" />
                <span>Verified Official Greeting</span>
              </div>
            </div>

            {/* Recipient to / from */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 bg-emerald-900/40 border border-emerald-700/50 p-5 rounded-2xl backdrop-blur-sm">
              <div>
                <span className="block text-xs font-semibold text-emerald-300 uppercase tracking-wider mb-1">To (Recipient):</span>
                <span className="text-lg font-bold text-white">{greetingData.recipientName}</span>
                {greetingData.recipientGroup && <span className="block text-xs text-amber-300">{greetingData.recipientGroup}</span>}
              </div>
              <div>
                <span className="block text-xs font-semibold text-emerald-300 uppercase tracking-wider mb-1">From (Sender):</span>
                <span className="text-lg font-bold text-white">{greetingData.senderName}</span>
                {greetingData.senderGroup && <span className="block text-xs text-amber-300">{greetingData.senderGroup}</span>}
              </div>
            </div>

            {/* Message Body */}
            <div className="bg-white/5 border border-white/10 p-6 sm:p-8 rounded-2xl relative">
              <span className="absolute -top-3 left-6 bg-amber-500 text-emerald-950 text-xs font-extrabold px-3 py-0.5 rounded-full uppercase tracking-wider">
                Personal Message
              </span>
              <p className="text-emerald-100 text-base sm:text-lg leading-relaxed whitespace-pre-wrap font-serif italic pt-2">
                "{greetingData.greetingMessage}"
              </p>
            </div>

            {/* Footer stamp */}
            <div className="flex flex-col sm:flex-row items-center justify-between pt-4 border-t border-emerald-800/60 text-xs text-emerald-300 space-y-2 sm:space-y-0">
              <span>PMC’26 Digital Greetings</span>
              <span className="text-amber-300 font-medium">May PMC’26 be a blessed and memorable experience!</span>
            </div>

          </div>
        </div>

        {/* Confirmation Action Box */}
        <div className="bg-amber-50 border border-amber-200 p-6 rounded-2xl flex flex-col sm:flex-row items-center justify-between gap-4">
          <div>
            <h4 className="font-bold text-amber-900 text-sm">Ready to Submit Your Greeting?</h4>
            <p className="text-xs text-amber-700">Please note: Each access code can only be used once. Once submitted, your greeting will be delivered to the PMC’26 Media Department inbox.</p>
          </div>
          <button
            onClick={handleFinalSubmit}
            disabled={submitting}
            className="w-full sm:w-auto inline-flex items-center justify-center space-x-2 bg-gradient-to-r from-emerald-800 to-emerald-950 hover:from-emerald-900 hover:to-black text-amber-300 font-bold px-8 py-3.5 rounded-xl shadow-xl transition-all transform hover:scale-105 shrink-0 disabled:opacity-50 text-sm"
          >
            {submitting ? (
              <>
                <Loader2 className="w-5 h-5 animate-spin" />
                <span>Submitting Greeting...</span>
              </>
            ) : (
              <>
                <Send className="w-5 h-5" />
                <span>Submit Greeting Now</span>
              </>
            )}
          </button>
        </div>

      </div>
    </div>
  );
};
