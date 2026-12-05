import React, { useEffect, useState } from "react";
import * as Collapsible from "@radix-ui/react-collapsible";
import * as Dialog from "@radix-ui/react-dialog";
import * as Tooltip from "@radix-ui/react-tooltip";
import { AnimatePresence, motion } from "framer-motion";
import { Check, ChevronDown, Copy, HelpCircle, X } from "lucide-react";
import { toast } from "sonner";
import { useReducedMotion } from "../lib/useReducedMotion";

const EASE_OUT_EXPO = [0.16, 1, 0.3, 1] as const;

export function GlassPanel({
  children,
  className = "",
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return <div className={`glass-panel p-6 transition-colors duration-150 ${className}`}>{children}</div>;
}

export function MetricCard({
  title,
  value,
  exact,
  copyValue,
  copyLabel,
  subtitle,
  index = 0,
  children,
  className = "",
}: {
  title: string;
  value: React.ReactNode;
  exact?: string;
  copyValue?: string;
  copyLabel?: string;
  subtitle?: React.ReactNode;
  index?: number;
  children?: React.ReactNode;
  className?: string;
}) {
  const reduced = useReducedMotion();
  const copyTarget = copyValue ?? exact ?? (typeof value === "string" ? value : undefined);
  return (
    <motion.div
      initial={reduced ? { opacity: 0 } : { opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      whileHover={reduced ? undefined : { y: -2 }}
      transition={{
        duration: reduced ? 0.01 : 0.32,
        delay: reduced ? 0 : (index > 7 ? 7 : index) * 0.07,
        ease: EASE_OUT_EXPO,
      }}
      className={`glass-panel min-w-0 max-w-full overflow-hidden p-4 sm:p-5 transition-colors duration-150 hover:border-[var(--border-strong)] ${className}`}
    >
      <div className="mb-2 flex items-start justify-between gap-2 min-w-0">
        <div className="section-label min-w-0 break-words">{title}</div>
        {copyTarget && exact && (
          <CopyButton value={copyTarget} label={copyLabel ?? `Copy ${title}`} />
        )}
      </div>
      <div className="font-mono-num min-w-0 max-w-full text-[18px] sm:text-[20px] font-semibold leading-snug text-ink-primary [overflow-wrap:anywhere]">
        {value}
      </div>
      {exact && (
        <div className="mt-1 font-mono-num min-w-0 max-w-full text-[11px] leading-relaxed text-ink-muted [overflow-wrap:anywhere]">
          Exact: {exact}
        </div>
      )}
      {subtitle && (
        <div className="mt-1.5 min-w-0 max-w-full text-[12.5px] sm:text-[13px] text-ink-muted [overflow-wrap:anywhere]">
          {subtitle}
        </div>
      )}
      {children}
    </motion.div>
  );
}

export function RollingText({
  value,
  className = "",
}: {
  value: string;
  className?: string;
}) {
  const reduced = useReducedMotion();
  return (
    <span className={`block min-w-0 max-w-full overflow-hidden align-bottom [overflow-wrap:anywhere] ${className}`}>
      <AnimatePresence mode="wait" initial={false}>
        <motion.span
          key={value}
          initial={reduced ? { opacity: 0 } : { opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={reduced ? { opacity: 0 } : { opacity: 0, y: -8 }}
          transition={{ duration: reduced ? 0.01 : 0.18, ease: EASE_OUT_EXPO }}
          className="block min-w-0 max-w-full whitespace-normal [overflow-wrap:anywhere]"
        >
          {value}
        </motion.span>
      </AnimatePresence>
    </span>
  );
}

export function CopyButton({ value, label = "Copy value" }: { value: string; label?: string }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      toast.success("Copied");
      setTimeout(() => setCopied(false), 1100);
    } catch {
      toast.error("Clipboard unavailable");
    }
  };

  return (
    <button
      type="button"
      onClick={handleCopy}
      aria-label={label}
      className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-control border border-white/10 bg-white/5 text-[12px] text-ink-muted transition hover:border-accent/40 hover:text-accent"
    >
      {copied ? <Check className="h-3.5 w-3.5 text-semantic-positive" /> : <Copy className="h-3.5 w-3.5" />}
    </button>
  );
}

export function PricePer100Display({
  label,
  value,
  exact,
  hero = false,
}: {
  label: string;
  value: string;
  exact?: string;
  hero?: boolean;
}) {
  return (
    <div className="glass-panel price-per-100-surface min-w-0 max-w-full overflow-hidden p-4">
      <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
        <span className="section-label min-w-0 break-words">{label}</span>
        <span className="shrink-0 rounded-chip border border-accent-secondary/40 bg-accent-secondary/15 px-2.5 py-0.5 text-[11px] font-medium text-ink-primary">
          per 100
        </span>
      </div>
      <div className="mt-2 flex items-start justify-between gap-2 min-w-0">
        <div
          className={`font-mono-num min-w-0 flex-1 font-semibold text-ink-primary [overflow-wrap:anywhere] ${
            hero ? "text-[26px] sm:text-[34px] lg:text-[38px] leading-tight" : "text-[17px] sm:text-[20px] leading-snug"
          }`}
        >
          <RollingText value={value} />
        </div>
        <CopyButton value={exact ?? value} label={`Copy ${label}`} />
      </div>
      {exact && exact !== value && (
        <div className="mt-1.5 font-mono-num min-w-0 max-w-full text-[11.5px] sm:text-[12px] leading-relaxed text-ink-muted [overflow-wrap:anywhere]">
          Exact: {exact}
        </div>
      )}
    </div>
  );
}

export function CashAmountDisplay({
  label,
  value,
  currency,
  exact,
}: {
  label: string;
  value: string;
  currency: string;
  exact?: string;
}) {
  return (
    <div className="glass-panel cash-amount-surface min-w-0 max-w-full overflow-hidden p-4">
      <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
        <span className="section-label min-w-0 break-words">{label}</span>
        <span className="shrink-0 rounded-chip border border-accent/40 bg-accent/15 px-2.5 py-0.5 text-[11px] font-medium text-accent">
          {currency}
        </span>
      </div>
      <div className="mt-2 flex items-start justify-between gap-2 min-w-0">
        <div className="font-mono-num min-w-0 flex-1 text-[17px] sm:text-[20px] font-semibold leading-snug text-ink-primary [overflow-wrap:anywhere]">
          <RollingText value={value} />
        </div>
        <CopyButton value={exact ?? value} label={`Copy ${label}`} />
      </div>
      {exact && exact !== value && (
        <div className="mt-1.5 font-mono-num min-w-0 max-w-full text-[11.5px] sm:text-[12px] leading-relaxed text-ink-muted [overflow-wrap:anywhere]">
          Exact: {exact}
        </div>
      )}
    </div>
  );
}

export function FieldError({ id, message }: { id: string; message?: string }) {
  return (
    <div aria-live="polite" id={id} className="min-h-[18px]">
      {message && <p className="mt-1 text-[12px] text-semantic-danger">{message}</p>}
    </div>
  );
}

export function InfoTip({ text, label = "More information" }: { text: string; label?: string }) {
  return (
    <Tooltip.Provider delayDuration={250}>
      <Tooltip.Root>
        <Tooltip.Trigger asChild>
          <button
            type="button"
            aria-label={label}
            className="inline-flex h-5 w-5 items-center justify-center rounded-full text-ink-muted transition hover:text-accent"
          >
            <HelpCircle className="h-3.5 w-3.5" />
          </button>
        </Tooltip.Trigger>
        <Tooltip.Portal>
          <Tooltip.Content
            sideOffset={6}
            className="z-50 max-w-xs rounded-control border border-white/15 bg-bg-solid px-3 py-2 text-[12px] text-ink-primary shadow-xl"
          >
            {text}
            <Tooltip.Arrow className="fill-bg-solid" />
          </Tooltip.Content>
        </Tooltip.Portal>
      </Tooltip.Root>
    </Tooltip.Provider>
  );
}

export function CollapsibleSection({
  title,
  complete = true,
  defaultOpen = true,
  children,
}: {
  title: string;
  complete?: boolean;
  defaultOpen?: boolean;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <Collapsible.Root open={open} onOpenChange={setOpen} className="glass-panel p-4">
      <Collapsible.Trigger className="flex w-full min-h-[44px] items-center justify-between text-left">
        <div className="flex items-center gap-2.5">
          <span
            className={`h-2 w-2 rounded-full ${complete ? "bg-semantic-positive" : "bg-semantic-warning"}`}
            aria-hidden="true"
          />
          <span className="text-[14px] font-semibold text-ink-primary">{title}</span>
        </div>
        <ChevronDown
          className={`h-4 w-4 text-ink-muted transition-transform duration-200 ${
            open ? "rotate-180" : "rotate-0"
          }`}
        />
      </Collapsible.Trigger>
      <Collapsible.Content className="overflow-hidden pt-3 transition-all duration-200">
        {children}
      </Collapsible.Content>
    </Collapsible.Root>
  );
}

export function SegmentedControl<T extends string>({
  name,
  value,
  onChange,
  options,
}: {
  name: string;
  value: T;
  onChange: (val: T) => void;
  options: Array<{ value: T; label: string }>;
}) {
  const reduced = useReducedMotion();
  return (
    <div
      role="radiogroup"
      aria-label={name}
      className="inline-flex w-full rounded-control border border-white/10 bg-bg-primary/70 p-1"
    >
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onChange(opt.value)}
            className={`relative flex-1 min-h-[38px] rounded-[8px] px-3 py-1.5 text-[13px] font-medium transition-colors ${
              active ? "text-ink-primary" : "text-ink-muted hover:text-ink-primary"
            }`}
          >
            {active && (
              <motion.span
                layoutId={`seg-${name}`}
                transition={{ duration: reduced ? 0.01 : 0.24, ease: EASE_OUT_EXPO }}
                className="absolute inset-0 rounded-[8px] border border-accent/35 bg-accent/15"
              />
            )}
            <span className="relative z-10">{opt.label}</span>
          </button>
        );
      })}
    </div>
  );
}

export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel = "Confirm",
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  confirmLabel?: string;
  onConfirm: () => void;
}) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-50 w-[92vw] max-w-md -translate-x-1/2 -translate-y-1/2 rounded-panel border border-white/15 bg-bg-solid p-6 shadow-2xl">
          <div className="flex items-start justify-between gap-4">
            <Dialog.Title className="text-[18px] font-semibold text-ink-primary">{title}</Dialog.Title>
            <Dialog.Close asChild>
              <button
                type="button"
                aria-label="Close dialog"
                className="rounded-control p-1 text-ink-muted hover:text-ink-primary"
              >
                <X className="h-4 w-4" />
              </button>
            </Dialog.Close>
          </div>
          <Dialog.Description className="mt-2 text-[14px] text-ink-muted">{description}</Dialog.Description>
          <div className="mt-6 flex justify-end gap-3">
            <Dialog.Close asChild>
              <button
                type="button"
                className="min-h-[40px] rounded-control border border-white/15 px-4 text-[13px] font-medium text-ink-primary hover:bg-white/5"
              >
                Cancel
              </button>
            </Dialog.Close>
            <button
              type="button"
              onClick={() => {
                onConfirm();
                onOpenChange(false);
              }}
              className="min-h-[40px] rounded-control bg-accent px-4 text-[13px] font-semibold text-bg-primary hover:opacity-90"
            >
              {confirmLabel}
            </button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="glass-panel flex flex-col items-center justify-center px-6 py-12 text-center">
      <svg
        width="88"
        height="56"
        viewBox="0 0 88 56"
        fill="none"
        aria-hidden="true"
        className="mb-4 text-accent/70"
      >
        <rect x="6" y="8" width="76" height="40" rx="8" stroke="currentColor" strokeOpacity="0.3" />
        <path
          d="M16 38 C 28 38, 34 22, 46 22 C 58 22, 64 14, 72 14"
          stroke="#42D9FF"
          strokeWidth="1.75"
          strokeLinecap="round"
        />
        <circle cx="46" cy="22" r="3" fill="#777BFA" />
      </svg>
      <h3 className="text-[16px] font-semibold text-ink-primary">{title}</h3>
      <p className="mt-1.5 max-w-md text-[13px] text-ink-muted">{description}</p>
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function DelayedSkeleton({
  loading,
  children,
  className = "h-24 w-full rounded-panel",
}: {
  loading: boolean;
  children: React.ReactNode;
  className?: string;
}) {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    if (!loading) {
      setVisible(false);
      return;
    }
    const id = setTimeout(() => setVisible(true), 200);
    return () => clearTimeout(id);
  }, [loading]);

  if (loading && visible) {
    return <div className={`skeleton-shimmer ${className}`} aria-busy="true" />;
  }
  return <>{children}</>;
}
