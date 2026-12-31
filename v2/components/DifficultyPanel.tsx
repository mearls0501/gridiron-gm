"use client";

import { phaseHeading } from "@/lib/view/leagueYear";
import { changeCareerRules, difficultyEntry } from "@/lib/core/difficultyHistory";
import { useState } from "react";
import { preset, presetName, presets, normalizeDifficulty, capCredit, type Difficulty, type Level, type Axis } from "@/lib/core/difficulty";
import { defaultSettings, type GameState } from "@/lib/core/types";
import { teamCap } from "@/lib/core/select";
import { tagWindowCap } from "@/lib/core/offseason/contracts";
import { formatMoney } from "@/lib/view/format";
import { useGame } from "@/lib/store/game";
import { Button, Card } from "./ui";
import styles from "./DifficultyPanel.module.css";

const summary = [
  "Learn the front office with extra cap room, clear veteran ratings and patient ownership.",
  "Build a contender with some cap relief and lighter competition for talent.",
  "Rivals protect top players and price backups cautiously. Players may counter or test free agency. Winning raises the owner’s expectations.",
  "Rivals evaluate talent more accurately and bid harder. Owners give you less time to turn things around.",
  "Demanding trade partners, expensive extensions and uncertain reports leave little room for mistakes.",
];
const axes: [Axis, string, string, string[]][] = [
  ["trade", "Trade difficulty", "Value rivals require for deals you propose.", ["Lenient", "Flexible", "Standard", "Strict", "Demanding"]],
  ["contract", "Contract negotiations", "Extension prices and how often players push back.", ["−12%", "−5%", "Standard", "+6%", "+12%"]],
  ["market", "Free agency", "Rival bids and how hard clubs try to keep stars.", ["−14%", "−6%", "Standard", "+6%", "+12%"]],
  ["scouting", "Scouting accuracy", "Precision of new prospect evaluations.", ["Excellent", "High", "Standard", "Low", "Very low"]],
  ["cpu", "AI roster management", "How accurately rivals judge prospects and veterans.", ["Novice", "Developing", "Standard", "Advanced", "Expert"]],
  ["owner", "Owner patience", "How much leeway you get at your job review.", ["Very patient", "Patient", "Standard", "Impatient", "Very impatient"]],
  ["injuries", "Injury frequency", "Game and practice injury risk for all 32 clubs.", ["Off", "50%", "Normal", "125%", "150%"]],
  ["cap", "Salary cap assistance", "Extra room each year for your club. No carryover.", ["+$25M", "+$12M", "Off"]],
  ["fog", "Fog of war", "Uncertainty about other teams and free agents.", ["Off", "Light", "Standard", "Heavy", "Dense"]],
];

export function DifficultyPanel({ value, onChange, disabled }: {
  value: Difficulty; onChange: (value: Difficulty) => void; disabled?: boolean;
}) {
  const name = presetName(value);
  const [open, setOpen] = useState(name === "Custom");
  return <fieldset disabled={disabled} className={styles.panel}>
    <div className={styles.header}><strong>GM difficulty</strong><span>{name}{value.commissioner && " · Commissioner"}</span></div>
    <div className={styles.presets} role="group" aria-label="Difficulty presets">
      {presets.map((label, i) => <button type="button" key={label} aria-pressed={name === label}
        onClick={() => onChange({ ...preset(i as Level), commissioner: value.commissioner })}>
        <span aria-hidden>{presets.map((_, j) => <i key={j} data-lit={j <= i} />)}</span>{label}
      </button>)}
    </div>
    <p aria-live="polite">{name === "Custom" ? "Custom settings selected. Choosing a preset replaces all nine settings." : summary[presets.indexOf(name)]}</p>
    <button type="button" className={styles.expand} aria-expanded={open} onClick={() => setOpen(!open)}>
      {open ? "Hide custom settings" : "Customize difficulty"} <span aria-hidden>{open ? "−" : "+"}</span>
    </button>
    {open && <div className={styles.options}>
      {axes.map(([key, label, hint, choices]) => {
        const override = value.commissioner && ["cap", "fog", "trade", "owner"].includes(key);
        return <label key={key}><span>{label}<small>{override ? "Overridden by Commissioner Mode" : hint}</small></span>
          <select aria-label={label} disabled={override} value={value[key]}
            onChange={e => onChange({ ...value, [key]: Number(e.target.value) })}>
            {choices.map((text, index) => <option value={index} key={text}>{text}</option>)}
          </select></label>;
      })}
    </div>}
    <label className={styles.sandbox}>
      <input type="checkbox" checked={value.commissioner} onChange={e => onChange({ ...value, commissioner: e.target.checked })}/>
      Commissioner Mode
    </label>
    <p>{value.commissioner ? "You can force legal trades, see exact overall and potential grades, keep your job and spend an extra $1B. Turning this off keeps completed deals and removes the extra room." : "Optional sandbox with trade overrides, exact ratings, job security and extra cap room."}</p>
  </fieldset>;
}

export function DifficultyHistory({ state }: { state: GameState }) {
  const entries = state.difficultyHistory?.length ? state.difficultyHistory : [difficultyEntry(state, "existing")];
  const assisted = entries.some(e => e.difficulty?.commissioner);
  return <details className="mt-3 rounded-lg border border-[var(--color-line)] p-3 text-sm">
    <summary className="cursor-pointer font-semibold">
      Difficulty history · {entries.length - 1} {entries.length === 2 ? "change" : "changes"}
      {assisted && <span className="text-[var(--color-warning)]"> · Commissioner Mode used</span>}
    </summary>
    {entries[0].source === "existing" && <p className="mt-2 text-[var(--color-muted)]">
      Earlier settings were not recorded. The first entry shows the rules in place when tracking began.
    </p>}
    <ol className="mt-2 max-h-80 overflow-y-auto divide-y divide-[var(--color-line)]">
      {entries.map((entry, index) => {
        const d = entry.difficulty;
        const previous = entries[index - 1]?.difficulty;
        const label = d ? presetName(d) : "Original rules";
        const changes = d ? axes.flatMap(([key, title, , options]) =>
          previous?.[key] === d[key] || (!previous && label !== "Custom") ? [] :
            [title + " " + options[d[key]]]) : [];
        return <li key={index} className="py-2">
          <div className="text-xs text-[var(--color-muted)]">
            {state.teams[entry.teamId]?.abbr} · {phaseHeading(entry.season, entry.phase)}
            {entry.phase === "regular" && " · Week " + entry.week}
            {entry.source === "start" && " · Career start"}
            {entry.source === "existing" && " · First recorded settings"}
          </div>
          <strong>{label}</strong> · Commissioner {d?.commissioner ? "on" : "off"} · {entry.firingEnabled && !d?.commissioner ? "Firing enabled" : "Job protected"}
          {changes.length > 0 && <p className="text-xs text-[var(--color-muted)]">{changes.join(" · ")}</p>}
        </li>;
      }).reverse()}
    </ol>
  </details>;
}

export function CareerDifficulty({ state }: { state: GameState }) {
  const { apply, readOnly } = useGame();
  const current = normalizeDifficulty(state.settings?.difficulty);
  const [draft, setDraft] = useState<Difficulty | null>(null);
  const value = draft ?? current;
  const changed = (!state.settings?.difficulty && draft !== null) || JSON.stringify(current) !== JSON.stringify(normalizeDifficulty(value));
  const id = state.userTeamId;
  const space = (state.phase === "offseason-tag" ? tagWindowCap : teamCap)(state, id).space;
  const next = space - capCredit(state, id) + capCredit({ userTeamId: id, settings: { ...defaultSettings(), difficulty: value } }, id);
  return <Card title="Difficulty" subtitle="Changes apply to this franchise only. Existing deals, bids and played games stay on record.">
    {!state.settings?.difficulty && <p className="mb-3 text-sm">This franchise uses the original market rules. Choose and apply a preset to switch to the new trade, negotiation and retention rules.</p>}
    <DifficultyPanel value={value} onChange={setDraft} disabled={readOnly} />
    {changed && <div className="mt-3 flex flex-wrap gap-2 items-center">
      {next !== space && <p className="w-full text-sm" role="status">Cap room after change · {formatMoney(next)}{next < 0 && " — you’ll need to clear room."}</p>}
      <Button writes variant="primary" onClick={() => {
        if (apply(s => {
          changeCareerRules(s, { difficulty: value });
          return "Difficulty saved";
        })) setDraft(null);
      }}>Apply difficulty</Button>
      <Button onClick={() => setDraft(null)}>Cancel</Button>
    </div>}
    <DifficultyHistory state={state} />
  </Card>;
}
