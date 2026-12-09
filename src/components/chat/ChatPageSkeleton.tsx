import ChatHeader from './ChatHeader';
import MessageListSkeleton from './MessageListSkeleton';

// The chat route's Suspense fallback while `params` resolves. It has the same
// layout as ChatView, so the switch doesn't jump: the heights mirror
// ChatHeader, ReuploadBar and MessageInput, so keep them in sync if those
// change.
export default function ChatPageSkeleton() {
  return (
    <div className="flex flex-1 flex-col overflow-hidden">
      <ChatHeader title={null} />
      {/* ReuploadBar: py-2 around a 28px row. */}
      <div className="border-border border-b px-6 py-2">
        <div className="h-7" />
      </div>
      {/* MessageList's padding. */}
      <div className="flex flex-1 flex-col overflow-hidden p-6">
        <MessageListSkeleton />
      </div>
      {/* MessageInput: py-4 around a 46px field. */}
      <div className="border-border border-t px-6 py-4">
        <div className="border-border-strong bg-surface h-11.5 rounded-[10px] border" />
      </div>
    </div>
  );
}
