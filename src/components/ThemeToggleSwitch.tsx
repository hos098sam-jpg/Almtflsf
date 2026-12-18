import React from 'react';
import { Sun, Moon } from 'lucide-react';

interface ThemeToggleSwitchProps {
  theme?: 'light' | 'dark';
  onToggle: () => void;
  ariaLabel?: string;
  title?: string;
  className?: string;
}

export const ThemeToggleSwitch: React.FC<ThemeToggleSwitchProps> = ({
  theme = 'light',
  onToggle,
  ariaLabel,
  title,
  className = '',
}) => {
  const isDark = theme === 'dark';
  const defaultLabel = isDark ? 'التبديل إلى الوضع النهاري' : 'التبديل إلى الوضع الليلي';

  return (
    <button
      type="button"
      role="switch"
      dir="ltr"
      aria-checked={isDark}
      onClick={onToggle}
      aria-label={ariaLabel || defaultLabel}
      title={title || ariaLabel || defaultLabel}
      className={`relative inline-flex h-8 w-16 shrink-0 cursor-pointer items-center justify-between rounded-full border px-[3px] transition-colors duration-300 ${
        isDark
          ? 'border-neutral-300 bg-neutral-200'
          : 'border-neutral-700 bg-[#18181D]'
      } ${className}`.trim()}
    >
      <span
        aria-hidden="true"
        className={`pointer-events-none absolute top-[3px] left-[3px] h-6 w-6 rounded-full shadow-sm transition-transform duration-300 ease-out ${
          isDark
            ? 'translate-x-8 bg-[#151515]'
            : 'translate-x-0 bg-amber-400'
        }`}
      />
      <span className="relative z-10 flex h-6 w-6 items-center justify-center">
        <Sun
          className={`h-3.5 w-3.5 transition-colors duration-300 ${
            isDark ? 'text-amber-500/80' : 'text-[#151515]'
          }`}
        />
      </span>
      <span className="relative z-10 flex h-6 w-6 items-center justify-center">
        <Moon
          className={`h-3.5 w-3.5 transition-colors duration-300 ${
            isDark ? 'text-white' : 'text-neutral-400'
          }`}
        />
      </span>
    </button>
  );
};
