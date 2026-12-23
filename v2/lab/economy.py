"""Compare two matched long-career panels. Usage: python3 lab/economy.py BEFORE AFTER"""
from pathlib import Path
from statistics import mean, median
import sys
from report import read


def clubs(row, index):
    return {t['team']: t for t in row['years'][index]['teams'] if not t['user']}


def verify(row):
    previous = {}
    for i in range(len(row['years'])):
        current = clubs(row, i)
        for team, t in current.items():
            if t['cap'] <= 0 or min(t['closing'], t['bank']) < 0 or t['carry'] != 100*t['bank']/t['cap']:
                raise ValueError((row['seed'], i+1, team, 'inconsistent balance'))
            if i and previous[team]['closing'] != t['bank']:
                raise ValueError((row['seed'], i+1, team, 'carry mismatch'))
            if t['players'] != 53 or t['space'] < 0:
                raise ValueError((row['seed'], i+1, team, 'illegal opening roster'))
        previous = current


def stats(rows, index):
    teams = [t for row in rows for t in clubs(row, index).values()]
    return [
        mean(t['carry'] for t in teams),
        median(t['carry'] for t in teams),
        max(t['carry'] for t in teams),
        mean(100*(t['closing']-t['bank'])/t['cap'] for t in teams),
        mean(100*t['pickOne']/t['cap'] for t in teams),
        mean(100*t['rookieHit']/t['cap'] for t in teams),
        mean(t['rookieDeals'] for t in teams),
        mean(100*t['marketPremium'] for t in teams),
        mean(t['openingBids'] for t in teams),
        mean(t['faAdds'] for t in teams),
        mean(100*t['faCost']/t['cap'] for t in teams),
    ]


def compare(before, after):
    a, old = read(before)
    b, new = read(after)
    if any(a[k] != b[k] for k in ('years','seeds','node','reference')):
        raise ValueError('Unmatched panels')
    for x, y in zip(old, new):
        verify(x)
        verify(y)
        if clubs(x, 0).keys() != clubs(y, 0).keys():
            raise ValueError('Different control seat')
    n = a['years']
    print('# Section 1 · Long-career economy\n')
    print(f"{len(old)} paired leagues × {n} seasons per build. {a['engine'][:12]} → {b['engine'][:12]}.")
    print('All CPU opening rosters and prior closing balances reconciled. The user seat is excluded.\n')
    print('|Year|Build|Mean bank|Median|Max|Net saved|No. 1 APY|Rookie cost|Deals|Vet premium|Bids|FA adds|FA cost|')
    print('|---:|---|' + '---:|'*11)
    for year in sorted({1, *range(5,n+1,5), n}):
        for name, rows in [('Before', old), ('After', new)]:
            print(f'|{year}|{name}|' + ''.join(f'{v:.2f}|' for v in stats(rows,year-1)))
    print('\nBank, savings, annual slot price and costs are percentages of that season’s base cap. '
          'Net saved is closing room less incoming carryover. Rookie cost covers unextended rookie contracts. '
          'Deals counts those contracts. Vet premium is the league price adjustment in percent. '
          'Bids count opening offers. FA adds and first-year charges track previously unsigned players '
          'on a club at the end of each free agency step in the following offseason. '
          'These are averages per CPU club except for the median and maximum.\n')
    print('## Persistence and signed extensions\n')
    print('|Years|Build|Mean bank|Highest bank|Club / year / seed|Extensions|Median new APY %|One year %|')
    print('|---|---|---:|---:|---|---:|---:|---:|')
    for start in range(0, n, 10):
        end = min(n, start+10)
        for name, rows in [('Before', old), ('After', new)]:
            sample = [(t['carry'], team, i+1, r['seed']) for r in rows
                      for i in range(start, end) for team, t in clubs(r,i).items()]
            high, team, year, seed = max(sample)
            deals = [d for r in rows for y in r['years'][start:end] for d in y['deals']]
            print(f'|{start+1}–{end}|{name}|{mean(t[0] for t in sample):.2f}|{high:.2f}|'
                  f"{team} / {year} / {seed}|{len(deals)}|{median(d['pct'] for d in deals):.2f}|"
                  f"{100*mean(d['term']==1 for d in deals):.2f}|")
    print('\nExtensions include tag and preseason renewals. Annual pay covers new years only.\n')
    print(f'## Year {n} by league\n')
    print('|Seed|Old mean bank|New mean bank|Old highest|Same club after|New highest|')
    print('|---|---:|---:|---:|---:|---:|')
    for x, y in zip(old, new):
        left, right = clubs(x,-1), clubs(y,-1)
        high = max(left, key=lambda k:left[k]['carry'])
        top = max(right, key=lambda k:right[k]['carry'])
        print(f"|{x['seed']}|{stats([x],-1)[0]:.2f}|{stats([y],-1)[0]:.2f}|"
              f"{high} {left[high]['carry']:.2f}|{right[high]['carry']:.2f}|{top} {right[top]['carry']:.2f}|")


if __name__ == '__main__':
    compare(*map(Path, sys.argv[1:]))
