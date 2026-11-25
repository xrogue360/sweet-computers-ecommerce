import * as React from 'react';
import * as D from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import { cn } from '@/lib/utils';

export const Dialog = D.Root;
export const DialogTrigger = D.Trigger;
export const DialogClose = D.Close;

export function DialogContent({
  title,
  description,
  className,
  children,
}: {
  title: string;
  description?: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <D.Portal>
      <D.Overlay className="fixed inset-0 z-50 bg-navy/60 backdrop-blur-sm" />
      <D.Content
        className={cn(
          'fixed left-1/2 top-1/2 z-50 max-h-[92dvh] w-[calc(100%-1.5rem)] max-w-3xl -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-xl border bg-background p-5 shadow-2xl outline-none sm:p-6',
          className,
        )}
        aria-describedby={description ? undefined : undefined}
      >
        <D.Title className="sr-only">{title}</D.Title>
        {description && <D.Description className="sr-only">{description}</D.Description>}
        <D.Close className="absolute right-3 top-3 z-10 grid size-9 place-items-center rounded-md bg-background/80 hover:bg-muted" aria-label="Close">
          <X className="size-5" />
        </D.Close>
        {children}
      </D.Content>
    </D.Portal>
  );
}
