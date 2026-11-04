import { ReactNode } from 'react';

export default function ChatHeader({
  title,
  children,
}: {
  title: string;
  children?: ReactNode;
}) {
  return (
    <div className="border-border flex items-center justify-between gap-4 border-b px-6 py-4 text-[15px] font-semibold text-white">
      {title}
      {children}
    </div>
  );
}
