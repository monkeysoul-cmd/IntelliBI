import React from 'react';
import { cn } from '../../utils/cn';

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'accent' | 'secondary' | 'ghost' | 'danger' | 'outline';
  size?: 'xs' | 'sm' | 'md' | 'lg';
  icon?: React.ReactNode;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant = 'secondary', size = 'md', type = 'button', icon, children, ...props }, ref) => {
    const variants: Record<NonNullable<ButtonProps['variant']>, string> = {
      primary:
        'bg-[#0f172a] hover:bg-[#1e293b] text-white border border-[#0f172a] shadow-[0_1px_2px_rgba(15,23,42,0.08),inset_0_1px_0_rgba(255,255,255,0.12)] dark:bg-[#eef2f8] dark:text-[#07090e] dark:border-[#eef2f8] dark:hover:bg-white font-medium',
      accent:
        'bg-[#1e40af] hover:bg-[#1d4ed8] text-white border border-[#1e40af] shadow-[0_1px_2px_rgba(30,64,175,0.2),inset_0_1px_0_rgba(255,255,255,0.16)] dark:bg-[#3b82f6] dark:hover:bg-[#2563eb] dark:border-[#3b82f6] font-medium',
      secondary:
        'bg-white text-[#0f172a] hover:bg-[#ebeef4] border border-[#0f172a]/[0.09] shadow-[0_1px_2px_rgba(15,23,42,0.04)] dark:bg-[#19202e] dark:text-[#eef2f8] dark:border-[#eef2f8]/[0.09] dark:hover:bg-[#20293b] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.05)] font-medium',
      outline:
        'bg-transparent text-[#475569] hover:text-[#0f172a] hover:bg-[#ebeef4] border border-[#0f172a]/[0.09] dark:text-[#9aa5b8] dark:border-[#eef2f8]/[0.09] dark:hover:text-[#eef2f8] dark:hover:bg-[#19202e]',
      ghost:
        'bg-transparent text-[#475569] hover:text-[#0f172a] hover:bg-[#0f172a]/[0.05] border border-transparent dark:text-[#9aa5b8] dark:hover:text-[#eef2f8] dark:hover:bg-[#eef2f8]/[0.06]',
      danger:
        'bg-[#dc2626] text-white hover:bg-[#b91c1c] border border-[#dc2626] dark:bg-[#e5484d] dark:hover:bg-[#dc2626]',
    };

    const sizes: Record<NonNullable<ButtonProps['size']>, string> = {
      xs: 'h-7 px-2.5 text-xs gap-1.5 rounded-md',
      sm: 'h-8 px-3 text-xs gap-1.5 rounded-lg',
      md: 'h-9 px-4 text-sm gap-2 rounded-lg',
      lg: 'h-10 px-4 text-sm gap-2 rounded-lg',
    };

    return (
      <button
        ref={ref}
        type={type}
        className={cn(
          'inline-flex items-center justify-center font-medium whitespace-nowrap shrink-0',
          'transition-[background-color,border-color,color,transform] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)]',
          'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563eb]/50 focus-visible:ring-offset-1 dark:focus-visible:ring-[#3b82f6]/50 dark:focus-visible:ring-offset-[#0b0d14]',
          'disabled:opacity-40 disabled:pointer-events-none cursor-pointer active:scale-[0.98]',
          variants[variant],
          sizes[size],
          className
        )}
        {...props}
      >
        {icon && <span className="shrink-0">{icon}</span>}
        {children}
      </button>
    );
  }
);
Button.displayName = 'Button';

export function Surface({
  className,
  hover = false,
  variant = 'default',
  children,
  ...props
}: React.HTMLAttributes<HTMLDivElement> & {
  className?: string;
  hover?: boolean;
  variant?: 'default' | 'elevated' | 'inset';
  children: React.ReactNode;
}) {
  const variantClasses =
    variant === 'elevated'
      ? 'bg-white dark:bg-[#141a27] border-[#0f172a]/[0.09] dark:border-[#eef2f8]/[0.1] shadow-[0_2px_4px_rgba(15,23,42,0.04),0_12px_28px_-12px_rgba(15,23,42,0.08)] dark:shadow-[0_12px_32px_-12px_rgba(0,0,0,0.65),inset_0_1px_0_rgba(255,255,255,0.06)]'
      : variant === 'inset'
        ? 'bg-[#f4f6f9] dark:bg-[#0b0e16] border-[#0f172a]/[0.08] dark:border-[#eef2f8]/[0.08]'
        : 'bg-white dark:bg-[#121722] border-[#0f172a]/[0.08] dark:border-[#eef2f8]/[0.08] shadow-[0_1px_2px_rgba(15,23,42,0.04),0_4px_12px_-6px_rgba(15,23,42,0.05)] dark:shadow-[0_8px_20px_-10px_rgba(0,0,0,0.55),inset_0_1px_0_rgba(255,255,255,0.04)]';

  return (
    <div
      className={cn(
        'border rounded-xl min-w-0',
        variantClasses,
        hover &&
          'transition-[border-color,background-color,box-shadow] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] hover:border-[#0f172a]/[0.16] dark:hover:border-[#eef2f8]/[0.16]',
        className
      )}
      {...props}
    >
      {children}
    </div>
  );
}

export function Badge({
  variant = 'neutral',
  className,
  dot,
  children,
}: {
  variant?: 'neutral' | 'blue' | 'emerald' | 'amber' | 'rose' | 'purple';
  className?: string;
  dot?: boolean;
  children: React.ReactNode;
}) {
  const styles = {
    neutral:
      'bg-[#ebeef4] text-[#475569] border-[#0f172a]/[0.08] dark:bg-[#19202e] dark:text-[#9aa5b8] dark:border-[#eef2f8]/[0.08]',
    blue:
      'bg-[#eff6ff] text-[#1d4ed8] border-[#2563eb]/20 dark:bg-[#2563eb]/15 dark:text-[#93c5fd] dark:border-[#3b82f6]/25',
    emerald:
      'bg-[#ecfdf5] text-[#047857] border-[#10b981]/20 dark:bg-[#10b981]/12 dark:text-[#34d399] dark:border-[#34d399]/25',
    amber:
      'bg-[#fffbeb] text-[#b45309] border-[#d97706]/20 dark:bg-[#d97706]/12 dark:text-[#fbbf24] dark:border-[#d97706]/25',
    rose:
      'bg-[#fef2f2] text-[#dc2626] border-[#dc2626]/20 dark:bg-[#e5484d]/12 dark:text-[#f87171] dark:border-[#e5484d]/25',
    purple:
      'bg-[#ebeef4] text-[#475569] border-[#0f172a]/[0.08] dark:bg-[#19202e] dark:text-[#9aa5b8] dark:border-[#eef2f8]/[0.08]',
  };

  const dotColors = {
    neutral: 'bg-[#64748b] dark:bg-[#6e7b91]',
    blue: 'bg-[#2563eb] dark:bg-[#3b82f6]',
    emerald: 'bg-[#047857] dark:bg-[#34d399]',
    amber: 'bg-[#b45309] dark:bg-[#fbbf24]',
    rose: 'bg-[#dc2626] dark:bg-[#f87171]',
    purple: 'bg-[#64748b] dark:bg-[#6e7b91]',
  };

  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 px-2 py-0.5 rounded text-xs font-normal border tabular-nums leading-4 shrink-0',
        styles[variant],
        className
      )}
    >
      {dot && <span className={cn('w-1.5 h-1.5 rounded-full shrink-0', dotColors[variant])} />}
      {children}
    </span>
  );
}

export function Keycap({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <kbd
      className={cn(
        'inline-flex items-center justify-center min-w-5 h-5 px-1.5 text-[11px] font-mono font-normal rounded border leading-none',
        'bg-[#ebeef4] text-[#475569] border-[#0f172a]/[0.08] dark:bg-[#19202e] dark:text-[#9aa5b8] dark:border-[#eef2f8]/[0.08]',
        className
      )}
    >
      {children}
    </kbd>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return (
    <div
      className={cn(
        'rounded-lg bg-[#0f172a]/[0.05] dark:bg-[#eef2f8]/[0.06]',
        className
      )}
    />
  );
}
