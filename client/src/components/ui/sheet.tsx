import * as React from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import { cn } from '@/lib/utils';

export const Sheet = Dialog.Root;
export const SheetTrigger = Dialog.Trigger;
export const SheetClose = Dialog.Close;

/** Slide-in panel (mobile menu). Radix handles focus trap, Esc and scroll lock. */
export function SheetContent({
  side = 'left',
  title,
  className,
  children,
}: {
  side?: 'left' | 'right';
  title: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <Dialog.Portal>
      <Dialog.Overlay className="fixed inset-0 z-50 bg-navy/60 backdrop-blur-sm" />
      <Dialog.Content
        className={cn(
          'fixed inset-y-0 z-50 flex w-[86%] max-w-sm flex-col bg-background shadow-2xl outline-none',
          side === 'left' ? 'left-0' : 'right-0',
          className,
        )}
        aria-describedby={undefined}
      >
        <div className="flex items-center justify-between border-b px-4 py-3">
          <Dialog.Title className="text-base font-semibold">{title}</Dialog.Title>
          <Dialog.Close className="grid size-10 place-items-center rounded-md hover:bg-muted" aria-label="Close menu">
            <X className="size-5" />
          </Dialog.Close>
        </div>
        <div className="flex-1 overflow-y-auto">{children}</div>
      </Dialog.Content>
    </Dialog.Portal>
  );
}
