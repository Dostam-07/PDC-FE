import React, { useState, useEffect, useRef, useMemo } from 'react';
import { 
  Search, Plus, CornerDownLeft, FileText, X
} from 'lucide-react';
import { useChat } from '../../context/ChatContext';

interface CommandPaletteModalProps {
  isOpen: boolean;
  onClose: () => void;
  onOpenExport?: () => void;
  onOpenProfile?: () => void;
  isFullscreen?: boolean;
  onToggleFullscreen?: () => void;
}

interface PaletteItem {
  id: string;
  category: 'actions' | 'conversations';
  title: string;
  subtitle?: string;
  searchText?: string;
  icon: React.ReactNode;
  action: () => void;
}

export const CommandPaletteModal: React.FC<CommandPaletteModalProps> = ({
  isOpen,
  onClose,
}) => {
  const { conversations, activeConversation, selectConversation, startNewChat } = useChat();
  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  // Auto-focus input on open and reset state
  useEffect(() => {
    if (isOpen) {
      setQuery('');
      setSelectedIndex(0);
      setTimeout(() => {
        inputRef.current?.focus();
      }, 50);
    }
  }, [isOpen]);

  // Esc always closes the popup, whatever element has focus
  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [isOpen, onClose]);

  // Keep the palette focused: one action (new chat) + searchable chat history
  const allItems = useMemo<PaletteItem[]>(() => {
    const items: PaletteItem[] = [
      {
        id: 'action-new-chat',
        category: 'actions',
        title: 'New Conversation',
        subtitle: 'Start a fresh program design session',
        searchText: 'new conversation new chat start fresh document',
        icon: <Plus className="w-4 h-4 text-purple-600" />,
        action: () => {
          startNewChat();
          onClose();
        }
      }
    ];

    conversations.forEach(c => {
      const lastMessage = c.messages && c.messages.length > 0
        ? c.messages[c.messages.length - 1]?.text || ''
        : '';
      const challenge = c.context?.challenge || '';
      items.push({
        id: `conv-${c.id}`,
        category: 'conversations',
        title: c.title || 'Untitled design',
        subtitle: c.id === activeConversation?.id
          ? 'Currently open'
          : `Last updated ${new Date(c.updatedAt).toLocaleDateString()}`,
        searchText: `${c.title || ''} ${challenge} ${lastMessage}`.toLowerCase(),
        icon: <FileText className={`w-4 h-4 ${c.id === activeConversation?.id ? 'text-purple-600 font-semibold' : 'text-gray-400'}`} />,
        action: () => {
          selectConversation(c.id);
          onClose();
        }
      });
    });

    return items;
  }, [conversations, activeConversation, startNewChat, selectConversation, onClose]);

  // Filter items based on query
  const filteredItems = useMemo(() => {
    if (!query.trim()) return allItems;
    const q = query.toLowerCase().trim();
    return allItems.filter(item =>
      item.title.toLowerCase().includes(q) ||
      (item.subtitle && item.subtitle.toLowerCase().includes(q)) ||
      (item.searchText && item.searchText.includes(q))
    );
  }, [allItems, query]);

  // Clamp selectedIndex when filtered results change
  useEffect(() => {
    setSelectedIndex(0);
  }, [query]);

  // Keyboard navigation inside modal
  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedIndex(prev => (prev + 1) % (filteredItems.length || 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedIndex(prev => (prev - 1 + filteredItems.length) % (filteredItems.length || 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (filteredItems[selectedIndex]) {
        filteredItems[selectedIndex].action();
      }
    } else if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    }
  };

  // Auto-scroll selected item into view
  useEffect(() => {
    if (listRef.current) {
      const activeElement = listRef.current.querySelector('[data-selected="true"]');
      if (activeElement) {
        activeElement.scrollIntoView({ block: 'nearest' });
      }
    }
  }, [selectedIndex]);

  if (!isOpen) return null;

  return (
    <div 
      className="fixed inset-0 z-50 flex items-start justify-center pt-[12vh] sm:pt-[15vh] px-4 bg-black/40 backdrop-blur-xs animate-fade-in"
      onClick={onClose}
    >
      <div 
        className="w-full max-w-xl bg-white rounded-2xl shadow-2xl border border-gray-200/90 overflow-hidden flex flex-col max-h-[70vh] transition-all transform scale-100"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={handleKeyDown}
      >
        {/* Search Input Bar */}
        <div className="flex items-center px-4 py-3.5 border-b border-gray-100 gap-3 bg-white">
          <Search className="w-5 h-5 text-gray-400 shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search your conversations, or start a new one..."
            className="flex-1 text-sm bg-transparent border-0 focus:outline-none text-gray-800 placeholder-gray-400 font-normal"
          />
          <div className="flex items-center gap-1 shrink-0">
            <kbd className="px-1.5 py-0.5 text-[10px] font-mono text-gray-500 bg-gray-100 border border-gray-200 rounded">
              Esc
            </kbd>
            <button
              type="button"
              onClick={onClose}
              className="p-1 rounded-md text-gray-400 hover:text-gray-700 hover:bg-gray-100 transition-colors cursor-pointer"
              title="Close (Esc)"
              aria-label="Close search"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Results List */}
        <div ref={listRef} className="overflow-y-auto p-2 divide-y divide-gray-50 flex-1">
          {filteredItems.length === 0 ? (
            <div className="py-12 text-center text-sm text-gray-500">
              <Search className="w-8 h-8 text-gray-300 mx-auto mb-2" />
              <p className="font-medium text-gray-600">No conversations match "{query}"</p>
              <p className="text-xs text-gray-400 mt-0.5">Try a different design name or keyword</p>
            </div>
          ) : (
            <div className="space-y-1">
              {filteredItems.map((item, idx) => {
                const isSelected = idx === selectedIndex;
                const showHistoryLabel =
                  item.category === 'conversations' && filteredItems[idx - 1]?.category !== 'conversations';
                return (
                  <React.Fragment key={item.id}>
                  {showHistoryLabel && (
                    <div className="flex items-center justify-between px-3.5 pt-2.5 pb-1">
                      <span className="text-[10px] font-sans font-semibold uppercase tracking-wider text-gray-400">
                        Chat history
                      </span>
                      <span className="text-[10px] text-gray-400">
                        {conversations.length} design{conversations.length === 1 ? '' : 's'}
                      </span>
                    </div>
                  )}
                  <button
                    key={item.id}
                    data-selected={isSelected}
                    type="button"
                    onClick={item.action}
                    onMouseEnter={() => setSelectedIndex(idx)}
                    className={`w-full text-left px-3.5 py-2.5 rounded-xl flex items-center justify-between gap-3 cursor-pointer transition-colors ${
                      isSelected 
                        ? 'bg-purple-50/90 text-purple-900 font-medium' 
                        : 'text-gray-700 hover:bg-gray-50'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className={`p-1.5 rounded-lg shrink-0 ${isSelected ? 'bg-purple-100/70' : 'bg-gray-100/80'}`}>
                        {item.icon}
                      </div>
                      <div className="min-w-0">
                        <div className="text-xs font-medium text-gray-900 truncate">
                          {item.title}
                        </div>
                        {item.subtitle && (
                          <div className={`text-[11px] truncate ${isSelected ? 'text-purple-600/80' : 'text-gray-400'}`}>
                            {item.subtitle}
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="shrink-0 flex items-center gap-1.5">
                      {isSelected && (
                        <span className="flex items-center gap-1 text-[11px] text-purple-600 font-medium bg-purple-100/60 px-2 py-0.5 rounded-md">
                          Select <CornerDownLeft className="w-3 h-3" />
                        </span>
                      )}
                    </div>
                  </button>
                  </React.Fragment>
                );
              })}
            </div>
          )}
        </div>

        {/* Footer shortcuts helper */}
        <div className="px-4 py-2 bg-gray-50 border-t border-gray-100 flex items-center justify-between text-[11px] text-gray-500">
          <div className="flex items-center gap-3">
            <span className="flex items-center gap-1">
              <kbd className="px-1.5 py-0.5 font-mono text-[9px] bg-white border border-gray-200 rounded text-gray-600">↑↓</kbd> navigate
            </span>
            <span className="flex items-center gap-1">
              <kbd className="px-1.5 py-0.5 font-mono text-[9px] bg-white border border-gray-200 rounded text-gray-600">↵</kbd> select
            </span>
            <span className="flex items-center gap-1">
              <kbd className="px-1.5 py-0.5 font-mono text-[9px] bg-white border border-gray-200 rounded text-gray-600">esc</kbd> close
            </span>
          </div>
          <span className="text-purple-600 font-medium">
            Program Design Companion
          </span>
        </div>
      </div>
    </div>
  );
};
