"use client";

import { useEffect, useMemo, useState } from "react";
import { Card, Empty } from "@/components/ui";
import { GLOSSARY_GROUPS, searchGlossary } from "@/lib/view/glossary";

/**
 * Every term the game uses, in plain words, grouped and searchable. The same
 * definitions open inline wherever a dotted word appears (components/Term).
 */
export default function GlossaryPage() {
  const [q, setQ] = useState("");
  const hits = useMemo(() => searchGlossary(q), [q]);

  // Arriving at /glossary#dead-money: bring that entry into view once it renders.
  useEffect(() => {
    const id = window.location.hash.slice(1);
    if (id) document.getElementById(id)?.scrollIntoView({ block: "start" });
  }, []);

  return (
    <div className="space-y-4 max-w-3xl">
      <div>
        <h1 className="text-lg font-semibold">Glossary</h1>
        <p className="text-xs text-[var(--color-muted)] mt-0.5">
          The cap, contract, roster and draft terms this game uses, as this game uses them.
          Anywhere you see a dotted word, tap it for the same definition.
        </p>
      </div>

      <label className="block">
        <span className="sr-only">Search the glossary</span>
        <input
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search terms, e.g. dead money"
          className="w-full bg-[var(--color-surface-2)] border border-[var(--color-line)] rounded-lg px-3 py-2 text-sm"
          data-glossary-search
        />
      </label>
      <p className="sr-only" role="status" aria-live="polite">
        {q.trim() ? `${hits.length} term${hits.length === 1 ? "" : "s"} found` : ""}
      </p>

      {hits.length === 0 ? (
        <Empty title="No term matches that search" hint="Try a shorter word, like cap, tag or waiver." />
      ) : (
        GLOSSARY_GROUPS.map((group) => {
          const rows = hits.filter((h) => h.group === group);
          if (rows.length === 0) return null;
          return (
            <Card key={group} title={group}>
              <dl className="space-y-3" data-glossary-group={group}>
                {rows.map((e) => (
                  <div key={e.key} id={e.key} className="scroll-mt-20" data-glossary-term={e.key}>
                    <dt className="text-sm font-semibold">{e.term}</dt>
                    <dd className="text-sm text-[var(--color-muted)] mt-0.5 leading-relaxed">{e.definition}</dd>
                  </div>
                ))}
              </dl>
            </Card>
          );
        })
      )}
    </div>
  );
}
