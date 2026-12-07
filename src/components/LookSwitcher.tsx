import { useId } from 'react';
import { motion } from 'motion/react';
import { Clock, Moon, Sun } from 'lucide-react';
import { THEME_OPTIONS } from '../data/seedWorkspace';
import type { ResolvedTheme, ThemePreference } from '../types/familyos';

interface LookSwitcherProps {
  preference: ThemePreference;
  resolvedTheme: ResolvedTheme;
  onChange: (preference: ThemePreference) => void;
}

export function LookSwitcher({
  preference,
  resolvedTheme,
  onChange,
}: LookSwitcherProps) {
  const pillId = useId();

  return (
    <div
      className="inline-flex items-center gap-0.5 p-1 glass-surface rounded-full shrink-0"
      role="group"
      aria-label="Day and night appearance"
    >
      {THEME_OPTIONS.map((item) => {
        const active = item.id === preference;
        const Icon =
          item.id === 'day' ? Sun : item.id === 'night' ? Moon : Clock;
        const title =
          item.id === 'auto'
            ? `Auto by local time (currently ${resolvedTheme === 'day' ? 'Day' : 'Night'})`
            : `${item.label} mode`;

        return (
          <button
            key={item.id}
            type="button"
            onClick={() => onChange(item.id)}
            aria-label={title}
            title={title}
            aria-pressed={active}
            className="relative px-2 sm:px-2.5 py-1.5 sm:py-1 rounded-full text-xs inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
            style={{
              color: active ? 'var(--accent-ink)' : 'var(--mute)',
            }}
          >
            {active && (
              <motion.span
                layoutId={`theme-pill-${pillId}`}
                transition={{ duration: 0.52, ease: [0.16, 1, 0.3, 1] }}
                className="absolute inset-0 rounded-full"
                style={{
                  background:
                    'linear-gradient(180deg, rgba(255, 255, 255, 0.24) 0%, rgba(255, 255, 255, 0) 58%), var(--accent)',
                }}
                aria-hidden="true"
              />
            )}
            <Icon className="w-3.5 h-3.5 relative z-10 shrink-0" aria-hidden="true" />
            <span className="hidden sm:inline relative z-10 font-medium">{item.label}</span>
          </button>
        );
      })}
    </div>
  );
}
