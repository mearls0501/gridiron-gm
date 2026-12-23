"""Compare signed extension new money by previous regular-season usage."""
from pathlib import Path
from statistics import median
import hashlib, json, sys
from report import read


def role(deal):
    line = deal['usage']
    if not line:
        return 'Unmatched'
    volume, yards = (400, 3000) if deal['pos']=='QB' else (100, 1000)
    if line['volume'] >= volume and line['yards'] >= yards:
        return 'High volume and production'
    if deal['pos']=='QB' and line['volume'] < 200:
        return 'Under 200 attempts'
    if line['volume'] >= volume or line['yards'] >= yards:
        return 'One threshold'
    return 'Below both'


def similar(ref, deal):
    qb = ref['pos']=='QB'
    a,b = ref['usage'],deal['usage']
    return (abs(ref['age']-deal['age']) <= 2
            and abs(a['volume']-b['volume']) <= (100 if qb else 30)
            and abs(a['yards']-b['yards']) <= (800 if qb else 300)
            and (not qb or abs(a['yards']/a['volume']-b['yards']/b['volume']) <= 1))


def summarize(deals):
    if not deals:
        return '0 / —'
    return f"{len(deals)} / {median(d['pct'] for d in deals):.2f}%"


def report(before, after=None):
    panel, rows = read(before)
    data = Path(__file__).with_name('roles.json').read_bytes()
    groups = [json.loads(data)['rows']]
    labels = ['NFL', 'Control' if after else 'Simulation']
    if after:
        other, new = read(after)
        if any(panel[k]!=other[k] for k in ['seeds','years','reference','node']):
            raise ValueError('Unmatched panels')
        labels.append('Candidate')
    for leagues in ([rows,new] if after else [rows]):
        groups.append([d for r in leagues for y in r['years'] for d in y['deals'] if d['pos'] in ('QB','WR')])
    print('# Signed extensions by previous regular season\n')
    print(f"{len(rows)} leagues × {panel['years']} seasons per build. NFL signing years 2020–25. "
          "Each cell shows count / median new annual pay as a share of signing cap.\n")
    print(f"Reference {hashlib.sha256(data).hexdigest()[:12]} · simulation {panel['engine'][:12]}"
          + (f" · candidate {other['engine'][:12]}" if after else '') + '\n')
    print('|Position|Usage|'+'|'.join(labels)+'|')
    print('|---|---|'+'---:|'*len(labels))
    for pos in ('QB','WR'):
        bands = ['All','High volume and production','One threshold','Below both','Unmatched']
        if pos=='QB':
            bands.insert(-1,'Under 200 attempts')
        for band in bands:
            values = [summarize([d for d in group if d['pos']==pos and (band=='All' or role(d)==band)]) for group in groups]
            print(f'|{pos}|{band}|'+'|'.join(values)+'|')
    print('\nQB thresholds are 400 attempts and 3,000 passing yards. WR thresholds are 100 targets '
          'and 1,000 receiving yards. QBs under 200 attempts are separated from the below-both row. An absent prior season is unmatched. Lower usage includes '
          'injured players. These descriptive groups do not control for age, injury, scheme or career history. '
          'The sample excludes free agent contracts and unsigned offers.')
    print('\n## Comparable players within the high-production group\n')
    print('For each historical signing, require matches in every simulation panel at the same position, '
          'within two years of age and within 100 attempts, 800 yards and 1 yard per attempt for QBs '
          'or 30 targets and 300 yards for WRs. Take the median for each signing, then the median '
          'across signings. A simulated deal may match multiple signings. Unmatched NFL signings are omitted here.\n')
    print('|Position|Matched NFL deals|'+'|'.join(labels)+'|')
    print('|---|---:|'+'---:|'*len(labels))
    for pos in ('QB','WR'):
        pool = [[d for d in g if d['pos']==pos and role(d)=='High volume and production'] for g in groups]
        prices = []
        for ref in pool[0]:
            matched = [[d['pct'] for d in offers if similar(ref,d)] for offers in pool[1:]]
            if all(matched):
                prices.append([ref['pct'], *map(median,matched)])
        cells = [f'{median(v):.2f}%' for v in zip(*prices)] if prices else ['—']*len(labels)
        print(f'|{pos}|{len(prices)}/{len(pool[0])}|'+'|'.join(cells)+'|')
    print('\n## High volume and production by age at signing\n')
    print('|Position|Age|'+'|'.join(labels)+'|')
    print('|---|---|'+'---:|'*len(labels))
    for pos in ('QB','WR'):
        for start,end in [(0,27),(28,30),(31,33),(34,99)]:
            age = '≤27' if end==27 else '34+' if start==34 else f'{start}–{end}'
            values = [summarize([d for d in group if d['pos']==pos and start<=d['age']<=end
                                 and role(d)=='High volume and production']) for group in groups]
            print(f'|{pos}|{age}|'+'|'.join(values)+'|')
    print('\n## High volume and production by league\n')
    print('|Seed|Position|'+'|'.join(labels[1:])+'|')
    print('|---|---|'+'---:|'*(len(labels)-1))
    for i, seed in enumerate(panel['seeds']):
        for pos in ('QB','WR'):
            values = [summarize([d for y in leagues[i]['years'] for d in y['deals']
                                 if d['pos']==pos and role(d)=='High volume and production'])
                      for leagues in ([rows,new] if after else [rows])]
            print(f'|{seed}|{pos}|'+'|'.join(values)+'|')


if __name__ == '__main__':
    report(*map(Path,sys.argv[1:]))
