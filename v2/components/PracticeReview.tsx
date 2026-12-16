"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";
import { Button } from "./ui";

export function PracticeReview({ title, children, waiver, blocked, onCancel, onConfirm }: {
  title: string;
  children: ReactNode;
  waiver?: boolean;
  blocked?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog ref={ref} aria-labelledby={id} onCancel={onCancel}
      className="fixed inset-0 m-auto w-[calc(100%-2rem)] max-w-md dialog-h contract-review rounded-xl border border-[var(--color-line)] bg-[var(--color-surface)] text-[var(--color-text)] backdrop:bg-black/70 text-left whitespace-normal">
      <div className="overflow-y-auto p-5 space-y-3 text-sm leading-relaxed">
        <h2 id={id} className="text-lg font-semibold">{title}</h2>
        {children}
      </div>
      <div className="dialog-footer flex flex-wrap gap-2 justify-end">
        <Button onClick={onCancel}>Cancel</Button>
        {!blocked && <Button writes variant={waiver ? "danger" : "primary"} onClick={onConfirm}>
          {waiver ? "Confirm waiver" : "Confirm PS signing"}
        </Button>}
      </div>
    </dialog>
  );
}
