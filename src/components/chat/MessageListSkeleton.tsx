import { ChatMessageRoleType } from '@/types/chat';

interface SkeletonMessage {
  role: ChatMessageRoleType;
  width: string;
  lines: string[];
}

// Varied widths and line counts so the placeholder reads like a conversation.
const SKELETON_MESSAGES: SkeletonMessage[] = [
  { role: 'user', width: 'w-[36%]', lines: ['w-full'] },
  {
    role: 'assistant',
    width: 'w-[64%]',
    lines: ['w-full', 'w-11/12', 'w-full', 'w-7/12'],
  },
  { role: 'user', width: 'w-[24%]', lines: ['w-full'] },
  {
    role: 'assistant',
    width: 'w-[70%]',
    lines: ['w-full', 'w-5/6', 'w-2/5'],
  },
  { role: 'user', width: 'w-[44%]', lines: ['w-full'] },
  { role: 'assistant', width: 'w-[52%]', lines: ['w-full', 'w-3/4'] },
];

const wrapperClass = {
  user: 'items-end self-end',
  assistant: 'self-start',
};

const bubbleClass = {
  user: 'rounded-br-sm',
  assistant: 'rounded-bl-sm',
};

// User bars hang off the right edge, so they use shimmer-end: with
// --shimmer-to set to the list width (100cqw), the band stays in step across
// both sides.
const shimmerClass = {
  user: 'shimmer-end',
  assistant: 'shimmer',
};

// Mirrors MessageBubble's geometry (bubble padding, text line height, the
// small meta line under it), so the history fills in without a jump. The
// per-row delay tilts the band into a wave, and the mask fades the rows out
// towards the bottom.
export default function MessageListSkeleton() {
  return (
    <div
      role="status"
      aria-label="Loading messages"
      className="@container flex min-h-0 flex-1 flex-col gap-4 overflow-hidden mask-b-from-60% [--shimmer-duration:2s] [--shimmer-to:100cqw]"
    >
      {SKELETON_MESSAGES.map(({ role, width, lines }, index) => {
        const delay = { animationDelay: `${index * 80}ms` };
        return (
          <div
            key={index}
            aria-hidden
            className={`flex flex-col gap-1 ${width} ${wrapperClass[role]}`}
          >
            <div
              className={`bg-surface w-full rounded-xl px-4 py-3 text-sm leading-[1.6] ${bubbleClass[role]}`}
            >
              {lines.map((lineWidth, lineIndex) => (
                <div key={lineIndex} className="flex h-lh items-center">
                  <div
                    className={`bg-border-strong h-2.5 rounded-full ${lineWidth} ${shimmerClass[role]}`}
                    style={delay}
                  />
                </div>
              ))}
            </div>
            <div className="flex h-4 items-center px-1">
              <div
                className={`bg-surface h-2 w-10 rounded-full ${shimmerClass[role]}`}
                style={delay}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
}
