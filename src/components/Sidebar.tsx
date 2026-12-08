'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { CHAT_LIST_LIMIT } from '@/constants/chat';
import { useGetChatListQuery } from '@/store/services/api';
import { IChat } from '@/types/chat';

interface ChatListItemProps {
  chat: IChat;
  isActive: boolean;
}

function ChatListItem({ chat, isActive }: ChatListItemProps) {
  const date = new Date(chat.created_at).toLocaleDateString('en-US', {
    month: 'short',
    day: '2-digit',
    year: 'numeric',
  });

  return (
    <Link
      href={`/chats/${chat.id}`}
      className={`hover:bg-surface mb-0.5 block truncate rounded-lg px-3 py-2.5 text-sm hover:text-white ${
        isActive ? 'bg-surface text-white' : 'text-fg-soft'
      }`}
    >
      {chat.title}
      <span className="text-faint mt-0.5 block text-[11px]">{date}</span>
    </Link>
  );
}

// Varied title lengths so the placeholder reads like a real chat list.
const SKELETON_TITLE_WIDTHS = [
  'w-4/5',
  'w-3/5',
  'w-11/12',
  'w-2/3',
  'w-3/4',
  'w-1/2',
  'w-5/6',
  'w-7/12',
];

const skeletonBarClass = 'shimmer rounded-full bg-surface';

// Same box as ChatListItem (padding, a 20px title line, a date line), so the
// list fills in without a jump. The per-row delay tilts the band into a wave,
// and the mask fades the rows out towards the bottom.
function ChatListSkeleton() {
  return (
    <div role="status" aria-label="Loading chats" className="mask-b-from-40%">
      {SKELETON_TITLE_WIDTHS.map((width, index) => {
        const delay = { animationDelay: `${index * 80}ms` };
        return (
          <div key={width} aria-hidden className="mb-0.5 px-3 py-2.5">
            <div className="flex h-5 items-center">
              <div
                className={`${skeletonBarClass} h-3 ${width}`}
                style={delay}
              />
            </div>
            <div className="mt-0.5 flex h-4 items-center">
              <div className={`${skeletonBarClass} h-2 w-18`} style={delay} />
            </div>
          </div>
        );
      })}
    </div>
  );
}

export default function Sidebar() {
  const pathname = usePathname();
  const {
    data,
    isError,
    isLoading: isLoadingChatList,
  } = useGetChatListQuery({
    limit: CHAT_LIST_LIMIT,
  });

  return (
    <aside className="bg-sidebar border-border flex w-65 min-w-65 flex-col border-r">
      <div className="border-border border-b p-4">
        <Link
          href="/"
          className="border-border-strong bg-surface text-fg hover:bg-surface-hover flex items-center gap-2 rounded-lg border p-2.5 text-left text-sm"
        >
          ✏️ New Chat
        </Link>
      </div>

      <div className="flex-1 overflow-y-auto p-2">
        {isLoadingChatList && <ChatListSkeleton />}
        {data?.results.map(chat => (
          <ChatListItem
            key={chat.id}
            chat={chat}
            isActive={pathname === `/chats/${chat.id}`}
          />
        ))}
        {isError && !data && (
          <p className="text-ghost p-3 text-[13px]">Could not load chats.</p>
        )}
        {data?.results.length === 0 && (
          <p className="text-ghost p-3 text-[13px]">No chats yet.</p>
        )}
      </div>

      {/* Attribution required by the ElevenLabs free plan. */}
      <p className="border-border text-faint border-t px-4 py-3 text-[11px]">
        Speech recognition by ElevenLabs (
        <a
          href="https://elevenlabs.io"
          target="_blank"
          rel="noopener noreferrer"
          className="hover:text-fg-soft underline"
        >
          elevenlabs.io
        </a>
        )
      </p>
    </aside>
  );
}
