'use client';

interface VoiceModeToggleProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
}

export default function VoiceModeToggle({
  checked,
  onChange,
  disabled = false,
}: VoiceModeToggleProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      disabled={disabled}
      className="text-muted flex cursor-pointer items-center gap-2.5 text-xs disabled:cursor-not-allowed disabled:opacity-60"
    >
      <span
        className={`relative h-5 w-9 rounded-full transition-colors ${
          checked ? 'bg-accent' : 'bg-border-strong'
        }`}
      >
        <span
          className={`absolute top-0.5 left-0.5 size-4 rounded-full bg-white transition-transform ${
            checked ? 'translate-x-4' : ''
          }`}
        />
      </span>
      Voice mode
    </button>
  );
}
