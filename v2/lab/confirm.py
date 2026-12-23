"""Confirm that two independent panels tested the same change."""
from pathlib import Path
from statistics import mean
import sys
from report import read,opening,interval,measures,db,report

def confirm(control,chosen,alternate,repeat):
    panels=[]
    for folder in [control,chosen,alternate,repeat]:
        manifest,_=read(folder)
        panels.append(manifest)
    a,b,c,d=panels
    if set(a['seeds']) & set(c['seeds']):raise ValueError('Reused confirmation seeds')
    if a['engine']!=c['engine'] or b['engine']!=d['engine'] or a['engine']==b['engine']:
        raise ValueError('Both panels must compare the same two distinct builds')
    if len({m['node'] for m in panels})!=1:raise ValueError('Mismatched runtime')
    if min(len(m['seeds']) for m in panels)<2:raise ValueError('Insufficient pairs')
    print(f"Simulation {b['engine']} minus comparison {a['engine']}")
    for previous,current in [(control,chosen),(alternate,repeat)]:
        report(previous)
        report(current,previous)
        old=list(map(opening,read(previous)[1]))
        new=list(map(opening,read(current)[1]))
        print('Simulation checks passed. Paired leagues:',len(new))
        for name in ['Picks 33–96 gap by wins','middle gap by veteran grade','Win dispersion',
                     'Opening spending %','Opening dead %','Median extension %']:
            diff=[v[name]-u[name] for u,v in zip(old,new)]
            print(f'{name}: {mean(diff):+.3f} {interval(diff)}')
    key='Picks 33–96 gap by wins'
    for start,end in [(2018,2021),(2022,2025)]:
        vals=[measures(y['teams'])[key] for y in db['history'] if start<=y['season']<=end]
        print(f'Historical picks 33–96 gap by wins {start}–{end}: {mean(vals):+.3f} ({len(vals)} seasons)')
    print('Section acceptance requires separate UI, regression and football review.')

if __name__=='__main__':confirm(*map(Path,sys.argv[1:]))
