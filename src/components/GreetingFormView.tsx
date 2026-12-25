import React, { useState } from 'react';
import { Heart, Sparkles, ArrowRight, ArrowLeft, Send, CheckCircle2 } from 'lucide-react';

interface GreetingFormViewProps {
  sessionData: {
    sessionToken: string;
    accessCodeId: string;
    customerName: string;
    package?: { id: string; name: string; description: string } | null;
    maxMessageLength?: number;
  };
  onPreview: (formData: {
    senderName: string;
    recipientName: string;
    senderGroup: string;
    recipientGroup: string;
    greetingMessage: string;
  }) => void;
  onCancel: () => void;
}

export const GreetingFormView: React.FC<GreetingFormViewProps> = ({ sessionData, onPreview, onCancel }) => {
  const [senderName, setSenderName] = useState(sessionData.customerName || '');
  const [recipientName, setRecipientName] = useState('');
  const [senderGroup, setSenderGroup] = useState('');
  const [recipientGroup, setRecipientGroup] = useState('');
  const [greetingMessage, setGreetingMessage] = useState('');
  const [error, setError] = useState<string | null>(null);

  const MAX_CHARS = sessionData.maxMessageLength || 500;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!senderName.trim() || !recipientName.trim() || !greetingMessage.trim()) {
      setError('Please fill in sender name, recipient name, and your greeting message.');
      return;
    }

    if (greetingMessage.length > MAX_CHARS) {
      setError(`Greeting message exceeds maximum length of ${MAX_CHARS} characters.`);
      return;
    }

    setError(null);
    onPreview({
      senderName,
      recipientName,
      senderGroup,
      recipientGroup,
      greetingMessage,
    });
  };

  return (
    <div className="max-w-3xl mx-auto px-4 py-12">
      <div className="bg-white rounded-2xl shadow-xl border border-emerald-100 overflow-hidden">
        
        {/* Header */}
        <div className="bg-gradient-to-r from-emerald-900 to-emerald-950 text-white p-6 sm:p-8">
          <button 
            onClick={onCancel}
            className="inline-flex items-center space-x-1.5 text-xs text-emerald-300 hover:text-white mb-4 transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Return Home</span>
          </button>
          <div className="flex items-center space-x-3">
            <div className="w-12 h-12 rounded-2xl bg-amber-500/20 border border-amber-400/40 flex items-center justify-center text-amber-300 shrink-0">
              <Sparkles className="w-6 h-6" />
            </div>
            <div>
              <h1 className="text-xl sm:text-2xl font-bold">Create Your PMC’26 Greeting</h1>
              <p className="text-sm text-emerald-300">
                {sessionData.package?.name ? (
                  <>
                    Card Style: <span className="text-amber-300 font-semibold">{sessionData.package.name}</span>
                  </>
                ) : (
                  'PMC’26 Digital Greetings'
                )}
              </p>
            </div>
          </div>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="p-6 sm:p-8 space-y-6">
          
          {error && (
            <div className="p-4 bg-red-50 border border-red-200 rounded-xl text-red-700 text-sm">
              {error}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
            {/* Sender Name */}
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-gray-700 mb-2">
                Your Full Name (Sender) <span className="text-red-500">*</span>
              </label>
              <input
                type="text"
                value={senderName}
                onChange={(e) => setSenderName(e.target.value)}
                placeholder="e.g. Ibrahim Abdullahi"
                className="w-full px-4 py-3 rounded-xl border border-gray-300 focus:ring-2 focus:ring-emerald-600 focus:border-emerald-600 text-sm"
                required
              />
            </div>

            {/* Sender Group / Camp Unit */}
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-gray-700 mb-2">
                Your Camp Group / Halakah (Optional)
              </label>
              <input
                type="text"
                value={senderGroup}
                onChange={(e) => setSenderGroup(e.target.value)}
                placeholder="e.g. Group A / Abuja Delegation"
                className="w-full px-4 py-3 rounded-xl border border-gray-300 focus:ring-2 focus:ring-emerald-600 focus:border-emerald-600 text-sm"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
            {/* Recipient Name */}
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-gray-700 mb-2">
                Recipient's Full Name <span className="text-red-500">*</span>
              </label>
              <input
                type="text"
                value={recipientName}
                onChange={(e) => setRecipientName(e.target.value)}
                placeholder="e.g. Maryam Oumar"
                className="w-full px-4 py-3 rounded-xl border border-gray-300 focus:ring-2 focus:ring-emerald-600 focus:border-emerald-600 text-sm"
                required
              />
            </div>

            {/* Recipient Group */}
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-gray-700 mb-2">
                Recipient's Camp Group / Unit (Optional)
              </label>
              <input
                type="text"
                value={recipientGroup}
                onChange={(e) => setRecipientGroup(e.target.value)}
                placeholder="e.g. Junior Campers / Kano State"
                className="w-full px-4 py-3 rounded-xl border border-gray-300 focus:ring-2 focus:ring-emerald-600 focus:border-emerald-600 text-sm"
              />
            </div>
          </div>

          {/* Greeting Message */}
          <div>
            <div className="flex justify-between items-center mb-2">
              <label className="block text-xs font-semibold uppercase tracking-wider text-gray-700">
                Your Greeting Message <span className="text-red-500">*</span>
              </label>
              <span className={`text-xs font-medium ${greetingMessage.length > MAX_CHARS ? 'text-red-600 font-bold' : 'text-gray-500'}`}>
                {greetingMessage.length} / {MAX_CHARS} characters
              </span>
            </div>
            <textarea
              rows={5}
              value={greetingMessage}
              onChange={(e) => setGreetingMessage(e.target.value)}
              placeholder="Write your thoughtful greeting, prayer, or encouraging message for PMC'26..."
              className="w-full px-4 py-3 rounded-xl border border-gray-300 focus:ring-2 focus:ring-emerald-600 focus:border-emerald-600 text-sm leading-relaxed"
              required
            />
            <p className="mt-1.5 text-xs text-gray-500">
              Keep your message warm, inspiring, and aligned with Islamic camping values.
            </p>
          </div>

          <div className="pt-4 border-t border-gray-100 flex justify-end space-x-4">
            <button
              type="button"
              onClick={onCancel}
              className="px-6 py-3 border border-gray-300 text-gray-700 font-semibold rounded-xl hover:bg-gray-50 transition-colors text-sm"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="inline-flex items-center space-x-2 bg-emerald-800 hover:bg-emerald-900 text-white font-bold px-8 py-3 rounded-xl shadow-lg transition-all transform hover:scale-105 text-sm"
            >
              <span>Preview Greeting</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>

        </form>

      </div>
    </div>
  );
};
