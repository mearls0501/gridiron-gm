import { formatMoney } from "@/lib/view/format";
import type { TagPreview } from "@/lib/view/contractProposal";
import { Cell, Row, Table } from "./ui";

const ORDINAL = ["", "First", "Second consecutive", "Third consecutive"];

/**
 * Franchise-tag review body. Every figure is the writer's outcome on a copy
 * (`planContractProposal(state, "tag", id)`): the tender it wrote, his charge
 * on the tag-window meter, and that meter before and after. Future tense:
 * nothing is tagged until Confirm.
 */
export function TagReview({
  tag, roomBefore, roomAfter,
}: {
  tag: TagPreview;
  roomBefore: number;
  roomAfter: number;
}) {
  const delta = roomAfter - roomBefore;
  const askSame = tag.askAfter === tag.askBefore;
  return (
    <div className="space-y-3 text-sm" data-tag-review>
      <Table head={[<span key="term" className="sr-only">Term</span>, "Franchise tag"]}>
        <Row>
          <Cell align="left">1-year tender</Cell>
          <Cell>{formatMoney(tag.tender)}</Cell>
        </Row>
        <Row>
          <Cell align="left">Cap charge, {tag.leagueYear} league year</Cell>
          <Cell>{formatMoney(tag.charge)}</Cell>
        </Row>
        <Row>
          <Cell align="left">Cap room, {tag.leagueYear} league year</Cell>
          <Cell>
            {formatMoney(roomBefore)} → <span className="font-semibold">{formatMoney(roomAfter)}</span>{" "}
            <span className={delta < 0 ? "text-[var(--color-bad)]" : "text-[var(--color-muted)]"}>
              ({delta >= 0 ? "+" : "−"}{formatMoney(Math.abs(delta))})
            </span>
          </Cell>
        </Row>
      </Table>
      <p className="text-[var(--color-muted)]">
        {ORDINAL[tag.consecutive] ?? `Tag ${tag.consecutive}`} tag on this player. The tender will be one
        year of salary with no signing bonus.
      </p>
      <p data-tag-demands>
        He is asking {formatMoney(tag.askBefore)} a year to re-sign. The tag will take him off the re-sign
        desk: he will not walk when you Continue and will not reach free agency.{" "}
        {tag.keepsTender && tag.testingMarket ? null : askSame
          ? `His asking price will stay ${formatMoney(tag.askAfter)}.`
          : `His asking price will move to ${formatMoney(tag.askAfter)}.`}
      </p>
      <p className="text-[var(--color-muted)]" data-tag-extension-note>
        {tag.keepsTender ? (tag.testingMarket
          ? "He wants to test free agency after the tag year. July talks will stay closed."
          : "The full tender stays guaranteed. A July extension adds years after the tag year.") : <>
        The tag can later become an extension: the July 15 desk in camp will offer a multi-year deal that
        replaces the tender, and that deal will only need cap room for what it adds over the tender.
        Skip it there and he will play the tag year.</>}
      </p>
    </div>
  );
}
