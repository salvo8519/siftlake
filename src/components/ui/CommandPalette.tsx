import { Search, X } from 'lucide-react';
import type { CommandPaletteProps } from './commandPalette/shared';
import { useCommandPalette } from './commandPalette/useCommandPalette';

export function CommandPalette({ open, onClose, onNavigate, onRunAllPipelines }: CommandPaletteProps) {
  const vm = useCommandPalette({ open, onClose, onNavigate, onRunAllPipelines });
  const { t, query, setQuery, selectedIndex, setSelectedIndex, inputRef, filtered, grouped } = vm;

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-slate-950/55 px-4 pt-[12vh] backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl overflow-hidden rounded-lg border border-[#dde3ec] bg-white shadow-2xl dark:border-[#293545] dark:bg-[#161d26]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2.5 border-b border-[#dde3ec] px-4 py-3 dark:border-[#293545]">
          <Search className="h-4 w-4 shrink-0 text-slate-400" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t.commandPalette.placeholder}
            className="w-full bg-transparent text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none dark:text-slate-100 dark:placeholder:text-slate-500"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label={t.common.close}
            className="inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-[#1e2733] dark:hover:text-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="max-h-[380px] overflow-y-auto p-2">
          {filtered.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
              {t.commandPalette.emptyResults}
            </div>
          ) : (
            grouped
              .filter((g) => g.entries.length > 0)
              .map((group) => (
                <div key={group.key} className="mb-2 last:mb-0">
                  <p className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wide text-slate-400 dark:text-slate-500">
                    {group.title}
                  </p>
                  <div className="space-y-0.5">
                    {group.entries.map(({ item, flatIdx }) => {
                      const Icon = item.icon;
                      const isSelected = flatIdx === selectedIndex;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onMouseEnter={() => setSelectedIndex(flatIdx)}
                          onClick={item.onSelect}
                          className={`flex w-full items-center justify-between gap-3 rounded-md px-3 py-2 text-left transition-colors ${
                            isSelected
                              ? 'bg-blue-50 text-blue-900 dark:bg-blue-500/15 dark:text-blue-200'
                              : 'text-slate-700 hover:bg-slate-50 dark:text-slate-300 dark:hover:bg-[#1e2733]'
                          }`}
                        >
                          <div className="flex min-w-0 items-center gap-2.5">
                            <Icon
                              className={`h-4 w-4 shrink-0 ${
                                isSelected ? 'text-blue-700 dark:text-blue-400' : 'text-slate-400 dark:text-slate-500'
                              }`}
                            />
                            <div className="min-w-0">
                              <p className="truncate text-xs font-medium">{item.label}</p>
                              {item.subtitle && (
                                <p className="truncate font-mono text-[10px] text-slate-500 dark:text-slate-400">
                                  {item.subtitle}
                                </p>
                              )}
                            </div>
                          </div>
                          {isSelected && (
                            <span className="shrink-0 rounded border border-blue-200 bg-white px-1.5 py-0.5 font-mono text-[10px] text-blue-700 dark:border-blue-500/30 dark:bg-[#0f141a] dark:text-blue-400">
                              Enter
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))
          )}
        </div>

        <div className="flex items-center justify-between border-t border-[#dde3ec] bg-[#eef2f6]/60 px-4 py-2 text-[11px] text-slate-500 dark:border-[#293545] dark:bg-[#0f141a]/70 dark:text-slate-400">
          <div className="flex items-center gap-3">
            <span>
              <kbd className="rounded border border-[#dde3ec] bg-white px-1 py-0.5 font-mono text-[10px] dark:border-[#293545] dark:bg-[#161d26]">
                ↑↓
              </kbd>{' '}
              {t.commandPalette.hintNavigate}
            </span>
            <span>
              <kbd className="rounded border border-[#dde3ec] bg-white px-1 py-0.5 font-mono text-[10px] dark:border-[#293545] dark:bg-[#161d26]">
                Enter
              </kbd>{' '}
              {t.commandPalette.hintSelect}
            </span>
            <span>
              <kbd className="rounded border border-[#dde3ec] bg-white px-1 py-0.5 font-mono text-[10px] dark:border-[#293545] dark:bg-[#161d26]">
                Esc
              </kbd>{' '}
              {t.commandPalette.hintClose}
            </span>
          </div>
          <span className="font-mono text-[10px] text-slate-400 dark:text-slate-500">Ctrl+K</span>
        </div>
      </div>
    </div>
  );
}
