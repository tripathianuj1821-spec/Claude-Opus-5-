import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { PERSONA_PRESETS, type PersonaConfig } from '../types';

interface PersonaModalProps {
  open: boolean;
  persona: PersonaConfig;
  onClose: () => void;
  onSave: (persona: PersonaConfig) => void;
}

export function PersonaModal({ open, persona, onClose, onSave }: PersonaModalProps) {
  const [name, setName] = useState(persona.name);
  const [systemPrompt, setSystemPrompt] = useState(persona.systemPrompt);
  const [selectedPresetId, setSelectedPresetId] = useState(persona.id);

  useEffect(() => {
    if (open) {
      setName(persona.name);
      setSystemPrompt(persona.systemPrompt);
      setSelectedPresetId(persona.id);
    }
  }, [open, persona]);

  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, onClose]);

  if (!open) return null;

  const handleSelectPreset = (preset: PersonaConfig) => {
    setSelectedPresetId(preset.id);
    setName(preset.name);
    setSystemPrompt(preset.systemPrompt);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSave({
      id: selectedPresetId,
      name: name.trim() || 'Custom Persona',
      systemPrompt: systemPrompt.trim(),
    });
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-black/55 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <form
        role="dialog"
        aria-modal="true"
        aria-labelledby="persona-modal-title"
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
        className="animate-modal-in w-full max-w-[600px] max-h-[90vh] flex flex-col rounded-2xl border border-[#E4E2DB] dark:border-[#32312E] bg-[#F9F9F8] dark:bg-[#1C1C1A] shadow-2xl overflow-hidden"
      >
        <div className="flex items-start justify-between gap-4 px-6 py-4 border-b border-[#E4E2DB] dark:border-[#2C2B28]">
          <div>
            <h2
              id="persona-modal-title"
              className="text-[18px] font-semibold tracking-tight text-[#1A1918] dark:text-[#F4F1EB]"
            >
              Agent Persona &amp; System Prompt
            </h2>
            <p className="mt-0.5 text-[13px] text-[#66625A] dark:text-[#98938A]">
              Shape tone, formatting, and domain focus for every conversation.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close persona editor"
            className="p-2 rounded-lg text-[#66625A] dark:text-[#9A958C] hover:text-[#1A1918] dark:hover:text-[#F4F1EB] hover:bg-[#ECEAE3] dark:hover:bg-[#292825] transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
          <div>
            <span className="block text-[12px] font-semibold text-[#4F4B45] dark:text-[#BDB8AE] mb-2">
              Presets
            </span>
            <div className="grid grid-cols-2 gap-2">
              {PERSONA_PRESETS.map((preset) => {
                const active = selectedPresetId === preset.id && systemPrompt === preset.systemPrompt;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => handleSelectPreset(preset)}
                    className={`px-3.5 py-2.5 rounded-xl border text-left text-[13px] font-medium transition-colors cursor-pointer ${
                      active
                        ? 'border-[#A84A2C] dark:border-[#D47B5B] bg-[#FAF3F0] dark:bg-[#2B201C] text-[#1A1918] dark:text-[#F4F1EB]'
                        : 'border-[#E4E2DB] dark:border-[#302F2B] bg-[#FFFFFF] dark:bg-[#232220] text-[#4A4741] dark:text-[#C5C0B6] hover:border-[#CBC7BD] dark:hover:border-[#43413C]'
                    }`}
                  >
                    {preset.name}
                  </button>
                );
              })}
            </div>
          </div>

          <label className="block">
            <span className="block text-[12px] font-semibold text-[#4F4B45] dark:text-[#BDB8AE] mb-1.5">
              Persona name
            </span>
            <input
              type="text"
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                setSelectedPresetId('custom');
              }}
              placeholder="e.g. Architecture Reviewer"
              className="w-full px-3.5 py-2.5 rounded-xl border border-[#DCD9D0] dark:border-[#383631] bg-[#FFFFFF] dark:bg-[#232220] text-[14px] text-[#1A1918] dark:text-[#F2EFE9] outline-none focus:border-[#A84A2C] dark:focus:border-[#D47B5B]"
            />
          </label>

          <label className="block">
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-[12px] font-semibold text-[#4F4B45] dark:text-[#BDB8AE]">
                System prompt
              </span>
              <span className="font-mono text-[11.5px] text-[#78736B] dark:text-[#868178] tabular-nums">
                {systemPrompt.length} chars
              </span>
            </div>
            <textarea
              rows={7}
              value={systemPrompt}
              onChange={(e) => {
                setSystemPrompt(e.target.value);
                setSelectedPresetId('custom');
              }}
              placeholder="Describe how the assistant should respond, reason, and format output…"
              className="w-full px-3.5 py-3 rounded-xl border border-[#DCD9D0] dark:border-[#383631] bg-[#FFFFFF] dark:bg-[#232220] text-[13.5px] leading-[1.6] text-[#1A1918] dark:text-[#F2EFE9] outline-none focus:border-[#A84A2C] dark:focus:border-[#D47B5B] resize-y"
            />
          </label>
        </div>

        <div className="flex items-center justify-between gap-3 px-6 py-3.5 border-t border-[#E4E2DB] dark:border-[#2C2B28] bg-[#F2F1EC]/70 dark:bg-[#161614]">
          <button
            type="button"
            onClick={() => handleSelectPreset(PERSONA_PRESETS[0])}
            className="text-[12.5px] font-medium text-[#66625A] dark:text-[#98938A] hover:text-[#1A1918] dark:hover:text-[#F2EFE9] cursor-pointer"
          >
            Reset default
          </button>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-1.5 rounded-lg text-[13px] font-medium text-[#5F5B54] dark:text-[#B8B3AA] hover:bg-[#ECEAE3] dark:hover:bg-[#2C2B28] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-4 py-1.5 rounded-lg text-[13px] font-medium bg-[#A84A2C] hover:bg-[#8F3D23] dark:bg-[#D47B5B] dark:hover:bg-[#E18D6F] text-white dark:text-[#191918] transition-colors cursor-pointer"
            >
              Save persona
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
