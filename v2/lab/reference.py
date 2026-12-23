"""Rebuild from cached nflverse releases and the financial audit aggregates."""
import csv, gzip, hashlib, json, sys
from pathlib import Path
from collections import defaultdict
from statistics import mean, pstdev

root = Path(sys.argv[1])
sources = {}
def source(name):
    path = root / name
    sources[name] = hashlib.sha256(path.read_bytes()).hexdigest()
    return path

def club(name):
    return {'ARZ':'ARI','BLT':'BAL','CLV':'CLE','HST':'HOU','SL':'LA','OAK':'LV','SD':'LAC','STL':'LA','LAR':'LA','WSH':'WAS'}.get(name,name)

games = defaultdict(list)
with source('games.csv').open() as f:
    for g in csv.DictReader(f):
        if g['game_type']!='REG' or not g['home_score']:
            continue
        diff = int(g['home_score']) - int(g['away_score'])
        for side,margin in [('home',diff),('away',-diff)]:
            games[int(g['season']),club(g[side+'_team'])].append(.5 if not margin else int(margin>0))

history = []
for year in range(2011,2026):
    rosters = defaultdict(list)
    with gzip.open(source(f'{year}.gz'),'rt') as f:
        for r in csv.DictReader(f):
            if r['week']=='1' and r['status'] in ('ACT','INA'):
                assert int(r['season'])==year
                rosters[club(r['team'])].append(r)
    assert len(rosters)==(30 if year==2017 else 32),(year,sorted(rosters))
    teams = []
    for team,rows in sorted(rosters.items()):
        now,prior = games[year,team],games[year-1,team]
        assert len(now) in [16,17] and len(prior) in [16,17], (team,year)
        rookies = [r for r in rows if int(r['years_exp'] or -1)==0]
        picks = [int(r['draft_number'] or 0) for r in rookies]
        ages = [year-int(r['birth_date'][:4]) for r in rows if r['birth_date']]
        teams.append(dict(team=team,players=len(rows),unknown=sum(not r["years_exp"] for r in rows),age=round(mean(ages),3),rookies=len(rookies),
            middle=sum(33<=p<=96 for p in picks),early=[r['position'] for r,p in zip(rookies,picks) if 1<=p<=10],
            wins=17*mean(now),prior=17*mean(prior)))
    history.append(dict(season=year,teams=teams))
economy=json.loads(source('historical.json').read_text())
assert {r['y'] for r in economy['annual'] if r['y']<=2025}==set(range(2011,2026))
for table,rows in economy.items():
    economy[table]=[r for r in rows if r.get('y',0)<=2025 and r.get('era')!='2026 partial']
print(json.dumps(dict(sources=sources,inputs=json.loads(source('inputs.json').read_text()),history=history,
                      economy=economy),separators=(',',':')))
