"""Summarize at league level. A season is not 32 independent observations."""
from pathlib import Path
from statistics import mean,median,pstdev,stdev
import hashlib, json, sys
ref=Path(__file__).with_name('reference.json')
db=json.loads(ref.read_text())

def gap(teams,rank,key):
    # Split equal records proportionally at both quartile boundaries.
    def tail(sign):
        limit=sorted(sign*t[rank] for t in teams)[7]
        inside=[t[key] for t in teams if sign*t[rank]<limit]
        tied=[t[key] for t in teams if sign*t[rank]==limit]
        return (sum(inside)+(8-len(inside))*mean(tied))/8
    return tail(-1)-tail(1)

def measures(t):
    return {'Picks 33–96 gap by wins':gap(t,'wins','middle'),
            'Rookie count gap by wins':gap(t,'wins','rookies'),
            'Picks 33–96 per club':mean(r['middle'] for r in t),
            'Rookies per 53':mean(53*r['rookies']/r['players'] for r in t),
            'Clubs with no picks 33–96 %':100*mean(r['middle']==0 for r in t),
            'Clubs with 4+ picks 33–96 %':100*mean(r['middle']>=4 for r in t),
            'Clubs with 3 wins or fewer %':100*mean(r['wins']<=3 for r in t),
            'Clubs with 14 wins or more %':100*mean(r['wins']>=14 for r in t),
            'Age':mean(r['age'] for r in t),
            'Win dispersion':pstdev(r['wins'] for r in t)}

def read(folder):
    if (folder/'invalid-panel.json').exists(): raise ValueError('Engine changed during run')
    panel=json.loads((folder/'panel.json').read_text())
    if panel['reference']!=hashlib.sha256(ref.read_bytes()).hexdigest(): raise ValueError('Reference mismatch')
    if len(set(panel['seeds']))!=len(panel['seeds']) or not panel['seeds']: raise ValueError('Invalid seed panel')
    rows=[]
    for seed in panel['seeds']:
        row=json.loads((folder/f'{seed}.json').read_text())
        if row['seed']!=seed or len(row['years'])!=panel['years']: raise ValueError(seed)
        for i,y in enumerate(row['years']):
            teams=y['teams']
            if len({t['team'] for t in teams})!=32 or len(teams)!=32 or sum(t['wins'] for t in teams)!=272:
                raise ValueError((seed,i))
            if i==0 and (sum(t['eligible'] for t in teams)==0 or any(t['space']<0 or t['players']!=53 for t in teams)):
                raise ValueError('Invalid opening or empty neutrality sample')
            if len([t for t in teams if t['user']])!=1:raise ValueError('Invalid control seat')
            if y['season']!=row['years'][0]['season']+i: raise ValueError('Season gap')
            if not y['deals'] or len({(d['id'],d['phase']) for d in y['deals']})!=len(y['deals']):
                raise ValueError(f'Missing or duplicate extension sample {seed}/{i}')
        rows.append(row)
    return panel,rows

def opening(row):
    teams=row['years'][0]['teams']
    m=measures(teams)
    for key in ['rookies','middle','starting','middleStarting']:
        m[key+' gap by veteran grade']=gap(teams,'veterans',key)
    m['Opening spending %']=mean(t['spending'] for t in teams)
    m['Opening dead %']=mean(t['dead'] for t in teams)
    m['Median extension %']=median(d['pct'] for d in row['years'][0]['deals'])
    return m

def interval(values):
    if len(values)<2:return 'n/a'
    # Two-sided Student t, 0.975. Use the next smaller tabulated df.
    critical={1:12.706,2:4.303,3:3.182,4:2.776,5:2.571,6:2.447,7:2.365,8:2.306,
              9:2.262,10:2.228,11:2.201,12:2.179,14:2.145,16:2.120,18:2.101,
              20:2.086,24:2.064,30:2.042,40:2.021,60:2.000,120:1.980,240:1.970,500:1.965}
    err=critical[max(k for k in critical if k<len(values))]*stdev(values)/len(values)**.5
    return f'[{mean(values)-err:+.3f}, {mean(values)+err:+.3f}]'

def report(out,control=None):
    panel,rows=read(out)
    before=[]
    baseline=[]
    if control:
        prior,baseline=read(control)
        if any(prior[k]!=panel[k] for k in ['years','seeds','node','reference']):raise ValueError('Panels differ')
        before=list(map(opening,baseline))
    comparison=prior['engine'] if control else None
    label=f"Comparison {comparison[:12]}" if comparison else "No comparison"
    current=list(map(opening,rows))
    history=[measures(y['teams']) for y in db['history'] if 2018<=y['season']<=2025]
    if len(history)!=8:raise ValueError('Incomplete reference')
    bad=sum(t['players']!=53 or t['space']<0 for r in rows for y in r['years'] for t in y['teams'] if not t['user'])
    status='FAIL' if bad else 'PASS'
    lines=['# Section 1 • League laboratory','',f"{len(rows)} leagues × {panel['years']} seasons. Engine {panel['engine']}.",
      f"Compared with {comparison}." if comparison else "Single build.",
      '',f'**Simulation checks {status}.** Section acceptance is tracked separately on the master dashboard.',
      '','## Opening season','',f"|Measure|Simulation {panel['engine'][:12]}|{label}|Paired change (approx. 95% interval)|2018–25 NFL mean (annual range)|",
      '|---|---:|---:|---:|---:|']
    for key in current[0]:
        vals=[r[key] for r in current]
        delta=base=target='—'
        if before:
            base=f'{mean(r[key] for r in before):.3f}'
            diffs=[v-b[key] for v,b in zip(vals,before)]
            delta=f'{mean(diffs):+.3f} {interval(diffs)}'
        if key in history[0]:
            real=[r[key] for r in history]
            target=f'{mean(real):.3f} ({min(real):.3f} to {max(real):.3f})'
            outside=sum(not min(real)<=v<=max(real) for v in vals)
            target+=f' • {outside}/{len(vals)} outside'
        lines.append(f'|{key}|{mean(vals):.3f}|{base}|{delta}|{target}|')
    teams=[t for r in rows for t in r['years'][0]['teams']]
    lines+=['','Gaps are top eight minus bottom eight. Ties are shared. Wins include half a win per tie and scale to 17 games. The win split is descriptive and cannot isolate draft effects. Veteran grades exclude rookies. Both cohorts use the regular season following roster construction. Intervals use paired seed differences with Student t critical values. Outside counts compare individual leagues with the eight NFL seasons and are advisory.',
      '',f"Neutral response checks {sum(t['eligible'] for t in teams):,}. With generic pressure fixed at zero by design, expiring reserves below 60 accepted {sum(t['accepted'] for t in teams):,} of {sum(t['fringe'] for t in teams):,}.",
      '','## CPU roster and cap trends','','|Year|Club samples|Age|Rookies|Committed %|Dead %|Carry %|Over cap|Non-53|','|---|---:|---:|---:|---:|---:|---:|---:|---:|']
    unattended=[t for r in rows for y in r['years'][1:] for t in y['teams'] if t['user']]
    anomalies=[]
    for i in range(panel['years']):
        sample=[(r['seed'],t) for r in rows for t in r['years'][i]['teams'] if not t['user']]
        values='|'.join(f'{mean(t[k] for _,t in sample):.2f}' for k in ['age','rookies','spending','dead','carry'])
        over=sum(t['space']<0 for _,t in sample)
        short=sum(t['players']!=53 for _,t in sample)
        lines.append(f'|{i+1}|{len(sample)}|{values}|{over}|{short}|')
        for seed,t in sample:
            if t['space']<0 or t['players']!=53 or t['middle']>=4:
                anomalies.append(dict(seed=seed,year=i+1,**t))
    if unattended:
        lines+=['',f"Unattended user club after year one, excluded from CPU checks. Of {len(unattended)} openings, "
                  f"{sum(t['space']<0 for t in unattended)} over cap and {sum(t['players']!=53 for t in unattended)} outside 53. "
                  "No human roster management was simulated."]
    if panel['years']>1:
        lines+=['','## Carryover concentration','','|Year|Median %|Highest %|Seed|Club|','|---|---:|---:|---|---|']
        for i in sorted({0,1,panel['years']-1,*range(4,panel['years'],5)}):
            clubs=[(t['carry'],r['seed'],t['team']) for r in rows for t in r['years'][i]['teams'] if not t['user']]
            high,seed,team=max(clubs)
            lines.append(f'|{i+1}|{median(v[0] for v in clubs):.2f}|{high:.2f}|{seed}|{team}|')
    lines+=['','Spending, dead money and carryover use the base cap as denominator. Committed spending can exceed 100% when a team has carryover. The cap check uses actual adjusted room.']
    if panel['years']>1:
        lines+=['','## Change from first to final opening','','|CPU measure|Change|Approx. 95% interval|Comparison change|Difference in changes|',
                '|---|---:|---:|---:|---:|']
        for key in ('age','rookies','spending','dead','carry'):
            def movement(r):
                def value(i):return mean(t[key] for t in r['years'][i]['teams'] if not t['user'])
                return value(-1)-value(0)
            moves=list(map(movement,rows))
            prev=list(map(movement,baseline))
            comp=f'{mean(prev):+.2f}|{mean(moves)-mean(prev):+.2f}' if prev else '—|—'
            lines.append(f'|{key}|{mean(moves):+.2f}|{interval(moves)}|{comp}|')
    deals=[d for r in rows for y in r['years'] for d in y['deals']]
    lines+=['','## Signed extensions','', 'New years only. Tag extensions and preseason renewals are grouped by the offseason that produced them. Age and position are separate comparisons. Role and performance are unmatched.',
      '','|Group|Sim n|NFL n|Median cap % sim / NFL|One year % sim / NFL|','|---|---:|---:|---:|---:|']
    for table in ['era','age','position']:
        for h in db['economy'][table]:
            if h['kind']!='Extension' or h.get('era','2020-25')!='2020-25':continue
            key=h.get('slot',h.get('band','All'))
            if key in ['unknown','LS','FB']:continue
            def match(d):
                a=d['age']
                age='<26' if a<26 else '26-29' if a<30 else '30-32' if a<33 else '33+'
                return key in ('All',age,{'OG':'G','DT':'IDL','EDGE':'ED'}.get(d['pos'],d['pos']))
            sub=list(filter(match,deals))
            if not sub:continue
            lines.append(f"|{key}|{len(sub)}|{h['n']}|{median(d['pct'] for d in sub):.2f} / {h['med_pct']:.2f}|{100*mean(d['term']==1 for d in sub):.1f} / {h['one_pct']}|")
    lines+=['','## One-year extensions by salary','','|Annual cap share|Sim n|NFL n|One year % sim / NFL|','|---|---:|---:|---:|']
    for h in db['economy']['duration']:
        if h['kind']!='Extension':continue
        def band(pct):return 'under 1' if pct<1 else '1-5' if pct<5 else '5+'
        group=[d for d in deals if band(d['pct'])==h['price']]
        share=f"{100*mean(d['term']==1 for d in group):.1f}" if group else '—'
        lines.append(f"|{h['price']}%|{len(group)}|{h['n']}|{share} / {h['one_pct']}|")
    lines+=['','## Opening extremes','','|Seed|Club|Picks 33–96|Rookie starters|Cap space|','|---|---|---|---:|---:|']
    for seed,t in sorted(((r['seed'],t) for r in rows for t in r['years'][0]['teams']),
                         key=lambda x:(-x[1]['middle'],-x[1]['middleStarting'],x[0]))[:5]:
        picks=', '.join(str(p[2]) for p in t['picks'])
        lines.append(f"|{seed}|{t['team']}|{picks}|{t['starting']}|${t['space']/1e6:.2f}M|")
    lines+=['','See flags.json for clubs with four or more middle picks, negative room or unusual roster size. Per-seed files include pick and extension player IDs. Historical sources and limitations are in docs/nfl-reference.md.']
    (out/'flags.json').write_text(json.dumps(anomalies,indent=2))
    content='\n'.join(lines)+'\n'
    name=f'report-vs-{comparison[:12]}.md' if comparison else 'report.md'
    (out/'report.md').write_text(content)
    if comparison:
        (out/name).write_text(content)
    failed=[t for t in anomalies if t['space']<0 or t['players']!=53]
    if len(failed)!=bad:raise ValueError('Missing failure detail')
    checks=dict(engine=panel['engine'],comparison=comparison,reference=panel['reference'],
                leagues=len(rows),seasons=panel['years']*len(rows),cpuFailures=len(failed),
                negotiations=sum(t['eligible'] for t in teams),extensions=len(deals),
                simulation=status,acceptance=None,
                review=['Frontend','Independent review','Historical fit','Manual sign-off'])
    (out/'checks.json').write_text(json.dumps(checks,indent=2))
    if failed:sys.exit('CPU roster or cap failure')
    print(out/name)

if __name__=='__main__': report(*map(Path,sys.argv[1:]))
