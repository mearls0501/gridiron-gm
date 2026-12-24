"""Read-only retention, market and cap journal audit. Run with one completed lab folder."""
from collections import Counter, defaultdict
from pathlib import Path
from statistics import median
import sys
from report import read


def group(d):
    if not d.get('volume'):
        return d['pos']+' zero or unavailable volume'
    if d['pos']=='WR':
        return 'High-volume WR' if d['volume']>=100 and d['yards']>=1000 else 'Other WR'
    if d['volume']>=400 and d['yards']>=3000:
        return 'High-volume QB 34+' if d['age']>=34 else 'High-volume QB under 34'
    return 'QB2 with 1–199 attempts' if d['rank']==2 and d['volume']<200 else 'Other QB'


def report(folder):
    panel, leagues = read(folder)
    reasons = defaultdict(Counter)
    outcomes = defaultdict(Counter)
    dead = defaultdict(Counter)
    market = Counter()
    prices = defaultdict(list)
    cheap = Counter()
    comparisons = []
    for league in leagues:
        years = league['years']
        for i, y in enumerate(years):
            charges = dead[i+1]
            for t in y['teams']:
                if t['user']:
                    continue
                if abs(100*sum(t['charges'].values())/t['cap']-t['dead'])>1e-8:
                    raise ValueError((league['seed'],i,t['team'],'dead money'))
                charges['clubs'] += 1
                for cause, dollars in t['charges'].items():
                    charges[cause] += 100*dollars/t['cap']
            for f in y['outside']:
                market['sample'] += 1
                market['bid'] += f['offers']>0
                market['started'] += f['starts']>=8
                market['retired'] += f['retired']
                market['another club'] += f['team'] is not None and f['club']!=f['team']
            for deal in y['deals']:
                if deal['pct']<1:
                    cheap['total']+=1
                    cheap['one']+=deal['term']==1
                    cheap[deal['pos']]+=1
                    if deal['pos'] in ('K','P'):
                        cheap['specialists']+=1
                        cheap['short specialists']+=deal['term']==1
            roster = {p[0]:p for p in y['next']}
            later = {p[0]:p for p in years[i+1]['next']} if i+1<len(years) else None
            signed = {d['id']:d for d in y['deals'] if d['phase']=='preseason'}
            seen = set()
            for d in y['decisions']:
                pid = d['id']
                if pid in seen or roster[pid][1]!=d['club']:
                    raise ValueError((league['seed'],i,pid,'duplicate or wrong team'))
                seen.add(pid)
                name = group(d)
                reasons[name][d['reason']] += 1
                if d['reason']=='signed':
                    if pid not in signed or d['price']>d['room']:
                        raise ValueError((league['seed'],i,pid,'missing renewal or overspend'))
                    prices[name].append(signed[pid]['pct'])
                    if d['pos']=='QB' and d['rank']==2 and (d['volume'] or 0)<200 and signed[pid]['pct']>3.900001:
                        raise ValueError('Backup above ceiling')
                elif later is not None:
                    player = later.get(pid)
                    status = 'gone' if not player else 'same' if player[1]==d['club'] else 'other'
                    outcomes[name][status] += 1
                    if name.startswith('High-volume QB') and d['reason']=='QB plan' and d.get('other') in roster:
                        other = roster[d['other']]
                        if other[2]<roster[pid][2]:
                            comparisons.append((league['seed'],y['season'],y['teams'][d['club']]['team'],d,roster[pid],other,player,later.get(other[0])))
            if {pid for pid,d in signed.items() if d['pos'] in ('QB','WR')}-seen:
                raise ValueError('Renewal missing decision')
    print('# Preseason renewal review\n')
    print(f"{len(leagues)} leagues × {panel['years']} season(s). Engine {panel['engine'][:12]}.")
    print('Healthy active QBs and WRs entering the final year of a pre-existing deal without void years. '
          'Zero and missing prior attempts or targets are pooled separately because the decision log cannot distinguish them. One outcome per player per preseason. A quote does not imply an offer was sent.\n')
    print('|Role|Reviewed|Signed|Median cap share|Other decisions|')
    print('|---|---:|---:|---:|---|')
    for name, counts in sorted(reasons.items()):
        reason = ', '.join(f'{k} {n}' for k,n in counts.most_common() if k!='signed')
        price = f'{median(prices[name]):.2f}%' if prices[name] else '—'
        print(f"|{name}|{sum(counts.values())}|{counts['signed']}|{price}|{reason}|")
    print('\n## Following preseason for players who did not extend\n')
    print('Last season omitted. Absent includes retirement, unsigned players and inactive lists. '
          'The same club can retain a player by another route.\n')
    print('|Role|Same club|Other club|Absent from active rosters|\n|---|---:|---:|---:|')
    for name,c in sorted(outcomes.items()):
        print(f"|{name}|{c['same']}|{c['other']}|{c['gone']}|")
    print(f"\nOf {market['sample']} extension-eligible CPU reserves graded below 60 in a final year, "
          f"{market['started']} made eight or more starts, {market['bid']} had an outside opening bid, "
          f"{market['another club']} were on another club the next preseason and {market['retired']} retired. "
          "Only first-wave opening bids are observed. Exits include waivers and trades.")
    print(f"\nAcross all positions, {cheap['one']} of {cheap['total']} extensions below 1% of cap lasted one year. "
          "The historical sample has 14 of 25. The roles and player ages are unmatched.")
    print(f"Specialists accounted for {cheap['specialists']} low-cost deals including {cheap['short specialists']} one-year contracts. "
          f"Other positions had {cheap['one']-cheap['short specialists']} one-year deals in {cheap['total']-cheap['specialists']} signings. "
          "The historical group had nine long snappers and no kickers or punters. Excluding long snappers leaves 14 one-year deals in 16.")
    print('\n## Opening dead money by cause, mean percentage of base cap\n')
    causes = sorted(set().union(*dead.values())-{'clubs'})
    print('|Year|Clubs|'+'|'.join(causes)+'|Total|')
    print('|---:|'+'---:|'*(len(causes)+2))
    for year,c in sorted(dead.items()):
        values = [c[k]/c['clubs'] for k in causes]
        print(f"|{year}|{c['clubs']}|"+''.join(f'{v:.3f}|' for v in values+[sum(values)]))
    if comparisons:
        seed,season,club,d,p,q,after,other = comparisons[0]
        print(f"\n## Decision trace · seed {seed}, following season {season+1}\n")
        print(f"{club} (club {d['club']}), QB {p[0]} at depth {d['rank']}, {d['volume']} attempts and {d['yards']} yards. "
              f"Current APY ${p[2]:,}, proposed new APY ${d['price']:,}, remaining budget ${d['room']:,.0f}. "
              f"QB plan declined. Alternative {q[0]} carried ${q[2]:,} APY. "
              "Following preseason records are [player, club, annual pay, preceding starts]. "
              f"Incumbent {after}, alternative {other}. Missing rows mean no active roster match.")


if __name__=='__main__':
    report(Path(sys.argv[1]))
