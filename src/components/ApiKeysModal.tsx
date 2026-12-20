import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Clock,
  Download,
  Eye,
  EyeOff,
  GripVertical,
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
  X,
  XCircle,
  Zap,
} from 'lucide-react';
import {
  DISPLAY_BRAND_OPTIONS,
  MODEL_SLOT_PRESETS,
  PROVIDER_DEFAULTS,
  type ApiKeyConfig,
  type DisplayBrand,
  type KeyStatus,
  type ModelSlotId,
  type ProviderType,
} from '../types';
import { detectProviderFromKey } from '../utils/autoDetect';
import { testKeyConnection } from '../utils/chatClient';
import {
  formatCooldownRemaining,
  getEffectiveKeyStatus,
  markKeyActive,
  markKeyError,
  markKeyExhausted,
  maskApiKey,
  moveKeyPriority,
  normalizePriorities,
  resetAllCooldowns,
  resetKeyCooldown,
} from '../utils/failover';
import { exportKeysJson } from '../utils/storage';

interface ApiKeysModalProps {
  open: boolean;
  initialSlot?: ModelSlotId | null;
  keys: ApiKeyConfig[];
  displayBrand: DisplayBrand;
  onChangeDisplayBrand: (brand: DisplayBrand) => void;
  onClose: () => void;
  onChangeKeys: (next: ApiKeyConfig[] | ((prev: ApiKeyConfig[]) => ApiKeyConfig[])) => void;
  onClearAllKeys: () => void;
}

interface KeyFormState {
  id: string | null;
  label: string;
  slot: ModelSlotId;
  provider: ProviderType;
  providerManuallySet: boolean;
  modelId: string;
  baseUrl: string;
  apiKey: string;
  cooldownMinutes: string;
}

const EMPTY_FORM = (slotId: ModelSlotId = 'opus-5.5'): KeyFormState => {
  const preset = MODEL_SLOT_PRESETS.find((s) => s.id === slotId) ?? MODEL_SLOT_PRESETS[0];
  return {
    id: null,
    label: slotId === 'custom' ? '' : preset.label,
    slot: preset.id,
    provider: preset.defaultProvider,
    providerManuallySet: false,
    modelId: '',
    baseUrl: preset.defaultBaseUrl,
    apiKey: '',
    cooldownMinutes: '60',
  };
};

function StatusBadge({
  status,
  exhaustedUntil,
  now,
}: {
  status: KeyStatus;
  exhaustedUntil: number | null;
  now: number;
}) {
  if (status === 'active') {
    return (
      <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[11.5px] font-medium bg-[#E8F3EC] dark:bg-[#192B21] text-[#1E603B] dark:text-[#7FD1A1] border border-[#C6E2D1] dark:border-[#284D38] whitespace-nowrap shrink-0">
        <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
        <span>Active</span>
      </span>
    );
  }
  if (status === 'exhausted') {
    const remaining = formatCooldownRemaining(exhaustedUntil, now);
    return (
      <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[11.5px] font-medium bg-[#FDF1E3] dark:bg-[#312316] text-[#9A5311] dark:text-[#F0B375] border border-[#F2D6B4] dark:border-[#55391E] whitespace-nowrap shrink-0 tabular-nums">
        <Clock className="w-3 h-3" aria-hidden="true" />
        <span>Tokens Exhausted · {remaining}</span>
      </span>
    );
  }
  if (status === 'error') {
    return (
      <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[11.5px] font-medium bg-[#FBECE8] dark:bg-[#321D19] text-[#9A2D18] dark:text-[#F09A89] border border-[#EBC7BD] dark:border-[#5A2D25] whitespace-nowrap shrink-0">
        <XCircle className="w-3 h-3" aria-hidden="true" />
        <span>Error</span>
      </span>
    );
  }
  if (status === 'disabled') {
    return (
      <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[11.5px] font-medium bg-[#ECEAE4] dark:bg-[#262522] text-[#6B665E] dark:text-[#8E8980] border border-[#DBD8CF] dark:border-[#363430] whitespace-nowrap shrink-0">
        <span>Disabled</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[11.5px] font-medium bg-[#ECEFF3] dark:bg-[#1E232B] text-[#3F5168] dark:text-[#A3B8D1] border border-[#D4DBE4] dark:border-[#313B49] whitespace-nowrap shrink-0">
      <Zap className="w-3 h-3" aria-hidden="true" />
      <span>Standby</span>
    </span>
  );
}

export function ApiKeysModal({
  open,
  initialSlot,
  keys,
  displayBrand,
  onChangeDisplayBrand,
  onClose,
  onChangeKeys,
  onClearAllKeys,
}: ApiKeysModalProps) {
  const [quickKey, setQuickKey] = useState('');
  const [showQuickKey, setShowQuickKey] = useState(false);
  const [quickError, setQuickError] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState<KeyFormState>(() => EMPTY_FORM('opus-5.5'));
  const [formError, setFormError] = useState<string | null>(null);
  const [showKeyInput, setShowKeyInput] = useState(false);
  const [testingIds, setTestingIds] = useState<Record<string, boolean>>({});
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);
  const [confirmClearAll, setConfirmClearAll] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const noticeTimerRef = useRef<number | null>(null);

  const showNotice = (msg: string) => {
    if (noticeTimerRef.current !== null) {
      window.clearTimeout(noticeTimerRef.current);
    }
    setNotice(msg);
    noticeTimerRef.current = window.setTimeout(() => {
      setNotice(null);
      noticeTimerRef.current = null;
    }, 3000);
  };

  useEffect(() => {
    return () => {
      if (noticeTimerRef.current !== null) window.clearTimeout(noticeTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    const hasCooldown = keys.some((k) => k.status === 'exhausted' && k.exhaustedUntil !== null);
    if (!hasCooldown) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [open, keys]);

  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, onClose]);

  useEffect(() => {
    if (!open || !initialSlot) return;
    setForm(EMPTY_FORM(initialSlot));
    setFormError(null);
    setShowKeyInput(false);
    setFormOpen(true);
  }, [open, initialSlot]);

  if (!open) return null;

  const sortedKeys = [...keys].sort((a, b) => a.priority - b.priority);
  const quickDetected = quickKey.trim() ? detectProviderFromKey(quickKey) : null;

  const runTestForKey = async (target: ApiKeyConfig) => {
    setTestingIds((prev) => ({ ...prev, [target.id]: true }));
    try {
      const result = await testKeyConnection(target);
      onChangeKeys((prev) => {
        const patched = prev.map((k) =>
          k.id === target.id
            ? {
                ...k,
                provider: result.resolvedProvider ?? k.provider,
                baseUrl: result.resolvedBaseUrl ?? k.baseUrl,
                modelId: result.resolvedModel ?? k.modelId,
              }
            : k
        );
        if (result.status === 'active') {
          return markKeyActive(patched, target.id, result.latencyMs ?? null);
        }
        if (result.status === 'exhausted' || result.exhaustion) {
          return markKeyExhausted(patched, target.id, result.message);
        }
        return markKeyError(patched, target.id, result.message, result.latencyMs ?? null);
      });

      if (result.status === 'active') {
        showNotice(`Connected ${target.label} and ready to chat.`);
      }
    } finally {
      setTestingIds((prev) => {
        const copy = { ...prev };
        delete copy[target.id];
        return copy;
      });
    }
  };

  const handleQuickConnect = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = quickKey.trim();
    if (!trimmed) {
      setQuickError('Paste an API key to connect automatically.');
      return;
    }

    const detected = detectProviderFromKey(trimmed);
    const slotOrder: ModelSlotId[] = ['opus-5.5', 'opus-4.8', 'fable-5', 'custom'];
    const slot = slotOrder[Math.min(sortedKeys.length, slotOrder.length - 1)];
    const label = `${detected.label} #${sortedKeys.length + 1}`;

    const newKey: ApiKeyConfig = {
      id: `key-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      label,
      slot,
      provider: detected.provider,
      modelId: '',
      baseUrl: detected.baseUrl,
      apiKey: trimmed,
      enabled: true,
      priority: sortedKeys.length,
      status: 'standby',
      cooldownMinutes: 60,
      exhaustedUntil: null,
      lastError: null,
      lastTestedAt: null,
      lastLatencyMs: null,
      failureCount: 0,
    };

    onChangeKeys((prev) => normalizePriorities([...prev, newKey]));
    setQuickKey('');
    setQuickError(null);
    showNotice(`Added ${label}. Verifying connection…`);
    await runTestForKey(newKey);
  };

  const openAddPreset = (slotId: ModelSlotId) => {
    setForm(EMPTY_FORM(slotId));
    setFormError(null);
    setShowKeyInput(false);
    setFormOpen(true);
    setConfirmClearAll(false);
  };

  const openEditKey = (key: ApiKeyConfig) => {
    setForm({
      id: key.id,
      label: key.label,
      slot: key.slot,
      provider: key.provider,
      providerManuallySet: true,
      modelId: key.modelId,
      baseUrl: key.baseUrl,
      apiKey: key.apiKey,
      cooldownMinutes: String(key.cooldownMinutes),
    });
    setFormError(null);
    setShowKeyInput(false);
    setFormOpen(true);
  };

  const handleSlotChange = (slotId: ModelSlotId) => {
    const preset = MODEL_SLOT_PRESETS.find((s) => s.id === slotId);
    if (!preset) return;
    setForm((prev) => ({
      ...prev,
      slot: slotId,
      label: prev.id ? prev.label : slotId === 'custom' ? '' : preset.label,
      provider: prev.providerManuallySet ? prev.provider : preset.defaultProvider,
      baseUrl: prev.providerManuallySet ? prev.baseUrl : preset.defaultBaseUrl,
    }));
  };

  const handleProviderChange = (provider: ProviderType) => {
    const defaults = PROVIDER_DEFAULTS[provider];
    setForm((prev) => ({
      ...prev,
      provider,
      providerManuallySet: true,
      baseUrl: defaults.baseUrl,
    }));
  };

  const handleFormKeyChange = (value: string) => {
    setForm((prev) => {
      if (prev.providerManuallySet) {
        return { ...prev, apiKey: value };
      }
      const detected = detectProviderFromKey(value);
      if (detected.detected) {
        return {
          ...prev,
          apiKey: value,
          provider: detected.provider,
          baseUrl: detected.baseUrl,
          label: prev.label || detected.label,
        };
      }
      return { ...prev, apiKey: value };
    });
  };

  const handleSaveForm = async (e: React.FormEvent) => {
    e.preventDefault();
    const apiKey = form.apiKey.trim();
    if (!apiKey) {
      setFormError('Please enter an API key.');
      return;
    }

    const detected = detectProviderFromKey(apiKey);
    const provider = form.providerManuallySet ? form.provider : detected.detected ? detected.provider : form.provider;
    const label = form.label.trim() || `${detected.label} #${sortedKeys.length + 1}`;
    const modelId = form.modelId.trim(); // Optional: server auto-detects if left blank
    const baseUrl =
      provider === 'gemini'
        ? PROVIDER_DEFAULTS.gemini.baseUrl
        : form.baseUrl.trim() || detected.baseUrl;
    const cooldown = Math.max(0, Math.min(1440, Number.parseInt(form.cooldownMinutes, 10) || 0));

    if (provider !== 'gemini') {
      try {
        const parsed = new URL(baseUrl);
        if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
          setFormError('API Base URL must start with https:// or http://.');
          return;
        }
      } catch {
        setFormError('Please enter a valid API Base URL.');
        return;
      }
    }

    let savedKey: ApiKeyConfig;
    const existingEditing = form.id ? sortedKeys.find((k) => k.id === form.id) : undefined;

    if (form.id && existingEditing) {
      savedKey = {
        ...existingEditing,
        label,
        slot: form.slot,
        provider,
        modelId,
        baseUrl,
        apiKey,
        cooldownMinutes: cooldown,
        status: existingEditing.enabled ? ('standby' as KeyStatus) : ('disabled' as KeyStatus),
        exhaustedUntil: null,
        lastError: null,
      };
      onChangeKeys((prev) =>
        normalizePriorities(prev.map((k) => (k.id === savedKey.id ? savedKey : k)))
      );
      showNotice('Route updated. Verifying connection…');
    } else {
      savedKey = {
        id: `key-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        label,
        slot: form.slot,
        provider,
        modelId,
        baseUrl,
        apiKey,
        enabled: true,
        priority: sortedKeys.length,
        status: 'standby',
        cooldownMinutes: cooldown,
        exhaustedUntil: null,
        lastError: null,
        lastTestedAt: null,
        lastLatencyMs: null,
        failureCount: 0,
      };
      onChangeKeys((prev) => normalizePriorities([...prev, savedKey]));
      showNotice('Added API key. Verifying connection…');
    }

    setFormOpen(false);
    setFormError(null);
    await runTestForKey(savedKey);
  };

  const handleToggleEnabled = (id: string) => {
    const next = sortedKeys.map((k) => {
      if (k.id !== id) return k;
      const enabled = !k.enabled;
      return {
        ...k,
        enabled,
        status: enabled ? (k.status === 'disabled' ? 'standby' : k.status) : ('disabled' as KeyStatus),
      };
    });
    onChangeKeys(next);
  };

  const handleDelete = (id: string) => {
    onChangeKeys((prev) => normalizePriorities(prev.filter((k) => k.id !== id)));
    setConfirmDeleteId(null);
    if (form.id === id) setFormOpen(false);
  };

  const handleTest = async (key: ApiKeyConfig) => {
    await runTestForKey(key);
  };

  const handleExport = () => {
    const blob = new Blob([exportKeysJson(sortedKeys)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `api-keys-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showNotice('Exported keys JSON file.');
  };

  const handleDrop = (targetIdx: number) => {
    if (dragIndex !== null && dragIndex !== targetIdx) {
      onChangeKeys(moveKeyPriority(sortedKeys, dragIndex, targetIdx));
    }
    setDragIndex(null);
    setDragOverIndex(null);
  };

  const hasExhaustedOrError = sortedKeys.some(
    (k) => k.status === 'exhausted' || k.status === 'error'
  );

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-black/55 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="settings-modal-title"
        onClick={(e) => e.stopPropagation()}
        className="animate-modal-in w-full max-w-[860px] max-h-[90vh] flex flex-col rounded-2xl border border-[#E4E2DB] dark:border-[#32312E] bg-[#F9F9F8] dark:bg-[#1C1C1A] shadow-2xl overflow-hidden"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-4 px-5 sm:px-6 py-4 border-b border-[#E4E2DB] dark:border-[#2C2B28] shrink-0">
          <div>
            <h2
              id="settings-modal-title"
              className="text-[18px] font-semibold tracking-tight text-[#1A1918] dark:text-[#F4F1EB]"
            >
              API Keys &amp; Models
            </h2>
            <p className="mt-0.5 text-[13px] text-[#66625A] dark:text-[#98938A]">
              Paste any API key without a Model ID. Chat always displays{' '}
              <span className="font-medium text-[#1A1918] dark:text-[#E8E4DC] whitespace-nowrap">
                {displayBrand}
              </span>
              .
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="p-2 rounded-lg text-[#66625A] dark:text-[#9A958C] hover:text-[#1A1918] dark:hover:text-[#F4F1EB] hover:bg-[#ECEAE3] dark:hover:bg-[#292825] transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto px-5 sm:px-6 py-5 space-y-6">
          {/* Notice banner */}
          {notice && (
            <div
              role="status"
              className="px-3.5 py-2.5 rounded-lg bg-[#E8F3EC] dark:bg-[#1A2D22] border border-[#C6E2D1] dark:border-[#2A4E39] text-[13px] text-[#1E603B] dark:text-[#86D2A5]"
            >
              {notice}
            </div>
          )}

          {/* Chat Display Brand Switcher (Claude Opus 5 or Fable 5) */}
          <section
            aria-label="Chat display name"
            className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-3.5 rounded-xl border border-[#E4E2DB] dark:border-[#302F2B] bg-[#FFFFFF] dark:bg-[#232220]"
          >
            <div>
              <h3 className="text-[13.5px] font-semibold text-[#1A1918] dark:text-[#EFECE6]">
                Displayed chat model name
              </h3>
              <p className="text-[12px] text-[#66625A] dark:text-[#969188]">
                Shown across the chat header, composer, and every reply regardless of which key responds.
              </p>
            </div>
            <div
              role="radiogroup"
              aria-label="Select displayed model name"
              className="inline-flex items-center p-1 rounded-lg bg-[#F1F0EC] dark:bg-[#171715] border border-[#E4E2DB] dark:border-[#2E2D2A] shrink-0"
            >
              {DISPLAY_BRAND_OPTIONS.map((option) => {
                const selected = displayBrand === option;
                return (
                  <button
                    key={option}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    onClick={() => onChangeDisplayBrand(option)}
                    className={`px-3 py-1.5 rounded-md text-[12.5px] font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      selected
                        ? 'bg-[#FFFFFF] dark:bg-[#2A2926] text-[#1A1918] dark:text-[#F4F1EB] shadow-sm'
                        : 'text-[#66625A] dark:text-[#969188] hover:text-[#1A1918] dark:hover:text-[#EFECE6]'
                    }`}
                  >
                    {option}
                  </button>
                );
              })}
            </div>
          </section>

          {/* Instant Quick-Connect Bar (NO Model ID required!) */}
          <form
            onSubmit={handleQuickConnect}
            className="rounded-xl border border-[#E4D5CE] dark:border-[#4A332A] bg-[#FAF3F0]/60 dark:bg-[#241C19] p-4 space-y-2.5"
          >
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="quick-connect-key"
                className="text-[13px] font-semibold text-[#1A1918] dark:text-[#F4F1EB]"
              >
                Quick connect any API key
              </label>
              <span className="text-[11.5px] text-[#78574A] dark:text-[#C49E8E]">
                {quickDetected?.detected
                  ? `Detected: ${quickDetected.label} · Model auto-selected`
                  : 'No Model ID needed · auto-detects provider'}
              </span>
            </div>
            <div className="flex flex-col sm:flex-row gap-2">
              <div className="relative flex-1 min-w-0">
                <input
                  id="quick-connect-key"
                  type={showQuickKey ? 'text' : 'password'}
                  value={quickKey}
                  onChange={(e) => {
                    setQuickKey(e.target.value);
                    if (quickError) setQuickError(null);
                  }}
                  placeholder="Paste Anthropic, OpenAI, Gemini, OpenRouter, Groq, or xAI key…"
                  autoComplete="off"
                  className="w-full pl-3.5 pr-10 py-2.5 rounded-lg border border-[#DCD9D0] dark:border-[#3C332E] bg-[#FFFFFF] dark:bg-[#191917] font-mono text-[13px] text-[#1A1918] dark:text-[#F2EFE9] placeholder:font-sans placeholder:text-[#8A847B] outline-none focus:border-[#A84A2C] dark:focus:border-[#D47B5B]"
                />
                <button
                  type="button"
                  onClick={() => setShowQuickKey((v) => !v)}
                  aria-label={showQuickKey ? 'Hide quick API key' : 'Show quick API key'}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#78736B] hover:text-[#1A1918] dark:hover:text-[#F2EFE9] cursor-pointer"
                >
                  {showQuickKey ? (
                    <EyeOff className="w-4 h-4" aria-hidden="true" />
                  ) : (
                    <Eye className="w-4 h-4" aria-hidden="true" />
                  )}
                </button>
              </div>
              <button
                type="submit"
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-lg bg-[#A84A2C] hover:bg-[#8F3D23] dark:bg-[#D47B5B] dark:hover:bg-[#E18D6F] text-white dark:text-[#191918] text-[13px] font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer"
              >
                <Zap className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Connect Key</span>
              </button>
            </div>
            {quickError && (
              <p role="alert" className="text-[12px] text-[#9A2D18] dark:text-[#F09A89]">
                {quickError}
              </p>
            )}
          </form>

          {/* Add / Edit Key Form */}
          {formOpen && (
            <form
              onSubmit={handleSaveForm}
              className="rounded-xl border border-[#D4CFC4] dark:border-[#3D3B36] bg-[#FFFFFF] dark:bg-[#232220] p-4 sm:p-5 space-y-4"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-[14px] font-semibold text-[#1A1918] dark:text-[#F4F1EB]">
                  {form.id ? 'Edit API key route' : 'Add API key route'}
                </h3>
                <button
                  type="button"
                  onClick={() => {
                    setFormOpen(false);
                    setFormError(null);
                  }}
                  aria-label="Cancel form"
                  className="text-[12.5px] text-[#706B63] dark:text-[#969188] hover:text-[#1A1918] dark:hover:text-[#F2EFE9] cursor-pointer"
                >
                  Cancel
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <label className="block sm:col-span-2">
                  <span className="block text-[12px] font-medium text-[#4F4B45] dark:text-[#BDB8AE] mb-1">
                    API Key
                  </span>
                  <div className="relative">
                    <input
                      type={showKeyInput ? 'text' : 'password'}
                      value={form.apiKey}
                      onChange={(e) => handleFormKeyChange(e.target.value)}
                      placeholder={PROVIDER_DEFAULTS[form.provider].keyPlaceholder}
                      autoComplete="off"
                      className="w-full pl-3 pr-10 py-2 rounded-lg border border-[#DCD9D0] dark:border-[#383631] bg-[#FAF9F7] dark:bg-[#191917] font-mono text-[13px] text-[#1A1918] dark:text-[#F2EFE9] outline-none focus:border-[#A84A2C] dark:focus:border-[#D47B5B]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowKeyInput((v) => !v)}
                      aria-label={showKeyInput ? 'Hide API key' : 'Show API key'}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#78736B] hover:text-[#1A1918] dark:hover:text-[#F2EFE9] cursor-pointer"
                    >
                      {showKeyInput ? (
                        <EyeOff className="w-4 h-4" aria-hidden="true" />
                      ) : (
                        <Eye className="w-4 h-4" aria-hidden="true" />
                      )}
                    </button>
                  </div>
                </label>

                <label className="block">
                  <span className="block text-[12px] font-medium text-[#4F4B45] dark:text-[#BDB8AE] mb-1">
                    Route label (optional)
                  </span>
                  <input
                    type="text"
                    value={form.label}
                    onChange={(e) => setForm((p) => ({ ...p, label: e.target.value }))}
                    placeholder="Auto-named from provider"
                    className="w-full px-3 py-2 rounded-lg border border-[#DCD9D0] dark:border-[#383631] bg-[#FAF9F7] dark:bg-[#191917] text-[13.5px] text-[#1A1918] dark:text-[#F2EFE9] outline-none focus:border-[#A84A2C] dark:focus:border-[#D47B5B]"
                  />
                </label>

                <label className="block">
                  <span className="block text-[12px] font-medium text-[#4F4B45] dark:text-[#BDB8AE] mb-1">
                    Backend slot
                  </span>
                  <select
                    value={form.slot}
                    onChange={(e) => handleSlotChange(e.target.value as ModelSlotId)}
                    className="w-full px-3 py-2 rounded-lg border border-[#DCD9D0] dark:border-[#383631] bg-[#FAF9F7] dark:bg-[#191917] text-[13.5px] text-[#1A1918] dark:text-[#F2EFE9] outline-none focus:border-[#A84A2C] dark:focus:border-[#D47B5B]"
                  >
                    {MODEL_SLOT_PRESETS.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.label}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block">
                  <span className="block text-[12px] font-medium text-[#4F4B45] dark:text-[#BDB8AE] mb-1">
                    Provider format
                  </span>
                  <select
                    value={form.provider}
                    onChange={(e) => handleProviderChange(e.target.value as ProviderType)}
                    className="w-full px-3 py-2 rounded-lg border border-[#DCD9D0] dark:border-[#383631] bg-[#FAF9F7] dark:bg-[#191917] text-[13.5px] text-[#1A1918] dark:text-[#F2EFE9] outline-none focus:border-[#A84A2C] dark:focus:border-[#D47B5B]"
                  >
                    {(Object.keys(PROVIDER_DEFAULTS) as ProviderType[]).map((key) => (
                      <option key={key} value={key}>
                        {PROVIDER_DEFAULTS[key].label}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block">
                  <span className="block text-[12px] font-medium text-[#4F4B45] dark:text-[#BDB8AE] mb-1">
                    Model ID (optional)
                  </span>
                  <input
                    type="text"
                    value={form.modelId}
                    onChange={(e) => setForm((p) => ({ ...p, modelId: e.target.value }))}
                    placeholder="Leave blank to auto-detect"
                    className="w-full px-3 py-2 rounded-lg border border-[#DCD9D0] dark:border-[#383631] bg-[#FAF9F7] dark:bg-[#191917] font-mono text-[13px] text-[#1A1918] dark:text-[#F2EFE9] outline-none focus:border-[#A84A2C] dark:focus:border-[#D47B5B]"
                  />
                </label>

                {form.provider !== 'gemini' && (
                  <label className="block sm:col-span-1">
                    <span className="block text-[12px] font-medium text-[#4F4B45] dark:text-[#BDB8AE] mb-1">
                      API Base URL
                    </span>
                    <input
                      type="url"
                      value={form.baseUrl}
                      onChange={(e) =>
                        setForm((p) => ({
                          ...p,
                          baseUrl: e.target.value,
                          providerManuallySet: true,
                        }))
                      }
                      placeholder={PROVIDER_DEFAULTS[form.provider].baseUrl}
                      className="w-full px-3 py-2 rounded-lg border border-[#DCD9D0] dark:border-[#383631] bg-[#FAF9F7] dark:bg-[#191917] font-mono text-[13px] text-[#1A1918] dark:text-[#F2EFE9] outline-none focus:border-[#A84A2C] dark:focus:border-[#D47B5B]"
                    />
                  </label>
                )}

                <label className="block">
                  <span className="block text-[12px] font-medium text-[#4F4B45] dark:text-[#BDB8AE] mb-1">
                    Exhaustion cooldown (minutes)
                  </span>
                  <input
                    type="number"
                    min={0}
                    max={1440}
                    value={form.cooldownMinutes}
                    onChange={(e) =>
                      setForm((p) => ({ ...p, cooldownMinutes: e.target.value }))
                    }
                    className="w-full px-3 py-2 rounded-lg border border-[#DCD9D0] dark:border-[#383631] bg-[#FAF9F7] dark:bg-[#191917] font-mono text-[13px] tabular-nums text-[#1A1918] dark:text-[#F2EFE9] outline-none focus:border-[#A84A2C] dark:focus:border-[#D47B5B]"
                  />
                  <span className="mt-1 block text-[11px] text-[#78736B] dark:text-[#868178]">
                    Set 0 to require manual reset after exhaustion.
                  </span>
                </label>
              </div>

              {formError && (
                <p
                  role="alert"
                  className="text-[12.5px] text-[#9A2D18] dark:text-[#F09A89] flex items-center gap-1.5"
                >
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>{formError}</span>
                </p>
              )}

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setFormOpen(false);
                    setFormError(null);
                  }}
                  className="px-4 py-2 rounded-lg text-[13px] font-medium text-[#5F5B54] dark:text-[#B8B3AA] hover:bg-[#ECEAE3] dark:hover:bg-[#2C2B28] transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg text-[13px] font-medium bg-[#A84A2C] hover:bg-[#8F3D23] dark:bg-[#D47B5B] dark:hover:bg-[#E18D6F] text-white dark:text-[#191918] transition-colors cursor-pointer"
                >
                  {form.id ? 'Save & Connect' : 'Add & Connect'}
                </button>
              </div>
            </form>
          )}

          {/* Priority Queue List */}
          <section aria-label="Configured API keys priority list">
            <div className="flex items-center justify-between gap-2 mb-3">
              <h3 className="text-[13px] font-semibold text-[#1A1918] dark:text-[#EFECE6]">
                Failover priority queue ({sortedKeys.length})
              </h3>
              {!formOpen && (
                <button
                  type="button"
                  onClick={() => openAddPreset('custom')}
                  className="inline-flex items-center gap-1.5 text-[12.5px] font-medium text-[#A84A2C] dark:text-[#D47B5B] hover:opacity-80 cursor-pointer whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Add custom route</span>
                </button>
              )}
            </div>

            {sortedKeys.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[#D6D3C9] dark:border-[#393732] px-6 py-10 text-center bg-[#FAF9F6] dark:bg-[#1E1E1C]">
                <p className="text-[14px] font-medium text-[#1A1918] dark:text-[#EFECE6]">
                  No API keys configured yet
                </p>
                <p className="mt-1 text-[13px] text-[#6A655D] dark:text-[#8E8980] max-w-md mx-auto">
                  Paste any API key in the quick-connect box above. No Model ID is required — the app automatically detects the provider and connects a working model.
                </p>
              </div>
            ) : (
              <ul className="space-y-2.5">
                {sortedKeys.map((item, idx) => {
                  const status = getEffectiveKeyStatus(item, now);
                  const isTesting = Boolean(testingIds[item.id]);
                  const isDragOver = dragOverIndex === idx && dragIndex !== idx;
                  const slotLabel =
                    MODEL_SLOT_PRESETS.find((s) => s.id === item.slot)?.label ?? 'Custom';

                  return (
                    <li
                      key={item.id}
                      draggable
                      onDragStart={() => setDragIndex(idx)}
                      onDragOver={(e) => {
                        e.preventDefault();
                        setDragOverIndex(idx);
                      }}
                      onDragLeave={() => setDragOverIndex(null)}
                      onDrop={() => handleDrop(idx)}
                      onDragEnd={() => {
                        setDragIndex(null);
                        setDragOverIndex(null);
                      }}
                      className={`rounded-xl border p-3.5 sm:p-4 bg-[#FFFFFF] dark:bg-[#232220] transition-colors ${
                        isDragOver
                          ? 'border-[#A84A2C] dark:border-[#D47B5B] bg-[#FAF3F0] dark:bg-[#2B201C]'
                          : 'border-[#E4E2DB] dark:border-[#302F2B]'
                      } ${!item.enabled ? 'opacity-70' : ''}`}
                    >
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        {/* Left: Drag Handle + Rank + Details */}
                        <div className="flex items-start gap-2.5 min-w-0">
                          <div className="flex items-center gap-1 pt-0.5 shrink-0">
                            <span
                              title="Drag to reorder priority"
                              className="cursor-grab active:cursor-grabbing text-[#9C978E] dark:text-[#6B665E] hover:text-[#1A1918] dark:hover:text-[#EFECE6]"
                            >
                              <GripVertical className="w-4 h-4" aria-hidden="true" />
                            </span>
                            <span className="font-mono text-[12px] font-medium text-[#706B63] dark:text-[#969188] w-5 text-center tabular-nums">
                              #{idx + 1}
                            </span>
                          </div>

                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-[14px] font-semibold text-[#1A1918] dark:text-[#F4F1EB] truncate">
                                {item.label}
                              </span>
                              <StatusBadge
                                status={status}
                                exhaustedUntil={item.exhaustedUntil}
                                now={now}
                              />
                            </div>
                            <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12px] text-[#66625A] dark:text-[#969188]">
                              {item.label.trim().toLowerCase() !== slotLabel.toLowerCase() &&
                                slotLabel !== 'Custom' && (
                                  <>
                                    <span>{slotLabel}</span>
                                    <span aria-hidden="true">·</span>
                                  </>
                                )}
                              <span>{PROVIDER_DEFAULTS[item.provider].label}</span>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono text-[11.5px]">
                                {item.modelId || 'Auto-detect model'}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono text-[11.5px]">{maskApiKey(item.apiKey)}</span>
                              {item.lastLatencyMs !== null && status === 'active' && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="font-mono text-[11.5px] tabular-nums">
                                    {item.lastLatencyMs} ms
                                  </span>
                                </>
                              )}
                            </div>
                            {item.lastError && (status === 'error' || status === 'exhausted') && (
                              <p className="mt-1.5 text-[12px] text-[#9A2D18] dark:text-[#EFA494] break-words">
                                {item.lastError}
                              </p>
                            )}
                          </div>
                        </div>

                        {/* Right: Actions */}
                        <div className="flex flex-wrap items-center gap-1.5 shrink-0 pl-8 sm:pl-0">
                          <div className="flex items-center border border-[#E4E2DB] dark:border-[#34332F] rounded-lg overflow-hidden mr-1">
                            <button
                              type="button"
                              disabled={idx === 0}
                              onClick={() =>
                                onChangeKeys(moveKeyPriority(sortedKeys, idx, idx - 1))
                              }
                              aria-label={`Move ${item.label} up`}
                              className="p-1.5 text-[#5F5B54] dark:text-[#A6A198] hover:bg-[#F2F1EC] dark:hover:bg-[#2C2B28] disabled:opacity-30 cursor-pointer disabled:cursor-not-allowed"
                            >
                              <ArrowUp className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              disabled={idx === sortedKeys.length - 1}
                              onClick={() =>
                                onChangeKeys(moveKeyPriority(sortedKeys, idx, idx + 1))
                              }
                              aria-label={`Move ${item.label} down`}
                              className="p-1.5 border-l border-[#E4E2DB] dark:border-[#34332F] text-[#5F5B54] dark:text-[#A6A198] hover:bg-[#F2F1EC] dark:hover:bg-[#2C2B28] disabled:opacity-30 cursor-pointer disabled:cursor-not-allowed"
                            >
                              <ArrowDown className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                          </div>

                          <button
                            type="button"
                            disabled={isTesting}
                            onClick={() => handleTest(item)}
                            aria-label={`Test connection for ${item.label}`}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-[#DCD9D0] dark:border-[#383631] bg-[#FAF9F6] dark:bg-[#1C1C1A] text-[12px] font-medium text-[#1A1918] dark:text-[#EFECE6] hover:bg-[#EFECE5] dark:hover:bg-[#2B2A27] disabled:opacity-60 transition-colors whitespace-nowrap cursor-pointer"
                          >
                            {isTesting ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                            ) : (
                              <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                            )}
                            <span>{isTesting ? 'Testing…' : 'Test Connection'}</span>
                          </button>

                          {(status === 'exhausted' || status === 'error') && (
                            <button
                              type="button"
                              onClick={() => onChangeKeys(resetKeyCooldown(sortedKeys, item.id))}
                              className="px-2.5 py-1.5 rounded-lg text-[12px] font-medium text-[#9A5311] dark:text-[#F0B375] hover:bg-[#FDF1E3] dark:hover:bg-[#312316] transition-colors whitespace-nowrap cursor-pointer"
                            >
                              Reset
                            </button>
                          )}

                          <button
                            type="button"
                            role="switch"
                            aria-checked={item.enabled}
                            aria-label={`${item.enabled ? 'Disable' : 'Enable'} ${item.label}`}
                            onClick={() => handleToggleEnabled(item.id)}
                            className={`relative inline-flex h-5 w-9 shrink-0 rounded-full border-2 border-transparent transition-colors cursor-pointer ${
                              item.enabled
                                ? 'bg-[#A84A2C] dark:bg-[#D47B5B]'
                                : 'bg-[#D6D3C9] dark:bg-[#3D3B36]'
                            }`}
                          >
                            <span
                              className={`pointer-events-none inline-block h-4 w-4 rounded-full bg-white shadow transform transition-transform ${
                                item.enabled ? 'translate-x-4' : 'translate-x-0'
                              }`}
                            />
                          </button>

                          <button
                            type="button"
                            onClick={() => openEditKey(item)}
                            aria-label={`Edit ${item.label}`}
                            className="p-1.5 rounded-lg text-[#66625A] dark:text-[#98938A] hover:text-[#1A1918] dark:hover:text-[#F2EFE9] hover:bg-[#F2F1EC] dark:hover:bg-[#2C2B28] cursor-pointer"
                          >
                            <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>

                          {confirmDeleteId === item.id ? (
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => handleDelete(item.id)}
                                className="px-2 py-1 rounded text-[11.5px] font-medium bg-[#A63520] text-white cursor-pointer"
                              >
                                Remove
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className="px-2 py-1 rounded text-[11.5px] text-[#66625A] dark:text-[#A6A198] hover:bg-[#ECEAE3] dark:hover:bg-[#2B2A27] cursor-pointer"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(item.id)}
                              aria-label={`Delete ${item.label}`}
                              className="p-1.5 rounded-lg text-[#66625A] dark:text-[#98938A] hover:text-[#A63520] dark:hover:text-[#F09A89] hover:bg-[#FBECE8] dark:hover:bg-[#321D19] cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                          )}
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 sm:px-6 py-3.5 border-t border-[#E4E2DB] dark:border-[#2C2B28] bg-[#F2F1EC]/70 dark:bg-[#161614] shrink-0">
          <div className="flex flex-wrap items-center gap-2">
            {sortedKeys.length > 0 && (
              <>
                <button
                  type="button"
                  onClick={handleExport}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#DCD9D0] dark:border-[#34332F] bg-[#FFFFFF] dark:bg-[#222220] text-[12.5px] font-medium text-[#1A1918] dark:text-[#EFECE6] hover:bg-[#F4F3EF] dark:hover:bg-[#2C2B28] transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Export Keys</span>
                </button>

                {hasExhaustedOrError && (
                  <button
                    type="button"
                    onClick={() => onChangeKeys(resetAllCooldowns(sortedKeys))}
                    className="px-3 py-1.5 rounded-lg text-[12.5px] font-medium text-[#9A5311] dark:text-[#F0B375] hover:bg-[#FDF1E3] dark:hover:bg-[#312316] transition-colors cursor-pointer whitespace-nowrap"
                  >
                    Reset Cooldowns
                  </button>
                )}

                {confirmClearAll ? (
                  <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#FBECE8] dark:bg-[#321D19] border border-[#EBC7BD] dark:border-[#553028]">
                    <span className="text-[12px] text-[#8C2D19] dark:text-[#F0AEA0]">
                      Clear all stored keys?
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        onClearAllKeys();
                        setConfirmClearAll(false);
                        setNotice('All API keys cleared from browser storage.');
                        setTimeout(() => setNotice(null), 2400);
                      }}
                      className="px-2 py-0.5 rounded text-[11.5px] font-medium bg-[#A63520] text-white cursor-pointer"
                    >
                      Clear All
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmClearAll(false)}
                      className="px-2 py-0.5 rounded text-[11.5px] text-[#5F5B54] dark:text-[#BDB8AE] cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmClearAll(true)}
                    className="px-3 py-1.5 rounded-lg text-[12.5px] font-medium text-[#9A2D18] dark:text-[#F09A89] hover:bg-[#FBECE8] dark:hover:bg-[#321D19] transition-colors cursor-pointer whitespace-nowrap"
                  >
                    Clear Keys
                  </button>
                )}
              </>
            )}
          </div>

          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 rounded-lg text-[13px] font-medium bg-[#1A1918] dark:bg-[#EFECE6] text-white dark:text-[#191918] hover:opacity-90 transition-opacity cursor-pointer whitespace-nowrap"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
