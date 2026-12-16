"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";
import { Button } from "./ui";

export function OptionReview({title,children,action,onConfirm,onCancel}: {
  title: string; children: ReactNode; action: string; onConfirm: () => void; onCancel: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => { dialog.current?.showModal(); }, []);
  return <dialog ref={dialog} aria-labelledby={id} onCancel={onCancel}
    className="fixed inset-0 m-auto bg-[var(--color-surface)] text-[var(--color-text)] backdrop:bg-black/70 border border-[var(--color-line)] rounded-xl p-5 w-[calc(100%-2rem)] max-w-lg dialog-h text-left whitespace-normal">
    <h2 id={id} className="text-lg font-bold">{title}</h2>
    <div className="my-4 space-y-2 text-sm">{children}</div>
    <div className="dialog-footer flex justify-end gap-2">
      <Button variant="ghost" onClick={onCancel}>Cancel</Button>
      <Button writes variant="primary" onClick={onConfirm}>{action}</Button>
    </div>
  </dialog>;
}
