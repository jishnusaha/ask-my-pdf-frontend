import { ReactNode } from 'react';

export default function ChatHeader({
  title,
  children,
}: {
  // null means the title is still loading: a shimmer bar stands in for it.
  title: string | null;
  children?: ReactNode;
}) {
  return (
    <div className="border-border flex items-center justify-between gap-4 border-b px-6 py-4 text-[15px] font-semibold text-white">
      {title ?? (
        // h-lh keeps the header at the height of a real title line.
        <span aria-hidden className="flex h-lh items-center">
          <span className="shimmer bg-surface h-3.5 w-48 rounded-full" />
        </span>
      )}
      {children}
    </div>
  );
}
