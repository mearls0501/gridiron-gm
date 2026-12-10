/**
 * Number formatting for every screen. One set, so a column reads the same on
 * every page:
 *
 *   fmtInt(33486)          "33,486"
 *   formatMoney(-6150000)  "−$6.15M"   (true minus, U+2212; never "-$0K")
 *   fmtSignedMoney(4.9e6)  "+$4.90M"
 *   fmtSigned(-3)          "−3"        (zero is "0", never "+0" or "-0")
 *   fmtDec(-0.004, 2)      "0.00"      (no negative zero)
 *   fmtPct(0.415)          "41.5%"
 *
 * Money keeps the core's precision (two decimals under $10M, one above,
 * whole thousands below $1M) because cap decisions turn on those digits.
 * Display only: nothing here is written to a save, so `lib/core` keeps its
 * own ASCII `formatMoney` for logs and harness output.
 */
import { formatMoney as coreMoney } from "../core/select";

export const MINUS = "−";

/** Replace an ASCII hyphen-minus used as a sign with a true minus. */
export function trueMinus(s: string): string {
  return s.replace(/(^|[\s(])-(?=[$\d.])/g, `$1${MINUS}`);
}

/** Integers with thousands separators; non-integers keep up to `maxDigits`. */
export function fmtInt(n: number, maxDigits = 0): string {
  if (!Number.isFinite(n)) return "—";
  const v = Object.is(n, -0) ? 0 : n;
  const s = Math.abs(v).toLocaleString("en-US", { maximumFractionDigits: maxDigits });
  return (v < 0 && s !== "0" ? MINUS : "") + s;
}

/** Fixed decimals with no negative zero ("-0.00" reads as a value). */
export function fmtDec(n: number, digits = 1): string {
  if (!Number.isFinite(n)) return "—";
  const s = Math.abs(n).toFixed(digits);
  const zero = Number(s) === 0;
  return (n < 0 && !zero ? MINUS : "") + s;
}

/** A signed change: "+12", "−3", "0". */
export function fmtSigned(n: number, digits = 0): string {
  const s = digits > 0 ? fmtDec(Math.abs(n), digits) : fmtInt(Math.abs(Math.round(n)));
  if (Number(s.replace(/,/g, "")) === 0) return s;
  return (n < 0 ? MINUS : "+") + s;
}

/** Money with a true minus. */
export function formatMoney(v: number): string {
  if (!Number.isFinite(v)) return "—";
  const out = coreMoney(Math.abs(v));
  if (v < 0 && out !== "$0" && out !== "$0K") return MINUS + out;
  return out;
}

/** Signed money for a change: "+$4.90M", "−$850K", "$0". */
export function fmtSignedMoney(v: number): string {
  const out = formatMoney(Math.abs(v));
  if (out === "$0" || out === "$0K") return "$0";
  return (v < 0 ? MINUS : "+") + out;
}

/** A share (0..1) as a percentage. */
export function fmtPct(share: number, digits = 1): string {
  return `${fmtDec(share * 100, digits)}%`;
}
