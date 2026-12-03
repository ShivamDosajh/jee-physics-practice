"use client";

import * as React from "react";
import { cn } from "@/lib/utils";

/**
 * Modal dialog built on the native <dialog> element: focus trapping, Escape to close
 * and the backdrop come from the browser.
 */
export function Dialog({
  open,
  onClose,
  title,
  children,
  className,
  dismissible = true,
}: {
  open: boolean;
  onClose?: () => void;
  title: string;
  children: React.ReactNode;
  className?: string;
  dismissible?: boolean;
}) {
  const ref = React.useRef<HTMLDialogElement>(null);
  const titleId = React.useId();

  React.useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (open && !el.open) el.showModal();
    if (!open && el.open) el.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onCancel={(e) => {
        if (!dismissible) e.preventDefault();
        else onClose?.();
      }}
      onClose={() => onClose?.()}
      className={cn(
        "m-auto w-[calc(100%-2rem)] max-w-md rounded-lg border bg-card p-6 text-card-foreground shadow-lg",
        className,
      )}
    >
      {open && (
        <>
          <h2 id={titleId} className="mb-3 text-lg font-semibold">
            {title}
          </h2>
          {children}
        </>
      )}
    </dialog>
  );
}
