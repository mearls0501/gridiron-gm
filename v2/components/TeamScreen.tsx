import type { CSSProperties, ReactNode } from "react";
import Link from "next/link";
import type { Team, Player } from "@/lib/core/types";
import { MatchHelmet, PlayerPortrait, stadium } from "./ClubArt";
import type { GameSky } from "@/lib/view/atmosphere";
import { BroadcastBadge, StadiumSky } from "./Atmosphere";
import { TeamMark } from "./ui";

export function TeamScreen({ team, title, eyebrow, player, details, links, children, opponent, venue, sky, compact }: {
  team?: Team | null;
  opponent?: Team;
  venue?: Team;
  sky?: GameSky;
  compact?: boolean;
  title: ReactNode;
  eyebrow?: ReactNode;
  player?: Player;
  details?: ReactNode;
  links: ReactNode;
  children: ReactNode;
}) {
  const theme = {
    "--club": team?.primary ?? "#254168",
    "--trim": team?.secondary ?? "#67bcff",
    "--venue": team ? stadium(venue ?? team) : "none",
  } as CSSProperties;
  return (
    <div className={compact ? "team-screen compact-room space-y-4" : "team-screen space-y-4"} style={theme}>
      <header className={player ? "team-banner player-banner" : "team-banner"}>
        {sky && <StadiumSky sky={sky} />}
        {team && <div className={opponent ? "team-shell opponents" : "team-shell"} aria-hidden>
          <MatchHelmet club={team} />{opponent && <MatchHelmet club={opponent} left />}
        </div>}
        {player && (
          <div className="profile-photo">
            {player.retired && team ? <TeamMark team={team} size={94} /> : <PlayerPortrait player={player} size={144} />}
          </div>
        )}
        <div className="team-heading">
          <div className="team-eyebrow">
            {team && <TeamMark team={team} size={28} />}
            <span>{eyebrow ?? (team && `${team.city} ${team.name}`)}</span>
          </div>
          <h1>{title}</h1>
          {sky && <BroadcastBadge sky={sky} />}
          {details}
        </div>
        <nav aria-label="Team shortcuts" className="team-links">{links}</nav>
      </header>
      {children}
    </div>
  );
}

export function PlayerIdentity({ player, children }: { player: Player; children?: ReactNode }) {
  return (
    <Link href={`/player/${player.id}`} prefetch={false} className="player-identity">
      <PlayerPortrait player={player} size={40} />
      <span>
        <strong>{player.firstName} {player.lastName}</strong>
        {children}
      </span>
    </Link>
  );
}
