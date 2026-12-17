"use client";

import Link from "next/link";
import { Children, Fragment, ReactElement, ReactNode, isValidElement, useEffect, useRef } from "react";
import { Player, Position, Team } from "@/lib/core/types";
import { FRANCHISES } from "@/lib/core/names";
import { ovrTier } from "@/lib/core/ratings";
import { ColumnPriority, hiddenColumns, scrollEdges } from "@/lib/view/tableColumns";
import { READ_ONLY_HINT, useGame } from "@/lib/store/game";

/** Shared primitives. Every page composes these so the app reads as one product. */

export function cx(...parts: (string | false | null | undefined)[]): string {
  return parts.filter(Boolean).join(" ");
}

// ---------------------------------------------------------------------------

export function Card({
  id, title, subtitle, actions, children, className, padded = true,
}: {
  id?: string; title?: ReactNode; subtitle?: ReactNode; actions?: ReactNode;
  children: ReactNode; className?: string; padded?: boolean;
}) {
  return (
    <section
      id={id}
      className={cx(
        "bg-[var(--color-surface)] border border-[var(--color-line)] rounded-xl overflow-hidden",
        className
      )}
    >
      {(title || actions) && (
        <header className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 px-4 py-3 border-b border-[var(--color-line-soft)]">
          {/* Titles and subtitles wrap: they often carry the explanation. On a
              phone a long title pushes the actions onto their own line. */}
          <div className="min-w-0 flex-1 basis-56">
            {title && <h2 className="text-base font-semibold leading-snug tracking-tight break-words">{title}</h2>}
            {subtitle && <p className="text-xs text-[var(--color-muted)] mt-1 leading-relaxed break-words">{subtitle}</p>}
          </div>
          {actions && <div className="flex flex-wrap items-center gap-2 shrink-0">{actions}</div>}
        </header>
      )}
      <div className={padded ? "p-4" : ""}>{children}</div>
    </section>
  );
}

export function Button({
  children, onClick, href, variant = "default", size = "md", disabled, title, type = "button", className,
  ariaExpanded, ariaHaspopup, pressed, writes,
}: {
  ariaExpanded?: boolean; ariaHaspopup?: "menu";
  /**
   * The click changes the franchise (or opens the review that does). In a
   * read-only tab (another tab owns the save) the button is disabled and
   * says why, instead of looking live and doing nothing (playtest 3 m7).
   */
  writes?: boolean;
  /**
   * A toggle or one choice of a segmented set (run / balanced / pass). The
   * chosen one is marked as selected (info), never as a primary action.
   */
  pressed?: boolean;
  children: ReactNode; onClick?: () => void; href?: string;
  variant?: "default" | "primary" | "ghost" | "danger";
  size?: "sm" | "md" | "lg";
  disabled?: boolean; title?: string; type?: "button" | "submit"; className?: string;
}) {
  /*
   * One hierarchy everywhere:
   *   primary  the one action a view exists for (at most one per view, usually the phase action)
   *   default  secondary actions and row actions: filled surface, visible border
   *   ghost    tertiary (Cancel, Show more, Dismiss): no fill, but a border and
   *            link-coloured text so it still reads as something to press
   *   danger   destructive
   */
  const variants = {
    default: "bg-[var(--color-surface-2)] hover:bg-[var(--color-surface-3)] border-[var(--color-line)] text-[var(--color-text)]",
    primary: "bg-[var(--color-accent)] hover:brightness-110 border-transparent text-[#06101f] font-semibold disabled:bg-[var(--color-surface-3)] disabled:text-[var(--color-muted)] disabled:border-[var(--color-line)] disabled:hover:brightness-100",
    ghost: "bg-transparent hover:bg-[var(--color-surface-2)] border-[var(--color-line)] text-[var(--color-info)] hover:text-[var(--color-text)]",
    danger: "bg-transparent hover:bg-[var(--color-danger-bg)] border-[#5a2c2c] text-[var(--color-danger)]",
  };
  const sizes = { sm: "px-2.5 py-1 text-xs", md: "px-3.5 py-1.5 text-sm", lg: "px-5 py-2.5 text-sm" };
  const readOnly = useGame((s) => s.readOnly);
  const locked = !!writes && readOnly;
  if (locked) {
    disabled = true;
    title = READ_ONLY_HINT;
  }
  const cls = cx(
    "border rounded-lg transition-colors disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer",
    pressed
      ? "bg-[var(--color-info-bg)] border-[var(--color-accent)] text-[var(--color-text)] font-medium"
      : variants[variant],
    sizes[size], className
  );
  if (href && !disabled) {
    return (
      <Link href={href} title={title} className={cx("inline-block", cls)} onClick={onClick}>
        {children}
      </Link>
    );
  }
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      title={title}
      aria-expanded={ariaExpanded}
      aria-haspopup={ariaHaspopup}
      aria-pressed={pressed}
      data-read-only-locked={locked ? "" : undefined}
      className={cls}
    >
      {children}
    </button>
  );
}

/**
 * Semantic tones (see the tokens in globals.css). `good` / `warn` / `bad` /
 * `accent` are the older names for success / warning / danger / info.
 */
export type Tone =
  | "success" | "warning" | "danger" | "info" | "neutral"
  | "good" | "warn" | "bad" | "accent" | "default";

function semantic(tone: Tone | undefined): "success" | "warning" | "danger" | "info" | "neutral" {
  switch (tone) {
    case "success": case "good": return "success";
    case "warning": case "warn": return "warning";
    case "danger": case "bad": return "danger";
    case "info": case "accent": return "info";
    default: return "neutral";
  }
}

/** Text colour class for a tone; neutral is the surrounding text colour. */
export function toneText(tone: Tone | undefined): string {
  const t = semantic(tone);
  return t === "neutral" ? "" : `text-[var(--color-${t})]`;
}

export function Stat({ label, value, sub, tone }: {
  label: ReactNode; value: ReactNode; sub?: ReactNode; tone?: Tone;
}) {
  const toneClass = toneText(tone);
  return (
    <div className="bg-[var(--color-surface-2)] border border-[var(--color-line-soft)] rounded-lg px-3 py-2.5">
      <div className="text-[11px] font-semibold uppercase tracking-[0.07em] text-[var(--color-muted)]">{label}</div>
      <div className={cx("text-lg font-semibold leading-snug tnum mt-1", toneClass)}>{value}</div>
      {sub && <div className="text-xs text-[var(--color-muted)] mt-0.5">{sub}</div>}
    </div>
  );
}

/** One pill size everywhere; never wraps ("Runner-up" stays one word). */
export function Pill({ children, tone = "default", title }: {
  children: ReactNode;
  tone?: Tone;
  title?: string;
}) {
  const tones = {
    neutral: "bg-[var(--color-neutral-bg)] text-[var(--color-neutral)]",
    success: "bg-[var(--color-success-bg)] text-[var(--color-success)]",
    danger: "bg-[var(--color-danger-bg)] text-[var(--color-danger)]",
    warning: "bg-[var(--color-warning-bg)] text-[var(--color-warning)]",
    info: "bg-[var(--color-info-bg)] text-[var(--color-info)]",
  };
  return (
    <span title={title} className={cx("inline-flex items-center px-1.5 py-0.5 rounded text-[11px] font-semibold leading-4 tracking-[0.015em] whitespace-nowrap", tones[semantic(tone)])}>
      {children}
    </span>
  );
}

export function OvrBadge({ ovr, size = "md" }: { ovr: number | string; size?: "sm" | "md" }) {
  const n = typeof ovr === "number" ? ovr : NaN;
  const tier = Number.isFinite(n) ? ovrTier(n).tone : "avg";
  const colors: Record<string, string> = {
    elite: "text-[var(--color-elite)] bg-[#2a2244]",
    great: "text-[var(--color-great)] bg-[#12303f]",
    good: "text-[var(--color-ok)] bg-[#12331f]",
    avg: "text-[var(--color-avg)] bg-[var(--color-surface-3)]",
    weak: "text-[var(--color-weak)] bg-[var(--color-surface-2)]",
    poor: "text-[var(--color-poor)] bg-[var(--color-surface-2)]",
  };
  return (
    <span
      className={cx(
        "inline-flex items-center justify-center rounded font-semibold tnum whitespace-nowrap",
        colors[tier],
        size === "sm" ? "min-w-[26px] h-5 text-xs px-1" : "min-w-[32px] h-6 text-xs px-1.5"
      )}
    >
      {ovr}
    </span>
  );
}

export function PosBadge({ pos }: { pos: Position }) {
  return (
    <span className="inline-flex items-center justify-center min-w-[34px] h-5 px-1 rounded bg-[var(--color-surface-3)] text-[11px] font-semibold text-[var(--color-muted)] whitespace-nowrap">
      {pos}
    </span>
  );
}

/** WCAG relative luminance of a #rrggbb colour. */
function luminance(hex: string): number {
  const c = [1, 3, 5].map((i) => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}

function contrast(a: string, b: string): number {
  const x = luminance(a), y = luminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

/**
 * The club's badge. The letters use the club's secondary colour only when it
 * reads against the primary; a third of the league pairs two dark colours
 * (red on navy, black on purple), and those fall back to white or near-black.
 * Below 20px three letters do not fit legibly, so the badge is a colour chip
 * with the secondary as a stripe and the abbreviation left to the text beside it.
 */
/** Darken a #rrggbb colour by `f` (0..1) toward black. */
function darken(hex: string, f: number): string {
  const ch = [1, 3, 5].map((i) => Math.round(parseInt(hex.slice(i, i + 2), 16) * (1 - f)));
  return `#${ch.map((v) => v.toString(16).padStart(2, "0")).join("")}`;
}

/**
 * Letters and tile colour for a club badge that clear WCAG AA (4.5:1) at
 * badge size: the secondary when it reads, else white or near-black,
 * whichever reads better; a mid-tone primary that neither clears (white on
 * a bright blue is ~4.3) is darkened a step at a time until white does.
 */
export function teamBadgeColors(primary: string, secondary: string): { bg: string; ink: string } {
  if (contrast(primary, secondary) >= 4.5) return { bg: primary, ink: secondary };
  const dark = "#0c0e12", white = "#ffffff";
  if (contrast(primary, dark) >= 4.5 && contrast(primary, dark) >= contrast(primary, white)) return { bg: primary, ink: dark };
  let bg = primary;
  for (let i = 0; i < 12 && contrast(bg, white) < 4.5; i++) bg = darken(bg, 0.06);
  return { bg, ink: white };
}

const clubMarks = new Set<string>(FRANCHISES.map(f => f.abbr));

export function TeamMark({ team, size = 24 }: { team: Pick<Team, "abbr" | "primary" | "secondary">; size?: number }) {
  if (clubMarks.has(team.abbr)) {
    return <img className="shrink-0" src={`/teams/${team.abbr.toLowerCase()}.svg`} width={size} height={size} alt={team.abbr} />;
  }
  const { bg, ink } = teamBadgeColors(team.primary, team.secondary);
  // A dark primary disappears into the page; give those a lighter edge.
  const edge = luminance(team.primary) < 0.03 ? "#4a5364" : `${team.secondary}55`;
  if (size < 20) {
    // A stripe only has to be seen, not read, so it keeps the club's own colour
    // unless that colour is nearly the primary.
    const stripe = contrast(team.primary, team.secondary) >= 1.6 ? team.secondary : ink;
    return (
      <span
        aria-hidden
        title={team.abbr}
        className="inline-block rounded-[3px] shrink-0 overflow-hidden"
        style={{ width: size, height: size, background: team.primary, border: `1px solid ${edge}` }}
      >
        <span className="block w-full" style={{ height: "34%", marginTop: "33%", background: stripe }} />
      </span>
    );
  }
  // Three letters need about 1.3x the height at small sizes: the tile grows
  // wider rather than clipping the code ("NSH", "CMB").
  const fontSize = Math.max(9, size * 0.36);
  return (
    <span
      className="inline-flex items-center justify-center rounded font-bold shrink-0 whitespace-nowrap leading-none"
      style={{
        minWidth: size, height: size, padding: "0 2px", background: bg,
        color: ink, fontSize, letterSpacing: "-0.02em",
        border: `1px solid ${edge}`,
      }}
    >
      {team.abbr.slice(0, 3)}
    </span>
  );
}

/** Collapsed explanatory copy: the rules are one click away, not in the way. */
export function Help({ label = "How this works", children, className }: {
  label?: string; children: ReactNode; className?: string;
}) {
  return (
    <details className={cx("help", className)}>
      <summary>{label}</summary>
      <div className="mt-1.5 text-xs leading-relaxed text-[var(--color-muted)] max-w-3xl space-y-1.5">
        {children}
      </div>
    </details>
  );
}

export function PlayerLink({ p, className }: { p: Player; className?: string }) {
  return (
    <Link
      href={`/player/${p.id}`}
      className={cx("hover:text-[var(--color-info)] transition-colors truncate", className)}
    >
      {p.firstName} {p.lastName}
    </Link>
  );
}

/**
 * An empty state is one short line plus, when there is one, the action that
 * fills it. Longer rules go behind a "How this works" disclosure, not on the page.
 */
export function Empty({ title, hint, action }: { title: string; hint?: ReactNode; action?: ReactNode }) {
  return (
    <div className="py-4 px-1">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <p className="text-sm text-[var(--color-muted)]">{title}</p>
        {action && <div className="shrink-0">{action}</div>}
      </div>
      {hint && <Help className="mt-1">{hint}</Help>}
    </div>
  );
}

/**
 * `pack` is for a wide card holding a table of short columns: the columns sit
 * at their natural width beside the name and the last column (the row's
 * actions) takes the slack, so a row reads as one line and not as islands.
 */
export type Align = "left" | "right" | "center";

/** Flatten fragments so a row built from `<>…</>` helpers still exposes its cells. */
function flatCells(children: ReactNode): ReactElement[] {
  const out: ReactElement[] = [];
  for (const c of Children.toArray(children)) {
    if (!isValidElement(c)) continue;
    if (c.type === Fragment) out.push(...flatCells((c.props as { children?: ReactNode }).children));
    else out.push(c);
  }
  return out;
}

/**
 * Header alignment read from the first body row: a column whose cells are
 * left-aligned gets a left-aligned header, so a header always sits over its
 * data without every page repeating the alignment.
 */
function inferAlign(children: ReactNode): (Align | undefined)[] | undefined {
  for (const r of flatCells(children)) {
    const cells = flatCells((r.props as { children?: ReactNode }).children);
    if (cells.length === 0 || !cells.some((c) => c.type === Cell)) continue;
    return cells.map((c) =>
      c.type === Cell ? ((c.props as { align?: Align }).align ?? "right") : undefined
    );
  }
  return undefined;
}

/**
 * One table style. Header alignment follows the column: text columns left,
 * numbers right. By default the first column is left and the rest right;
 * pass `align` when a later column holds text (a player, an opponent, a note)
 * so its header sits over its data. An empty header is not allowed to be
 * blank for a screen reader: it gets a visually hidden label.
 */
export function Table({ head, children, className, pack, cols, sticky, align, widths }: {
  head: ReactNode[]; children: ReactNode; className?: string; pack?: boolean;
  /**
   * Column widths for tables repeated down a page (eight divisions, one per
   * position group), so W / L / OVR line up from card to card. A width is a
   * floor; give the flexible column "100%" so it takes the slack.
   */
  widths?: (string | undefined)[];
  /** Per-column alignment for header AND cells (Cell's own `align` still wins for a cell). */
  align?: (Align | undefined)[];
  /**
   * Per-column priority (see `lib/view/tableColumns`): "sm" columns hide on a
   * phone, "lg" columns until desktop. Untagged columns always show.
   */
  cols?: ColumnPriority[];
  /** Pin the name ("first"), the row action ("last"), or both while the table scrolls sideways. */
  sticky?: "first" | "last" | "both";
}) {
  const wrap = useRef<HTMLDivElement>(null);
  const hidden = hiddenColumns(cols);
  const inferred = align ? undefined : inferAlign(children);

  // A visible cue on whichever edge has more columns behind it.
  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const update = () => {
      const { left, right } = scrollEdges(el.scrollLeft, el.scrollWidth, el.clientWidth);
      el.toggleAttribute("data-more-left", left);
      el.toggleAttribute("data-more-right", right);
      // A region that scrolls must be reachable by keyboard.
      if (left || right) el.tabIndex = 0;
      else el.removeAttribute("tabindex");
    };
    update();
    el.addEventListener("scroll", update, { passive: true });
    const ro = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(update);
    ro?.observe(el);
    if (el.firstElementChild) ro?.observe(el.firstElementChild);
    return () => {
      el.removeEventListener("scroll", update);
      ro?.disconnect();
    };
  }, []);

  return (
    <div ref={wrap} className={cx("overflow-x-auto table-scroll", className)}>
      <table
        data-hide-phone={hidden.phone || undefined}
        data-hide-tablet={hidden.tablet || undefined}
        className={cx(
          "w-full text-sm rtable",
          (sticky === "first" || sticky === "both") && "rtable-sticky-first",
          (sticky === "last" || sticky === "both") && "rtable-sticky-last",
          pack && "lg:[&_th:last-child]:w-full lg:[&_th:first-child]:min-w-52 lg:[&_th]:px-4 lg:[&_td]:px-4 lg:[&_td]:whitespace-nowrap"
        )}
      >
        <thead>
          <tr className="border-b border-[var(--color-line)]">
            {head.map((h, i) => {
              const a = align?.[i] ?? inferred?.[i] ?? (i === 0 ? "left" : "right");
              const blank = h === "" || h === null || h === undefined || h === false;
              return (
                <th
                  key={i}
                  scope="col"
                  style={widths?.[i] ? { width: widths[i] } : undefined}
                  className={cx(
                    "text-[11px] font-semibold uppercase tracking-[0.07em] text-[var(--color-muted)] py-2 px-2.5 whitespace-nowrap",
                    a === "left" ? "text-left" : a === "center" ? "text-center" : "text-right"
                  )}
                >
                  {blank ? <span className="sr-only">{i === head.length - 1 && i > 0 ? "Actions" : `Column ${i + 1}`}</span> : h}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

export function Row({ children, onClick, highlight }: {
  children: ReactNode; onClick?: () => void; highlight?: boolean;
}) {
  return (
    <tr
      onClick={onClick}
      data-hl={highlight ? "" : undefined}
      className={cx(
        "border-b border-[var(--color-line-soft)] last:border-0",
        onClick && "cursor-pointer",
        highlight ? "bg-[var(--color-accent-dim)]/40" : "hover:bg-[var(--color-surface-2)]"
      )}
    >
      {children}
    </tr>
  );
}

/** Numbers right and on one line; text left and free to wrap. */
export function Cell({ children, align = "right", className }: {
  children: ReactNode; align?: Align; className?: string;
}) {
  return (
    <td className={cx(
      "py-2 px-2.5 tnum",
      align === "left" ? "text-left" : align === "center" ? "text-center" : "text-right whitespace-nowrap",
      className
    )}>
      {children}
    </td>
  );
}

export function Tabs<T extends string>({ value, onChange, options }: {
  value: T; onChange: (v: T) => void; options: { value: T; label: string }[];
}) {
  return (
    // Wraps onto a second line on a phone rather than hiding tabs off the edge.
    <div role="group" className="flex flex-wrap gap-1 bg-[var(--color-surface-2)] p-1 rounded-lg">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-label={o.label}
          aria-pressed={value === o.value}
          onClick={() => onChange(o.value)}
          className={cx(
            "px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap transition-colors cursor-pointer",
            value === o.value
              ? "bg-[var(--color-surface-3)] text-[var(--color-text)]"
              : "text-[var(--color-muted)] hover:text-[var(--color-text)]"
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Bar({ value, max = 99, tone = "accent" }: {
  value: number; max?: number; tone?: Tone;
}) {
  const pct = Math.max(0, Math.min(100, (value / max) * 100));
  const t = semantic(tone);
  const colors = {
    info: "var(--color-accent)", success: "var(--color-success)",
    warning: "var(--color-warning)", danger: "var(--color-danger)", neutral: "var(--color-muted)",
  };
  return (
    <div className="h-1.5 w-full bg-[var(--color-surface-3)] rounded-full overflow-hidden">
      <div className="h-full rounded-full transition-all" style={{ width: `${pct}%`, background: colors[t] }} />
    </div>
  );
}

/**
 * A news line. Trades arrive from the log as one long sentence
 * ("Trade: LA receive a, b, c from PHI for d"); split into who got what so the
 * two sides can be read at a glance. Anything else renders as written.
 */
export function NewsText({ text }: { text: string }) {
  const m = /^Trade: (\S+) receive (.+) from (\S+) for (.+)$/.exec(text);
  if (!m) return <>{text}</>;
  const [, to, got, from, gave] = m;
  return (
    <span className="block">
      <span className="font-medium">Trade · {to} and {from}</span>
      <span className="grid grid-cols-[auto_1fr] gap-x-2 text-[var(--color-muted)] mt-0.5">
        <span className="text-[var(--color-text)] tnum">{to} get</span>
        <span>{got}</span>
        <span className="text-[var(--color-text)] tnum">{from} get</span>
        <span>{gave}</span>
      </span>
    </span>
  );
}
