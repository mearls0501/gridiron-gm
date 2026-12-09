/**
 * Column priority for the shared Table. A phone has room for a name, two or
 * three numbers and the row's action; everything else waits for a wider
 * screen. Pure: the Table turns the result into data attributes that
 * `globals.css` reads.
 *
 *   key    always shown
 *   sm     shown from 640px (hidden on a phone)
 *   lg     shown from 1024px (hidden on a phone and a tablet)
 */
export type ColumnPriority = "key" | "sm" | "lg";

/** `globals.css` carries hide rules for columns 1..MAX_HIDEABLE_COLUMN. */
export const MAX_HIDEABLE_COLUMN = 16;

export interface HiddenColumns {
  /** 1-based column indexes hidden below 640px, space-separated (`~=` matching). */
  phone: string;
  /** 1-based column indexes hidden below 1024px. */
  tablet: string;
}

export function hiddenColumns(cols: readonly ColumnPriority[] | undefined): HiddenColumns {
  const phone: number[] = [];
  const tablet: number[] = [];
  (cols ?? []).forEach((c, i) => {
    const n = i + 1;
    // The first column is the row's name; it never hides, whatever it is tagged.
    if (n === 1 || n > MAX_HIDEABLE_COLUMN) return;
    if (c === "sm" || c === "lg") phone.push(n);
    if (c === "lg") tablet.push(n);
  });
  return { phone: phone.join(" "), tablet: tablet.join(" ") };
}

/** Which edges have more columns behind them; drives the scroll cue. */
export function scrollEdges(scrollLeft: number, scrollWidth: number, clientWidth: number): {
  left: boolean; right: boolean;
} {
  const slack = scrollWidth - clientWidth;
  if (slack <= 1) return { left: false, right: false };
  // Safari reports fractional and sometimes negative positions while bouncing.
  const x = Math.max(0, Math.min(slack, scrollLeft));
  return { left: x > 1, right: x < slack - 1 };
}
