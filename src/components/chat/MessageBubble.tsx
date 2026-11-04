import {
  CHAT_MESSAGE_MODES,
  ChatMessageModeType,
  ChatMessageRoleType,
} from '@/types/chat';
import MicIcon from './MicIcon';

interface MessageBubbleProps {
  role: ChatMessageRoleType;
  content: string;
  contentHtml: string | null;
  // Voice-mode questions get a small mic marker.
  mode?: ChatMessageModeType;
  // Shows a ▶ that replays this answer.
  onReadAloud?: () => void;
  isReadAloudDisabled?: boolean;
  // Omitted for optimistic messages that have no server timestamp yet.
  createdAt?: string;
}

const wrapperClass = {
  user: 'items-end self-end',
  assistant: 'self-start',
};

const bubbleClass = {
  user: 'rounded-br-sm bg-accent text-white',
  assistant: 'rounded-bl-sm bg-surface text-fg',
};

export default function MessageBubble({
  role,
  content,
  contentHtml,
  mode,
  createdAt,
  onReadAloud,
  isReadAloudDisabled = false,
}: MessageBubbleProps) {
  const isVoiceQuestion = role === 'user' && mode === CHAT_MESSAGE_MODES.VOICE;

  return (
    <div className={`flex max-w-[75%] flex-col gap-1 ${wrapperClass[role]}`}>
      <div
        className={`rounded-xl px-4 py-3 text-sm leading-[1.6] ${bubbleClass[role]}`}
      >
        {role === 'assistant' && contentHtml ? (
          // The backend html-escapes the answer text before adding tags.
          <div
            className="answer-content"
            dangerouslySetInnerHTML={{ __html: contentHtml }}
          />
        ) : (
          <div className="whitespace-pre-wrap">{content}</div>
        )}
      </div>
      {/* A pending question has no timestamp yet, but may have the marker. */}
      {(createdAt || isVoiceQuestion || onReadAloud) && (
        <span className="text-ghost flex items-center gap-1 px-1 text-[11px]">
          {isVoiceQuestion && (
            <span title="Asked in voice mode" className="flex items-center">
              <MicIcon className="size-3" />
              <span className="sr-only">Asked in voice mode</span>
            </span>
          )}
          {createdAt &&
            new Date(createdAt).toLocaleTimeString([], {
              hour: '2-digit',
              minute: '2-digit',
            })}
          {onReadAloud && (
            <button
              type="button"
              onClick={onReadAloud}
              disabled={isReadAloudDisabled}
              aria-label="Read aloud"
              title="Read aloud"
              className="enabled:hover:text-fg cursor-pointer px-1 disabled:cursor-not-allowed disabled:opacity-60"
            >
              ▶
            </button>
          )}
        </span>
      )}
    </div>
  );
}
