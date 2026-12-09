'use client';

import { useEffect, useRef } from 'react';
import { ChatMessageModeType, IChatMessage } from '@/types/chat';
import MessageBubble from './MessageBubble';
import MessageListSkeleton from './MessageListSkeleton';
import ThinkingIndicator from './ThinkingIndicator';

// How far from the bottom (px) the list still counts as scrolled to the bottom.
const NEAR_BOTTOM_PX = 40;

interface MessageListProps {
  messages: IChatMessage[];
  // True while the history is first loading, so the empty state doesn't flash.
  isLoading?: boolean;
  pendingQuestion?: string | null;
  // The mode the pending question was asked in, for its voice marker.
  pendingMode?: ChatMessageModeType | null;
  // The answer streamed so far, shown as plain text until the saved
  // (server-rendered) message replaces it.
  streamingAnswer?: string | null;
  isThinking?: boolean;
  error?: string | null;
  // Replays a saved answer; omitted when the browser can't speak.
  onReadAloud?: (content: string) => void;
  isReadAloudDisabled?: boolean;
}

export default function MessageList({
  messages,
  isLoading,
  pendingQuestion,
  pendingMode,
  streamingAnswer,
  isThinking,
  error,
  onReadAloud,
  isReadAloudDisabled,
}: MessageListProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  // Whether new content scrolls the list down. Turned off once the user
  // scrolls up to read, so a growing answer doesn't pull them back down.
  const stickToBottomRef = useRef(true);

  // Declared before the scroll effect on purpose: effects run in order, so a
  // new question forces the flag on before the scroll effect reads it.
  useEffect(() => {
    if (pendingQuestion) stickToBottomRef.current = true;
  }, [pendingQuestion]);

  useEffect(() => {
    const el = containerRef.current;
    if (el && stickToBottomRef.current) el.scrollTop = el.scrollHeight;
  }, [messages, pendingQuestion, streamingAnswer, isThinking, error]);

  const hasStreamingAnswer = typeof streamingAnswer === 'string';
  const isEmpty =
    !isLoading &&
    messages.length === 0 &&
    !pendingQuestion &&
    !hasStreamingAnswer &&
    !isThinking &&
    !error;

  return (
    // `relative` keeps absolutely positioned content (e.g. the voice marker's
    // `sr-only` label) inside this scroller. Without it, such content is placed
    // against the viewport, so a long history stretches the document below the
    // screen and scrolling past the list's end slides the whole app up.
    <div
      ref={containerRef}
      onScroll={e => {
        const el = e.currentTarget;
        stickToBottomRef.current =
          el.scrollHeight - el.scrollTop - el.clientHeight < NEAR_BOTTOM_PX;
      }}
      className="relative flex flex-1 flex-col gap-4 overflow-y-auto p-6"
    >
      {isLoading && <MessageListSkeleton />}
      {isEmpty && (
        <div className="text-ghost flex flex-1 items-center justify-center text-sm">
          Ask your first question about this PDF
        </div>
      )}
      {messages.map(message => (
        <MessageBubble
          key={message.id}
          role={message.role}
          content={message.content}
          contentHtml={message.content_html}
          mode={message.mode}
          // Saved answers only: not the streaming bubble or an error.
          onReadAloud={
            onReadAloud && message.role === 'assistant'
              ? () => onReadAloud(message.content)
              : undefined
          }
          isReadAloudDisabled={isReadAloudDisabled}
          createdAt={message.created_at}
        />
      ))}
      {pendingQuestion && (
        <MessageBubble
          role="user"
          content={pendingQuestion}
          contentHtml={null}
          mode={pendingMode ?? undefined}
        />
      )}
      {hasStreamingAnswer && (
        <MessageBubble
          role="assistant"
          content={streamingAnswer}
          contentHtml={null}
        />
      )}
      {isThinking && <ThinkingIndicator />}
      {error && (
        <MessageBubble
          role="assistant"
          content={`Error: ${error}`}
          contentHtml={null}
        />
      )}
    </div>
  );
}
