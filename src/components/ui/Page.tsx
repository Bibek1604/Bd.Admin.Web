import React from 'react';
import { AlertCircle, CheckCircle2, RefreshCcw, Search, SearchX, X } from 'lucide-react';
import { cn } from '../../utils/cn';

/**
 * Shared page furniture. Agents, Companies and Notifications all render through
 * these so they share one container width, one header rhythm and one set of
 * empty/error/loading states instead of three hand-rolled variants.
 */

export const Page: React.FC<{ children: React.ReactNode; className?: string }> = ({ children, className }) => (
  <div className={cn('mx-auto w-full max-w-[90rem] space-y-6', className)}>{children}</div>
);

export const PageHeader: React.FC<{
  title: string;
  description?: string;
  actions?: React.ReactNode;
}> = ({ title, description, actions }) => (
  <header className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
    <div className="min-w-0">
      <h1 className="text-2xl font-semibold text-slate-900">{title}</h1>
      {description && <p className="mt-1 max-w-[70ch] text-pretty text-sm text-slate-600">{description}</p>}
    </div>
    {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
  </header>
);

const TONES = {
  default: 'bg-surface-100 text-slate-600',
  brand: 'bg-brand-50 text-brand-700',
  info: 'bg-blue-50 text-blue-700',
  warning: 'bg-amber-50 text-amber-800',
  danger: 'bg-rose-50 text-rose-700',
} as const;

/** One headline number. `label` says what is counted, `hint` how. */
export const StatCard: React.FC<{
  label: string;
  value: React.ReactNode;
  hint?: React.ReactNode;
  icon?: React.ReactNode;
  tone?: keyof typeof TONES;
  className?: string;
}> = ({ label, value, hint, icon, tone = 'default', className }) => (
  <div className={cn('panel flex items-start justify-between gap-3 p-4', className)}>
    <div className="min-w-0">
      <p className="text-sm text-slate-600">{label}</p>
      <p className="mt-1 text-2xl font-semibold tabular-nums text-slate-900">{value}</p>
      {hint && <p className="mt-1 text-xs text-slate-500">{hint}</p>}
    </div>
    {icon && (
      <span aria-hidden="true" className={cn('flex h-9 w-9 shrink-0 items-center justify-center rounded-lg', TONES[tone])}>
        {icon}
      </span>
    )}
  </div>
);

/** Titled white panel. Leave `title` out for a plain surface. */
export const Panel: React.FC<{
  title?: React.ReactNode;
  description?: React.ReactNode;
  icon?: React.ReactNode;
  actions?: React.ReactNode;
  children: React.ReactNode;
  /** Drop the body padding when the content brings its own (tables, lists). */
  flush?: boolean;
  className?: string;
}> = ({ title, description, icon, actions, children, flush, className }) => (
  <section className={cn('panel', className)}>
    {title && (
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-surface-200 px-5 py-4">
        <div className="flex min-w-0 items-center gap-3">
          {icon && <span aria-hidden="true" className="shrink-0 text-brand-700">{icon}</span>}
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-slate-900">{title}</h2>
            {description && <p className="mt-0.5 text-sm text-slate-600">{description}</p>}
          </div>
        </div>
        {actions}
      </div>
    )}
    <div className={flush ? undefined : 'p-5'}>{children}</div>
  </section>
);

/**
 * Tabs that switch a list between a few views. One look for every filter
 * strip; the count is optional.
 */
export function SegmentedTabs<T extends string>({ label, value, onChange, options }: {
  label: string;
  value: T;
  onChange: (value: T) => void;
  options: { value: T; label: string; count?: number }[];
}) {
  return (
    <div role="group" aria-label={label} className="inline-flex max-w-full flex-wrap gap-1 rounded-xl bg-surface-100 p-1">
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(opt.value)}
            className={cn(
              'h-9 pointer-coarse:h-11 rounded-lg px-3.5 text-sm font-medium transition-colors',
              active ? 'bg-white text-brand-800 shadow-sm' : 'text-slate-600 hover:text-slate-900'
            )}
          >
            {opt.label}
            {opt.count !== undefined && (
              <span className={cn('ml-1.5 tabular-nums', active ? 'text-brand-700' : 'text-slate-500')}>{opt.count}</span>
            )}
          </button>
        );
      })}
    </div>
  );
}

/** Search + filters row. Children are rendered to the right of the search box. */
export const Toolbar: React.FC<{
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  children?: React.ReactNode;
}> = ({ value, onChange, placeholder = 'Search…', children }) => (
  <div className="panel flex flex-col gap-3 p-3 sm:flex-row sm:items-center">
    <label className="relative flex-1">
      <span className="sr-only">{placeholder}</span>
      <Search size={16} aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
      <input
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="h-10 pointer-coarse:h-11 w-full rounded-[var(--radius-control)] border border-surface-300 bg-white pl-9 pr-3 text-sm text-slate-800 outline-none transition-colors placeholder:text-slate-500 focus:border-brand-700 focus:bg-white"
      />
    </label>
    {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
  </div>
);

/** Select styled to match Toolbar's input. */
export const ToolbarSelect: React.FC<React.SelectHTMLAttributes<HTMLSelectElement>> = ({
  className,
  ...props
}) => (
  <select
    {...props}
    className={cn(
      'h-10 pointer-coarse:h-11 min-w-[9rem] cursor-pointer rounded-[var(--radius-control)] border border-surface-300 bg-white px-3 text-sm text-slate-700 outline-none transition-colors hover:bg-white focus:border-brand-700 focus:bg-white',
      className,
    )}
  />
);

export const LoadingState: React.FC<{ label?: string }> = ({ label = 'Loading…' }) => (
  <div role="status" className="panel flex flex-col items-center justify-center gap-3 py-16">
    <span className="h-6 w-6 animate-spin rounded-full border-2 border-surface-200 border-t-brand-600" />
    <p className="text-sm text-slate-500">{label}</p>
  </div>
);

export const EmptyState: React.FC<{
  title: string;
  description?: string;
  icon?: React.ReactNode;
  action?: React.ReactNode;
}> = ({ title, description, icon, action }) => (
  <div className="panel flex flex-col items-center justify-center gap-2 px-6 py-20 text-center">
    <span className="mb-1 flex h-11 w-11 items-center justify-center rounded-full bg-surface-100 text-slate-500">
      {icon ?? <SearchX size={20} />}
    </span>
    <h3 className="text-base font-medium text-slate-800">{title}</h3>
    {description && <p className="max-w-sm text-sm text-slate-500">{description}</p>}
    {action && <div className="mt-3">{action}</div>}
  </div>
);

export const ErrorState: React.FC<{ title?: string; message?: string; onRetry?: () => void }> = ({
  title = 'Something went wrong',
  message,
  onRetry,
}) => (
  <div className="panel flex flex-col items-center justify-center gap-2 px-6 py-20 text-center">
    <span className="mb-1 flex h-11 w-11 items-center justify-center rounded-full bg-rose-50 text-rose-700">
      <AlertCircle size={20} />
    </span>
    <h3 className="text-base font-medium text-slate-800">{title}</h3>
    {message && <p className="max-w-sm text-sm text-slate-500">{message}</p>}
    {onRetry && (
      <button
        type="button"
        onClick={onRetry}
        className="mt-3 inline-flex items-center gap-2 rounded-[var(--radius-control)] border border-surface-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-surface-50"
      >
        <RefreshCcw size={15} /> Try again
      </button>
    )}
  </div>
);

/** Dismissible banner for an action that failed (delete, approve…) while the list itself is fine. */
export const ErrorNotice: React.FC<{ message: string; onDismiss: () => void }> = ({ message, onDismiss }) => (
  <div
    role="alert"
    className="flex items-start justify-between gap-3 rounded-[var(--radius-control)] border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700"
  >
    <span>{message}</span>
    <button
      type="button"
      onClick={onDismiss}
      aria-label="Dismiss"
      className="-m-2 flex min-h-11 min-w-11 shrink-0 items-center justify-center opacity-70 hover:opacity-100 sm:min-h-0 sm:min-w-0 sm:p-2"
    >
      <X size={15} />
    </button>
  </div>
);

/** Banner for an action that worked. */
export const SuccessNotice: React.FC<{ message: string; onDismiss: () => void }> = ({ message, onDismiss }) => (
  <div role="status" className="flex items-start justify-between gap-3 rounded-[var(--radius-control)] border border-brand-100 bg-brand-50 px-4 py-3 text-sm text-brand-800">
    <span className="flex items-start gap-2"><CheckCircle2 size={17} aria-hidden="true" className="mt-0.5 shrink-0" />{message}</span>
    <button type="button" onClick={onDismiss} aria-label="Dismiss" className="-m-2 flex min-h-11 min-w-11 shrink-0 items-center justify-center opacity-70 hover:opacity-100 sm:min-h-0 sm:min-w-0 sm:p-2">
      <X size={15} />
    </button>
  </div>
);
