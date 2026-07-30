import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

/**
 * Primitives.
 *
 * Small and hand-written rather than pulled from a component library: the app
 * needs perhaps eight shapes, and owning them means Arabic typography, RTL and
 * the "never say wrong" feedback colours are handled once, here, instead of
 * being fought with at every call site.
 */

// ---------------------------------------------------------------------------

export function Card({
  children,
  className,
  as: Component = "div",
}: {
  children: ReactNode;
  className?: string;
  as?: "div" | "section" | "article" | "li";
}) {
  return <Component className={cn("surface-card p-5", className)}>{children}</Component>;
}

export function CardTitle({ children, className }: { children: ReactNode; className?: string }) {
  return <h3 className={cn("text-base font-semibold tracking-tight", className)}>{children}</h3>;
}

export function CardDescription({ children, className }: { children: ReactNode; className?: string }) {
  return <p className={cn("text-sm text-muted", className)}>{children}</p>;
}

// ---------------------------------------------------------------------------

type BadgeTone = "neutral" | "accent" | "success" | "nearly" | "alert" | "gold";

const BADGE_TONES: Record<BadgeTone, string> = {
  neutral: "bg-[var(--surface-sunken)] text-muted",
  accent: "bg-accent-100 text-accent-700 dark:bg-accent-900 dark:text-accent-100",
  success: "bg-success-100 text-success-700 dark:bg-success-700 dark:text-success-100",
  nearly: "bg-nearly-100 text-nearly-700 dark:bg-nearly-700 dark:text-nearly-100",
  alert: "bg-alert-100 text-alert-700 dark:bg-alert-700 dark:text-alert-100",
  gold: "bg-gold-100 text-gold-600 dark:bg-gold-600 dark:text-gold-100",
};

export function Badge({
  children,
  tone = "neutral",
  className,
}: {
  children: ReactNode;
  tone?: BadgeTone;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium",
        BADGE_TONES[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}

// ---------------------------------------------------------------------------

type ButtonVariant = "primary" | "secondary" | "ghost" | "danger";
type ButtonSize = "sm" | "md" | "lg";

const BUTTON_VARIANTS: Record<ButtonVariant, string> = {
  primary: "bg-accent-600 text-white hover:bg-accent-700 disabled:bg-ink-300",
  secondary:
    "border border-[var(--border)] bg-[var(--surface-raised)] hover:bg-[var(--surface-sunken)]",
  ghost: "hover:bg-[var(--surface-sunken)]",
  danger: "bg-alert-500 text-white hover:bg-alert-700",
};

const BUTTON_SIZES: Record<ButtonSize, string> = {
  sm: "h-8 px-3 text-sm",
  md: "h-10 px-4 text-sm",
  lg: "h-12 px-6 text-base",
};

export const buttonClasses = (
  variant: ButtonVariant = "primary",
  size: ButtonSize = "md",
  className?: string,
) =>
  cn(
    "inline-flex items-center justify-center gap-2 rounded-lg font-medium transition-colors",
    "disabled:cursor-not-allowed disabled:opacity-60",
    BUTTON_VARIANTS[variant],
    BUTTON_SIZES[size],
    className,
  );

export function Button({
  children,
  variant = "primary",
  size = "md",
  className,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant;
  size?: ButtonSize;
}) {
  return (
    <button className={buttonClasses(variant, size, className)} {...props}>
      {children}
    </button>
  );
}

// ---------------------------------------------------------------------------

export function ProgressBar({
  value,
  label,
  tone = "accent",
  className,
}: {
  /** 0–1. */
  value: number;
  label?: string;
  tone?: "accent" | "gold" | "success";
  className?: string;
}) {
  const clamped = Math.max(0, Math.min(1, value));
  const fill =
    tone === "gold" ? "bg-gold-400" : tone === "success" ? "bg-success-500" : "bg-accent-500";

  return (
    <div
      className={cn("h-2 w-full overflow-hidden rounded-full bg-[var(--surface-sunken)]", className)}
      role="progressbar"
      aria-valuenow={Math.round(clamped * 100)}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-label={label}
    >
      <div
        className={cn("h-full rounded-full transition-[width] duration-500", fill)}
        style={{ width: `${clamped * 100}%` }}
      />
    </div>
  );
}

// ---------------------------------------------------------------------------

export function Stat({
  label,
  value,
  hint,
  tone,
}: {
  label: string;
  value: ReactNode;
  hint?: string;
  tone?: BadgeTone;
}) {
  return (
    <div className="surface-card p-4">
      <p className="text-xs font-medium uppercase tracking-wide text-muted">{label}</p>
      <p
        className={cn(
          "mt-1 text-2xl font-semibold tabular-nums",
          tone === "gold" && "text-gold-600",
          tone === "accent" && "text-accent-600",
          tone === "success" && "text-success-700",
        )}
      >
        {value}
      </p>
      {hint ? <p className="mt-0.5 text-xs text-muted">{hint}</p> : null}
    </div>
  );
}

// ---------------------------------------------------------------------------

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="surface-card flex flex-col items-center gap-3 px-6 py-12 text-center">
      <p className="font-semibold">{title}</p>
      <p className="max-w-md text-sm text-muted">{description}</p>
      {action}
    </div>
  );
}

// ---------------------------------------------------------------------------

export function PageHeader({
  eyebrow,
  title,
  description,
  actions,
}: {
  eyebrow?: string;
  title: string;
  description?: string;
  actions?: ReactNode;
}) {
  return (
    <header className="mb-8 flex flex-wrap items-end justify-between gap-4">
      <div>
        {eyebrow ? (
          <p className="text-xs font-semibold uppercase tracking-widest text-accent-600">{eyebrow}</p>
        ) : null}
        <h1 className="mt-1 text-2xl font-semibold tracking-tight sm:text-3xl">{title}</h1>
        {description ? <p className="mt-2 max-w-2xl text-sm text-muted">{description}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap gap-2">{actions}</div> : null}
    </header>
  );
}
