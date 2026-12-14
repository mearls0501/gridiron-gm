"use client";

import { useRef, useState } from "react";

const views = [
  ["wall", "End zone", "The first row starts 16 feet behind the end line. The north stand climbs at 34 degrees for 93 rows."],
  ["bowl", "Club level", "Three sideline decks wrap around the field and meet a single, continuous bank of supporters."],
  ["corner", "Sideline", "A translucent roof spans the field. Cleveland plays indoors in every season at the Foundry."],
  ["hero", "Midfield", "The north video board sits above the crowd, keeping the lower bowl free of suite breaks."],
];

export function FoundryTour() {
  const dialog = useRef<HTMLDialogElement>(null);
  const [index, setIndex] = useState(0);
  const [image, title, caption] = views[index];
  return <>
    <button className="foundry-open" onClick={() => dialog.current?.showModal()} type="button">
      Tour Foundry Field <span aria-hidden>↗</span>
    </button>
    <dialog ref={dialog} className="foundry" aria-label="Foundry Field stadium tour"
      onClick={event => { if (event.target === event.currentTarget) dialog.current?.close(); }}
      onKeyDown={event => {
        if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
          event.preventDefault();
          setIndex(i => (i + (event.key === "ArrowLeft" ? 3 : 1)) % 4);
        }
      }}>
      <article>
        <header><div><small>Cleveland Bulldogs · Indoor</small><h2>Foundry Field</h2></div>
          <button type="button" aria-label="Close stadium tour" onClick={() => dialog.current?.close()}>✕</button>
        </header>
        <img width="1700" height="876" src={`/teams/cle-${image}.webp`} alt={`Foundry Field · ${title}`} />
        <footer>
          <nav aria-label="Stadium views">{views.map(([id, name], i) =>
            <button key={id} type="button" aria-pressed={i === index} onClick={() => setIndex(i)}>{name}</button>)}</nav>
          <p aria-live="polite">{caption}</p>
        </footer>
      </article>
    </dialog>
  </>;
}
