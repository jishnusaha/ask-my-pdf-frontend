'use client';

import { ReactNode, useEffect, useRef, useState } from 'react';

interface MessageInputProps {
  onSend: (question: string) => void;
  // Locks the text field and Send, not only Send.
  disabled?: boolean;
  placeholder?: string;
  children?: ReactNode;
}

export default function MessageInput({
  onSend,
  disabled = false,
  placeholder = 'Ask a question...',
  children,
}: MessageInputProps) {
  const [value, setValue] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  // Whether the turn that locked the field was started from it. A turn started
  // from the mic must not take focus at the end: on a phone that would pop up
  // the keyboard after every spoken answer.
  const shouldRefocusRef = useRef(false);

  // A disabled field cannot keep focus, so take it back when the lock lifts
  // and the user can type the next question right away.
  useEffect(() => {
    if (disabled || !shouldRefocusRef.current) return;
    shouldRefocusRef.current = false;
    inputRef.current?.focus();
  }, [disabled]);

  function send() {
    const question = value.trim();
    if (!question || disabled) return;
    shouldRefocusRef.current = true;
    onSend(question);
    setValue('');
    inputRef.current?.focus();
  }

  return (
    <div className="border-border flex gap-2.5 border-t px-6 py-4">
      {children}
      <input
        ref={inputRef}
        type="text"
        value={value}
        onChange={e => setValue(e.target.value)}
        onKeyDown={e => {
          if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            send();
          }
        }}
        disabled={disabled}
        placeholder={placeholder}
        autoFocus
        className="border-border-strong bg-surface text-fg focus:border-accent flex-1 rounded-[10px] border px-4 py-3 text-sm outline-none disabled:cursor-not-allowed disabled:opacity-60"
      />
      <button
        type="button"
        onClick={send}
        disabled={disabled}
        className="bg-accent enabled:hover:bg-accent-hover cursor-pointer rounded-[10px] px-5 py-3 text-sm text-white disabled:cursor-not-allowed disabled:opacity-60"
      >
        Send
      </button>
    </div>
  );
}
