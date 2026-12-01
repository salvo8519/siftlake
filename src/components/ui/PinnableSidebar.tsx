import { ComponentType, useEffect, useState } from 'react';
import { Pin, PinOff, X } from 'lucide-react';
import { useI18n } from '../../i18n/I18nContext';

const SIDEBAR_PIN_STORAGE_KEY = 'udc_sidebar_pinned';

export interface SidebarNavItem<T extends string = string> {
  id: T;
  icon: ComponentType<{ className?: string }>;
}

interface PinnableSidebarProps<T extends string> {
  brand: string;
  activeId: T;
  onSelect: (id: T) => void;
  opsItems: SidebarNavItem<T>[];
  accessItems: SidebarNavItem<T>[];
  getLabel: (id: T) => string;
  opsGroupLabel: string;
  accessGroupLabel: string;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

function readInitialPinned(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    const raw = window.localStorage.getItem(SIDEBAR_PIN_STORAGE_KEY);
    if (raw === '0' || raw === 'false') return false;
  } catch {
    // ignore
  }
  return true;
}

export function PinnableSidebar<T extends string>({
  brand,
  activeId,
  onSelect,
  opsItems,
  accessItems,
  getLabel,
  opsGroupLabel,
  accessGroupLabel,
  mobileOpen,
  onCloseMobile,
}: PinnableSidebarProps<T>) {
  const { locale, t } = useI18n();
  const isIt = locale === 'it';

  const [pinned, setPinned] = useState<boolean>(readInitialPinned);
  const [hoverExpanded, setHoverExpanded] = useState<boolean>(false);

  useEffect(() => {
    try {
      window.localStorage.setItem(SIDEBAR_PIN_STORAGE_KEY, pinned ? '1' : '0');
    } catch {
      // ignore
    }
  }, [pinned]);

  const togglePinned = () => {
    setPinned((prev) => {
      const next = !prev;
      if (!next) {
        setHoverExpanded(false);
      }
      return next;
    });
  };

  const brandLabel = brand || 'SiftLake';

  const pinActionLabel = pinned
    ? isIt
      ? 'Sgancia sidebar'
      : 'Unpin sidebar'
    : isIt
      ? 'Fissa sidebar'
      : 'Pin sidebar';

  const pinActionTitle = pinned
    ? isIt
      ? 'Sgancia sidebar (modalità compatta)'
      : 'Unpin sidebar (slim rail)'
    : isIt
      ? 'Fissa sidebar (sempre espansa)'
      : 'Pin sidebar (always expanded)';

  const renderNavList = (items: SidebarNavItem<T>[], compact: boolean) => (
    <div className="space-y-0.5">
      {items.map((item) => {
        const Icon = item.icon;
        const active = activeId === item.id;
        const label = getLabel(item.id);
        return (
          <button
            key={item.id}
            type="button"
            onClick={() => {
              onSelect(item.id);
              if (!pinned) setHoverExpanded(false);
            }}
            title={compact ? label : undefined}
            aria-label={label}
            aria-current={active ? 'page' : undefined}
            className={`group flex w-full items-center rounded-md text-xs transition-colors whitespace-nowrap ${
              compact ? 'justify-center px-0 py-2.5' : 'gap-2.5 px-3 py-2 text-left'
            } ${
              active
                ? 'bg-blue-50 font-semibold text-blue-700 dark:bg-blue-500/15 dark:text-blue-400'
                : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-[#1e2733] dark:hover:text-slate-100'
            }`}
          >
            <Icon
              className={`h-4 w-4 shrink-0 ${
                active
                  ? 'text-blue-700 dark:text-blue-400'
                  : 'text-slate-500 group-hover:text-slate-700 dark:text-slate-400 dark:group-hover:text-slate-200'
              }`}
            />
            {!compact && <span className="truncate">{label}</span>}
          </button>
        );
      })}
    </div>
  );

  const renderFullSidebarBody = (isMobileDrawer: boolean) => (
    <div className="flex h-full flex-col bg-white dark:bg-[#161d26]">
      {/* Brand Header */}
      <div className="flex h-14 shrink-0 items-center justify-between gap-2 border-b border-[#dde3ec] px-3.5 dark:border-[#293545]">
        <div className="flex min-w-0 items-center" title={brandLabel}>
          <span className="truncate font-display text-[16px] font-bold tracking-[-0.025em] whitespace-nowrap">
            <span className="text-slate-900 dark:text-slate-100">Sift</span>
            <span className="text-blue-700 dark:text-blue-400">Lake</span>
          </span>
        </div>

        {isMobileDrawer && (
          <button
            type="button"
            onClick={onCloseMobile}
            aria-label={t.shell.closeMenuAria}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-[#1e2733] dark:hover:text-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      {/* Navigation Groups */}
      <nav className="flex-1 overflow-y-auto p-3" aria-label="Main navigation">
        <p className="px-3 pb-1.5 pt-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
          {opsGroupLabel}
        </p>
        {renderNavList(opsItems, false)}

        {accessItems.length > 0 && (
          <>
            <p className="mt-5 px-3 pb-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
              {accessGroupLabel}
            </p>
            {renderNavList(accessItems, false)}
          </>
        )}
      </nav>

      {/* Bottom Footer: Pin / Unpin Control Only (Desktop) */}
      {!isMobileDrawer && (
        <div className="shrink-0 border-t border-[#dde3ec] p-2.5 dark:border-[#293545]">
          <button
            type="button"
            onClick={togglePinned}
            title={pinActionTitle}
            aria-label={pinActionLabel}
            aria-pressed={pinned}
            className={`flex w-full items-center justify-between rounded-md px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
              pinned
                ? 'bg-blue-50/70 text-blue-700 hover:bg-blue-50 dark:bg-blue-500/10 dark:text-blue-400 dark:hover:bg-blue-500/20'
                : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-[#1e2733] dark:hover:text-slate-100'
            }`}
          >
            <span className="inline-flex items-center gap-2.5 truncate">
              {pinned ? (
                <Pin className="h-4 w-4 shrink-0" />
              ) : (
                <PinOff className="h-4 w-4 shrink-0" />
              )}
              <span className="truncate">{pinActionLabel}</span>
            </span>
          </button>
        </div>
      )}
    </div>
  );

  const renderSlimRail = () => (
    <div className="flex h-full flex-col items-center bg-white dark:bg-[#161d26]">
      <div className="flex h-14 w-full shrink-0 items-center justify-center border-b border-[#dde3ec] dark:border-[#293545]" title={brandLabel}>
        <span className="font-display text-[13px] font-bold tracking-[-0.03em] select-none">
          <span className="text-slate-900 dark:text-slate-100">S</span>
          <span className="text-blue-700 dark:text-blue-400">L</span>
        </span>
      </div>

      <nav className="flex-1 w-full overflow-y-auto px-2 py-3" aria-label="Compact navigation">
        {renderNavList(opsItems, true)}
        {accessItems.length > 0 && (
          <>
            <div className="my-3 border-t border-[#e9eef5] dark:border-[#1e2836]" />
            {renderNavList(accessItems, true)}
          </>
        )}
      </nav>

      {/* Bottom Pin Button */}
      <div className="flex w-full shrink-0 items-center justify-center border-t border-[#dde3ec] py-2.5 dark:border-[#293545]">
        <button
          type="button"
          onClick={togglePinned}
          title={pinActionTitle}
          aria-label={pinActionLabel}
          aria-pressed={pinned}
          className="inline-flex h-8 w-8 items-center justify-center rounded-md text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-[#1e2733] dark:hover:text-slate-100"
        >
          <PinOff className="h-4 w-4" />
        </button>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop Sidebar Container — Fixed width lane (248px pinned OR 64px slim rail; zero reflow on hover) */}
      <aside
        className={`relative hidden shrink-0 border-r border-[#dde3ec] bg-white dark:border-[#293545] dark:bg-[#161d26] lg:block ${
          pinned ? 'w-[248px]' : 'w-16'
        }`}
        onMouseEnter={() => {
          if (!pinned) setHoverExpanded(true);
        }}
        onMouseLeave={() => {
          if (!pinned) setHoverExpanded(false);
        }}
      >
        <div className="sticky top-0 h-screen">
          {pinned ? renderFullSidebarBody(false) : renderSlimRail()}
        </div>

        {/* Unpinned Hover-Expand Overlay (GPU transform/opacity, zero main reflow) */}
        {!pinned && (
          <div
            onMouseEnter={() => setHoverExpanded(true)}
            onMouseLeave={() => setHoverExpanded(false)}
            className={`fixed inset-y-0 left-0 z-40 w-[252px] border-r border-[#dde3ec] bg-white shadow-xl transition-[transform,opacity] duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] dark:border-[#293545] dark:bg-[#161d26] dark:shadow-black/50 ${
              hoverExpanded
                ? 'pointer-events-auto translate-x-0 opacity-100'
                : 'pointer-events-none -translate-x-2 opacity-0'
            }`}
            aria-hidden={!hoverExpanded}
          >
            {renderFullSidebarBody(false)}
          </div>
        )}
      </aside>

      {/* Mobile Drawer (<1024px) */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true">
          <div
            className="fixed inset-0 bg-slate-950/50 backdrop-blur-[1px]"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <aside className="fixed inset-y-0 left-0 z-50 w-[272px] max-w-[85vw] border-r border-[#dde3ec] bg-white shadow-xl dark:border-[#293545] dark:bg-[#161d26]">
            {renderFullSidebarBody(true)}
          </aside>
        </div>
      )}
    </>
  );
}
