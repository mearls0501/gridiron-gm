"use client";

import { useRef, useState, type CSSProperties } from "react";
import { FRANCHISES } from "@/lib/core/names";
import type { Team } from "@/lib/core/types";
import { homeGround, stadiumImage, stadiumViews } from "@/lib/view/stadium";

export function StadiumTour({ club }: { club: Team }) {
  const venue = homeGround(club);
  const dialog = useRef<HTMLDialogElement>(null);
  const [index, setIndex] = useState(0);
  const [opened, setOpened] = useState(false);
  if (!venue) return null;
  const views = stadiumViews(venue);
  const [image, title, caption] = views[index];
  const theme = { "--stadium-accent": club.secondary } as CSSProperties;
  return <>
    <button className="foundry-open" style={theme} onClick={() => { setOpened(true); dialog.current?.showModal(); }} type="button">
      Tour {venue.name} <span aria-hidden>↗</span>
    </button>
    <dialog ref={dialog} className="foundry" aria-label={venue.name + " stadium tour"}
      style={theme}
      onClick={event => { if (event.target === event.currentTarget) dialog.current?.close(); }}
      onKeyDown={event => {
        if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
          event.preventDefault();
          setIndex(i => (i + (event.key === "ArrowLeft" ? views.length - 1 : 1)) % views.length);
        }
      }}>
      <article>
        <header><div><small>{club.city} {club.name} · {club.venue === "foundry" || FRANCHISES[club.id]?.climate === "dome" ? "Indoor" : "Open air"}</small><h2>{venue.name}</h2></div>
          <button type="button" aria-label="Close stadium tour" onClick={() => dialog.current?.close()}>✕</button>
        </header>
        {opened && <img width="1700" height={club.abbr === "CLE" ? 875 : 876} src={stadiumImage(club, image)} alt={venue.name + " · " + title} />}
        <footer>
          <nav aria-label="Stadium views">{views.map(([id, name], i) =>
            <button key={id} type="button" aria-pressed={i === index} onClick={() => setIndex(i)}>{name}</button>)}</nav>
          <p aria-live="polite">{caption}</p>
        </footer>
      </article>
    </dialog>
  </>;
}
