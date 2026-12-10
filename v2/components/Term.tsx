"use client";

import { ReactNode, useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { GLOSSARY, type GlossaryKey } from "@/lib/view/glossary";
import { popoverPosition } from "@/lib/view/termPopover";

/**
 * A word from the glossary, inline: a dotted underline that opens a short
 * definition on tap, click, Enter/Space, or keyboard focus. Escape, a second
 * tap, a tap elsewhere, or moving focus away closes it. Nothing happens on hover alone, so a
 * phone gets exactly what a mouse does.
 *
 * The popover is portalled to <main> (or the open <dialog> it sits in) and
 * positioned fixed, so a Card's `overflow-hidden` or a scrolling table
 * cannot clip it.
 *
 * Use it on the first or most important mention of a term on a screen, not
 * every mention.
 */
export function Term({ k, children }: { k: GlossaryKey; children?: ReactNode }) {
  const entry = GLOSSARY[k];
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number; width: number } | null>(null);
  const [host, setHost] = useState<HTMLElement | null>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  const id = useId();
  const popId = `term-${id.replace(/[^a-zA-Z0-9_-]/g, "")}`;

  const place = useCallback(() => {
    const b = btn.current;
    if (!b) return;
    const r = b.getBoundingClientRect();
    const h = pop.current?.offsetHeight ?? 0;
    setPos(popoverPosition(
      { top: r.top, bottom: r.bottom, left: r.left, width: r.width },
      { width: window.innerWidth, height: window.innerHeight },
      h,
    ));
  }, []);

  useLayoutEffect(() => {
    if (!open) return;
    // Inside a modal <dialog> the rest of the page is inert and under the top
    // layer, so the popover has to live in the dialog itself.
    // Otherwise it joins <main>, so it sits inside the page's landmarks.
    setHost(btn.current?.closest("dialog") ?? btn.current?.closest("main") ?? document.body);
  }, [open]);

  // Once the popover is in the page its height is known: place it (above
  // the word when it would run off the bottom).
  useLayoutEffect(() => {
    if (open && host) place();
  }, [open, host, place]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        // Close only the popover: inside a review dialog, Escape must not
        // also cancel the dialog.
        e.preventDefault();
        e.stopPropagation();
        setOpen(false);
        btn.current?.focus();
      }
    };
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (btn.current?.contains(t) || pop.current?.contains(t)) return;
      setOpen(false);
    };
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("pointerdown", onDown);
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("pointerdown", onDown);
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [open, place]);

  // Keyboard focus opens it (a mouse or tap focus does not: the click does).
  const onFocus = () => {
    try {
      if (btn.current?.matches(":focus-visible")) setOpen(true);
    } catch { /* older engines without :focus-visible: Enter still opens it */ }
  };
  const onBlur = () => setOpen(false);

  return (
    <>
      <button
        ref={btn}
        type="button"
        className="term"
        data-term={k}
        aria-expanded={open}
        aria-controls={open ? popId : undefined}
        aria-describedby={open ? popId : undefined}
        onClick={(e) => { e.preventDefault(); e.stopPropagation(); setOpen((v) => (e.detail === 0 ? true : !v)); }}
        onFocus={onFocus}
        onBlur={onBlur}
      >
        {children ?? entry.term}
      </button>
      {open && host && createPortal(
        <div
          ref={pop}
          id={popId}
          role="tooltip"
          data-term-popover={k}
          className="term-popover"
          style={pos ? { top: pos.top, left: pos.left, width: pos.width } : { visibility: "hidden", top: 0, left: 0 }}
        >
          <div className="text-xs font-semibold text-[var(--color-text)]">{entry.term}</div>
          <p className="mt-1 text-xs leading-relaxed text-[var(--color-muted)]">{entry.definition}</p>
        </div>,
        host,
      )}
    </>
  );
}
