import React from 'react';
import { CheckCircle2, Heart, Sparkles, ArrowRight, Home } from 'lucide-react';

interface SubmissionSuccessViewProps {
  onReturnHome: () => void;
}

export const SubmissionSuccessView: React.FC<SubmissionSuccessViewProps> = ({ onReturnHome }) => {
  return (
    <div className="max-w-2xl mx-auto px-4 py-16 text-center">
      <div className="bg-white rounded-3xl shadow-2xl p-8 sm:p-12 border border-emerald-100 space-y-6">
        
        <div className="w-20 h-20 bg-emerald-100 text-emerald-700 rounded-full flex items-center justify-center mx-auto shadow-inner">
          <CheckCircle2 className="w-10 h-10" />
        </div>

        <div className="space-y-2">
          <span className="text-xs bg-amber-100 text-amber-800 font-bold px-3 py-1 rounded-full uppercase tracking-wider">
            Successfully Submitted
          </span>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-emerald-950">
            Your Greeting Has Been Delivered!
          </h1>
          <p className="text-sm sm:text-base text-gray-600 max-w-md mx-auto pt-2">
            Thank you for making someone's PMC’26 experience more memorable. Your thoughtful greeting has been safely recorded and submitted to the Media Department inbox.
          </p>
        </div>

        <div className="p-4 bg-emerald-50 rounded-2xl border border-emerald-100 text-xs text-emerald-800">
          <p className="font-semibold mb-1">Important Note Regarding Your Access Code:</p>
          <p>Your access code has now been permanently redeemed and cannot be used again. Each code is strictly single-use.</p>
        </div>

        <div className="pt-4 flex flex-col sm:flex-row justify-center gap-4">
          <button
            onClick={onReturnHome}
            className="inline-flex items-center justify-center space-x-2 bg-emerald-800 hover:bg-emerald-900 text-white font-bold px-8 py-3.5 rounded-xl shadow-lg transition-all text-sm"
          >
            <Home className="w-4 h-4" />
            <span>Return to PMC’26 Homepage</span>
          </button>
        </div>

      </div>
    </div>
  );
};
