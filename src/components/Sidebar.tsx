import { useMemo, useState } from 'react';
import {
  Check,
  Crown,
  Film,
  Lock,
  LogOut,
  MessageSquare,
  Moon,
  PanelLeftClose,
  Pencil,
  Plus,
  Search,
  Sparkles,
  Sun,
  Trash2,
  X,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import {
  type Conversation,
  type DisplayBrand,
  type PersonaConfig,
  type ThemeMode,
  type WorkspaceMode,
} from '../types';
import {
  formatTokenCount,
  getActivePlan,
  getRemainingTokens,
  type SubscriptionPlanId,
  type SubscriptionState,
} from '../utils/subscription';
import { BrandMark } from './BrandMark';
import { GoogleMark } from './GoogleMark';

interface SidebarProps {
  open: boolean;
  workspaceMode: WorkspaceMode;
  displayBrand: DisplayBrand;
  conversations: Conversation[];
  activeConversationId: string | null;
  persona: PersonaConfig;
  theme: ThemeMode;
  subscription: SubscriptionState;
  user: User | null;
  authReady: boolean;
  authBusy: boolean;
  onSignIn: () => void;
  onSignOut: () => void;
  onChangeWorkspaceMode: (mode: WorkspaceMode) => void;
  onCloseMobile: () => void;
  onCollapseDesktop: () => void;
  onNewChat: () => void;
  onSelectChat: (id: string) => void;
  onRenameChat: (id: string, title: string) => void;
  onDeleteChat: (id: string) => void;
  onOpenUpgrade: (planId?: Exclude<SubscriptionPlanId, 'free'>) => void;
  onOpenPersona: () => void;
  onToggleTheme: () => void;
}

function groupLabel(timestamp: number): string {
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfYesterday = startOfToday - 86_400_000;
  const startOfWeek = startOfToday - 86_400_000 * 6;

  if (timestamp >= startOfToday) return 'Today';
  if (timestamp >= startOfYesterday) return 'Yesterday';
  if (timestamp >= startOfWeek) return 'Previous 7 days';
  return 'Earlier';
}

export function Sidebar({
  open,
  workspaceMode,
  displayBrand,
  conversations,
  activeConversationId,
  persona,
  theme,
  subscription,
  user,
  authReady,
  authBusy,
  onSignIn,
  onSignOut,
  onChangeWorkspaceMode,
  onCloseMobile,
  onCollapseDesktop,
  onNewChat,
  onSelectChat,
  onRenameChat,
  onDeleteChat,
  onOpenUpgrade,
  onOpenPersona,
  onToggleTheme,
}: SidebarProps) {
  const [search, setSearch] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftTitle, setDraftTitle] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [avatarFailed, setAvatarFailed] = useState(false);

  const activePlan = getActivePlan(subscription);
  const remainingTokens = getRemainingTokens(subscription);

  const grouped = useMemo(() => {
    const query = search.trim().toLowerCase();
    const filtered = [...conversations]
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .filter((conv) => {
        if (!query) return true;
        if (conv.title.toLowerCase().includes(query)) return true;
        return conv.messages.some((m) => m.content.toLowerCase().includes(query));
      });

    const buckets = new Map<string, Conversation[]>();
    for (const conv of filtered) {
      const label = groupLabel(conv.updatedAt);
      const existing = buckets.get(label) ?? [];
      existing.push(conv);
      buckets.set(label, existing);
    }
    return Array.from(buckets.entries());
  }, [conversations, search]);

  const startRename = (conv: Conversation) => {
    setConfirmDeleteId(null);
    setEditingId(conv.id);
    setDraftTitle(conv.title);
  };

  const commitRename = () => {
    if (editingId && draftTitle.trim()) {
      onRenameChat(editingId, draftTitle.trim());
    }
    setEditingId(null);
    setDraftTitle('');
  };

  const sidebarContent = (
    <aside
      aria-label="Conversation history and settings"
      className="flex flex-col h-full w-[268px] shrink-0 bg-[#F1F0EC] dark:bg-[#131312] border-r border-[#E4E2DB] dark:border-[#292825] select-none"
    >
      {/* Top Brand & Collapse */}
      <div className="flex items-center justify-between px-4 pt-4 pb-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <BrandMark className="w-[18px] h-[18px] text-[#A84A2C] dark:text-[#D47B5B] shrink-0" />
          <span className="text-[15px] font-semibold tracking-tight text-[#1A1918] dark:text-[#F2EFE9] truncate">
            {displayBrand}
          </span>
        </div>
        <button
          type="button"
          onClick={() => {
            onCollapseDesktop();
            onCloseMobile();
          }}
          aria-label="Collapse sidebar"
          className="p-1.5 rounded-lg text-[#5F5B54] dark:text-[#9C978E] hover:text-[#1A1918] dark:hover:text-[#F2EFE9] hover:bg-[#E6E4DD] dark:hover:bg-[#23221F] transition-colors cursor-pointer"
        >
          <PanelLeftClose className="w-4 h-4 hidden lg:block" aria-hidden="true" />
          <X className="w-4 h-4 lg:hidden" aria-hidden="true" />
        </button>
      </div>

      {/* Workspace Mode Switcher */}
      <div className="px-3 pb-2.5">
        <div
          role="tablist"
          aria-label="Workspace mode"
          className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[#E5E3DC] dark:bg-[#1C1C1A]"
        >
          <button
            type="button"
            role="tab"
            aria-selected={workspaceMode === 'chat'}
            onClick={() => {
              onChangeWorkspaceMode('chat');
              onCloseMobile();
            }}
            className={`inline-flex items-center justify-center gap-1.5 py-1.5 rounded-lg text-[12.5px] font-medium transition-colors whitespace-nowrap cursor-pointer ${
              workspaceMode === 'chat'
                ? 'bg-[#FFFFFF] dark:bg-[#2A2926] text-[#1A1918] dark:text-[#F2EFE9] shadow-sm'
                : 'text-[#625E56] dark:text-[#969188] hover:text-[#1A1918] dark:hover:text-[#EFECE6]'
            }`}
          >
            <MessageSquare className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>Chat</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={workspaceMode === 'editor'}
            onClick={() => {
              onChangeWorkspaceMode('editor');
              onCloseMobile();
            }}
            className={`inline-flex items-center justify-center gap-1.5 py-1.5 rounded-lg text-[12.5px] font-medium transition-colors whitespace-nowrap cursor-pointer ${
              workspaceMode === 'editor'
                ? 'bg-[#FFFFFF] dark:bg-[#2A2926] text-[#1A1918] dark:text-[#F2EFE9] shadow-sm'
                : 'text-[#625E56] dark:text-[#969188] hover:text-[#1A1918] dark:hover:text-[#EFECE6]'
            }`}
          >
            <Film className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>Video Editor</span>
          </button>
        </div>
      </div>

      {/* New Chat Button */}
      <div className="px-3 pb-2.5">
        <button
          type="button"
          onClick={() => {
            onChangeWorkspaceMode('chat');
            onNewChat();
            onCloseMobile();
          }}
          className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl bg-[#FFFFFF] dark:bg-[#1E1E1C] border border-[#E4E2DB] dark:border-[#2E2D2A] text-[13.5px] font-medium text-[#1A1918] dark:text-[#EFECE6] hover:bg-[#FAF9F6] dark:hover:bg-[#262522] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Plus className="w-4 h-4 text-[#A84A2C] dark:text-[#D47B5B] shrink-0" aria-hidden="true" />
          <span>New chat</span>
        </button>
      </div>

      {/* Search */}
      <div className="px-3 pb-3">
        <div className="relative">
          <Search
            className="w-3.5 h-3.5 text-[#78736B] dark:text-[#7D786F] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search chats"
            aria-label="Search conversations"
            className="w-full pl-8 pr-3 py-2 rounded-lg bg-[#E9E7E0]/70 dark:bg-[#1C1C1A] border border-transparent focus:border-[#D2CFC6] dark:focus:border-[#43413C] focus:bg-[#FFFFFF] dark:focus:bg-[#222220] text-[13px] text-[#1A1918] dark:text-[#EFECE6] placeholder:text-[#78736B] dark:placeholder:text-[#7D786F] outline-none transition-colors"
          />
        </div>
      </div>

      {/* History List */}
      <nav aria-label="Conversations" className="flex-1 overflow-y-auto px-2.5 pb-4 space-y-4">
        {grouped.length === 0 ? (
          <div className="px-3 py-8 text-center">
            <MessageSquare
              className="w-5 h-5 mx-auto mb-2 text-[#8C877E] dark:text-[#635F58]"
              aria-hidden="true"
            />
            <p className="text-[12.5px] text-[#6A655D] dark:text-[#8A847B]">
              {search.trim() ? 'No matching chats found.' : 'Your conversations will appear here.'}
            </p>
          </div>
        ) : (
          grouped.map(([label, items]) => (
            <div key={label}>
              <div className="px-2.5 pb-1.5 text-[11.5px] font-medium text-[#706B63] dark:text-[#7E7970]">
                {label}
              </div>
              <ul className="space-y-0.5">
                {items.map((conv) => {
                  const isActive = conv.id === activeConversationId;
                  const isEditing = editingId === conv.id;
                  const isConfirmingDelete = confirmDeleteId === conv.id;

                  return (
                    <li key={conv.id} className="group relative">
                      {isEditing ? (
                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            commitRename();
                          }}
                          className="flex items-center gap-1 px-2 py-1 rounded-lg bg-[#FFFFFF] dark:bg-[#23221F] border border-[#D2CFC6] dark:border-[#43413C]"
                        >
                          <input
                            autoFocus
                            value={draftTitle}
                            onChange={(e) => setDraftTitle(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Escape') {
                                setEditingId(null);
                                setDraftTitle('');
                              }
                            }}
                            aria-label="Edit conversation title"
                            className="flex-1 min-w-0 bg-transparent text-[13px] text-[#1A1918] dark:text-[#EFECE6] outline-none"
                          />
                          <button
                            type="submit"
                            aria-label="Save title"
                            className="p-1 text-[#2F6A4A] dark:text-[#86C49E] hover:opacity-80 cursor-pointer"
                          >
                            <Check className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingId(null);
                              setDraftTitle('');
                            }}
                            aria-label="Cancel rename"
                            className="p-1 text-[#706B63] dark:text-[#9C978E] hover:opacity-80 cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        </form>
                      ) : isConfirmingDelete ? (
                        <div className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg bg-[#FBECE8] dark:bg-[#321E1A] border border-[#EBC7BD] dark:border-[#553028]">
                          <span className="text-[12px] font-medium text-[#8C2D19] dark:text-[#F0A090] truncate">
                            Delete chat?
                          </span>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => {
                                onDeleteChat(conv.id);
                                setConfirmDeleteId(null);
                              }}
                              className="px-2 py-0.5 rounded text-[11.5px] font-medium bg-[#A63520] text-white hover:bg-[#8D2B19] cursor-pointer"
                            >
                              Delete
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="px-2 py-0.5 rounded text-[11.5px] font-medium text-[#5F5B54] dark:text-[#BDB8AE] hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
                            >
                              Keep
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div
                          className={`flex items-center gap-1 rounded-lg transition-colors ${
                            isActive
                              ? 'bg-[#E5E2DA] dark:bg-[#252421] text-[#1A1918] dark:text-[#F4F1EB]'
                              : 'text-[#4A4741] dark:text-[#B8B3AA] hover:bg-[#E9E7E0]/80 dark:hover:bg-[#1E1E1B]'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => {
                              onChangeWorkspaceMode('chat');
                              onSelectChat(conv.id);
                              onCloseMobile();
                            }}
                            className="flex-1 min-w-0 text-left px-2.5 py-2 text-[13px] truncate cursor-pointer"
                          >
                            {conv.title}
                          </button>
                          <div
                            className={`items-center pr-1 shrink-0 ${
                              isActive
                                ? 'flex'
                                : 'hidden group-hover:flex group-focus-within:flex'
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() => startRename(conv)}
                              aria-label={`Rename '${conv.title}'`}
                              className="p-1.5 rounded-md text-[#6B665F] dark:text-[#969188] hover:text-[#1A1918] dark:hover:text-[#F4F1EB] hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
                            >
                              <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(conv.id)}
                              aria-label={`Delete '${conv.title}'`}
                              className="p-1.5 rounded-md text-[#6B665F] dark:text-[#969188] hover:text-[#A63520] dark:hover:text-[#F09A89] hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                          </div>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          ))
        )}
      </nav>

      {/* Bottom Utility Actions */}
      <div className="p-3 border-t border-[#E4E2DB] dark:border-[#292825] space-y-1">
        <button
          type="button"
          onClick={() => {
            onOpenPersona();
            onCloseMobile();
          }}
          className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-[13px] text-[#3F3C37] dark:text-[#C7C2B9] hover:bg-[#E6E4DD] dark:hover:bg-[#22211E] transition-colors cursor-pointer"
        >
          <span className="flex items-center gap-2.5 min-w-0">
            <Sparkles className="w-4 h-4 text-[#78736B] dark:text-[#8E8980] shrink-0" aria-hidden="true" />
            <span className="truncate">Persona</span>
          </span>
          <span className="text-[11.5px] text-[#706B63] dark:text-[#8A847B] truncate max-w-[136px]">
            {persona.name}
          </span>
        </button>

        <button
          type="button"
          onClick={() => {
            onOpenUpgrade();
            onCloseMobile();
          }}
          className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-[13px] font-medium transition-colors cursor-pointer ${
            activePlan
              ? 'text-[#1A1918] dark:text-[#EFECE6] hover:bg-[#E6E4DD] dark:hover:bg-[#22211E]'
              : 'bg-[#F7EAE4] dark:bg-[#2E1F1A] text-[#7A301A] dark:text-[#F0B49D] hover:bg-[#F1DDD4] dark:hover:bg-[#3A2720]'
          }`}
        >
          <span className="flex items-center gap-2.5 min-w-0">
            {activePlan ? (
              <Crown className="w-4 h-4 text-[#A84A2C] dark:text-[#D47B5B] shrink-0" aria-hidden="true" />
            ) : (
              <Lock className="w-4 h-4 text-[#A84A2C] dark:text-[#E28F70] shrink-0" aria-hidden="true" />
            )}
            <span className="truncate whitespace-nowrap">
              {activePlan ? `${activePlan.name} plan` : 'Upgrade plan'}
            </span>
          </span>
          <span className="font-mono text-[11.5px] opacity-80 tabular-nums shrink-0">
            {activePlan
              ? remainingTokens === null
                ? '∞'
                : formatTokenCount(remainingTokens)
              : 'Locked'}
          </span>
        </button>

        <button
          type="button"
          onClick={onToggleTheme}
          aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
          className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-[13px] text-[#3F3C37] dark:text-[#C7C2B9] hover:bg-[#E6E4DD] dark:hover:bg-[#22211E] transition-colors cursor-pointer"
        >
          <span className="flex items-center gap-2.5">
            {theme === 'dark' ? (
              <Sun className="w-4 h-4 text-[#8E8980]" aria-hidden="true" />
            ) : (
              <Moon className="w-4 h-4 text-[#78736B]" aria-hidden="true" />
            )}
            <span className="whitespace-nowrap">
              {theme === 'dark' ? 'Light mode' : 'Dark mode'}
            </span>
          </span>
        </button>

        {/* Account / Google Login */}
        <div className="pt-2 mt-1 border-t border-[#E4E2DB] dark:border-[#292825]">
          {!authReady ? (
            <div className="h-10 rounded-lg bg-[#E9E7E0]/60 dark:bg-[#1E1E1B] animate-pulse" />
          ) : user ? (
            <div className="flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg bg-[#FFFFFF]/70 dark:bg-[#1C1C1A] border border-[#E4E2DB] dark:border-[#2C2B28]">
              <div className="flex items-center gap-2.5 min-w-0">
                {user.photoURL && !avatarFailed ? (
                  <img
                    src={user.photoURL}
                    alt=""
                    referrerPolicy="no-referrer"
                    onError={() => setAvatarFailed(true)}
                    className="w-7 h-7 rounded-full object-cover shrink-0 border border-[#E4E2DB] dark:border-[#34332F]"
                  />
                ) : (
                  <span className="w-7 h-7 rounded-full bg-[#A84A2C]/15 dark:bg-[#D47B5B]/20 text-[#A84A2C] dark:text-[#E59B80] text-[12px] font-semibold flex items-center justify-center shrink-0">
                    {(user.displayName || user.email || 'U').charAt(0).toUpperCase()}
                  </span>
                )}
                <div className="min-w-0 leading-tight">
                  <div className="text-[12.5px] font-medium text-[#1A1918] dark:text-[#F2EFE9] truncate">
                    {user.displayName || 'Account'}
                  </div>
                  {user.email && (
                    <div className="text-[11px] text-[#706B63] dark:text-[#8E8980] truncate">
                      {user.email}
                    </div>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={onSignOut}
                disabled={authBusy}
                aria-label="Sign out"
                title="Sign out"
                className="p-1.5 rounded-md text-[#6B665F] dark:text-[#969188] hover:text-[#A63520] dark:hover:text-[#F09A89] hover:bg-black/5 dark:hover:bg-white/10 transition-colors shrink-0 cursor-pointer disabled:opacity-50"
              >
                <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => {
                onSignIn();
                onCloseMobile();
              }}
              disabled={authBusy}
              className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-lg bg-[#FFFFFF] dark:bg-[#1E1E1C] border border-[#DCD9D0] dark:border-[#34332F] hover:bg-[#FAF9F6] dark:hover:bg-[#262522] text-[12.5px] font-medium text-[#1A1918] dark:text-[#F2EFE9] transition-colors whitespace-nowrap cursor-pointer disabled:opacity-60"
            >
              <GoogleMark className="w-4 h-4 shrink-0" />
              <span>{authBusy ? 'Signing in…' : 'Sign in with Google'}</span>
            </button>
          )}
        </div>
      </div>
    </aside>
  );

  return (
    <>
      {/* Desktop collapsible sidebar */}
      {open && <div className="hidden lg:flex h-full">{sidebarContent}</div>}

      {/* Mobile slide-over drawer */}
      {open && (
        <div className="fixed inset-0 z-40 flex lg:hidden">
          <div
            onClick={onCloseMobile}
            aria-hidden="true"
            className="fixed inset-0 bg-black/45 transition-opacity"
          />
          <div className="relative z-10 h-full animate-drawer-slide">{sidebarContent}</div>
        </div>
      )}
    </>
  );
}
