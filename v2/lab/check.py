"""Offline negative tests for report integrity, including cached evidence."""
import json, sys, tempfile
from pathlib import Path
from report import gap, read, report

def reject(fn):
    try:
        fn()
    except (ValueError,FileNotFoundError):
        return
    raise AssertionError("Bad evidence was accepted")

t=[dict(rank=i//10,a=i) for i in range(30)]
assert gap(t,'rank','a')==20 and gap(t[::-1],'rank','a')==20
folder=Path(sys.argv[1])
panel,rows=read(folder)
with tempfile.TemporaryDirectory() as temp:
    d=Path(temp)
    first=panel['seeds'][0]
    meta=d/'panel.json'
    meta.write_text(json.dumps(dict(panel,seeds=[first])))
    reject(lambda:read(d))
    sample=d/f'{first}.json'
    sample.write_text(json.dumps(rows[0]))
    read(d)
    if len(rows)>1:reject(lambda:report(folder,d))
    baseline=d/'comparison'
    baseline.mkdir()
    (baseline/sample.name).write_bytes(sample.read_bytes())
    for engine in ['a'*64,'b'*64]:
        (baseline/'panel.json').write_text(json.dumps(dict(panel,seeds=[first],engine=engine)))
        report(d,baseline)
        checks=json.loads((d/'checks.json').read_text())
        assert checks['engine']==panel['engine'] and checks['comparison']==engine
    for engine in ['a'*64,'b'*64]:
        text=(d/f'report-vs-{engine[:12]}.md').read_text()
        assert engine in text and panel['engine'] in text
    y=rows[0]['years'][0]
    y['deals'].append(y['deals'][0])
    sample.write_text(json.dumps(rows[0]))
    reject(lambda:read(d))
    y['deals'].clear()
    sample.write_text(json.dumps(rows[0]))
    reject(lambda:read(d))
    meta.write_text(json.dumps(dict(panel,seeds=[first,first])))
    reject(lambda:read(d))
print('PASS • tie handling, missing record, incompatible panels, missing or duplicate deals and repeated seed')

from roles import role, similar
from statistics import median

historical = json.loads(Path(__file__).with_name('roles.json').read_text())['rows']
assert len(historical)==len({(r['id'],r['year']) for r in historical})==72
assert all(r['usage'] for r in historical)
for pos, count, price in [('QB',21,20.79),('WR',30,10.91)]:
    high = [r for r in historical if r['pos']==pos and role(r)=='High volume and production']
    assert len(high)==count and round(median(r['pct'] for r in high),2)==price
    ref = high[0]
    assert similar(ref, ref)
    assert not similar(ref, dict(ref,age=ref['age']+3))
    assert not similar(ref, dict(ref,usage=dict(ref['usage'],yards=ref['usage']['yards']+801)))
    assert role(dict(ref,usage=None))=='Unmatched'
print('PASS • historical extension coverage, role medians and matching limits')

from retention import group
for volume in (None,0):
    assert group(dict(pos='QB',rank=2,volume=volume))=='QB zero or unavailable volume'
    assert group(dict(pos='WR',volume=volume))=='WR zero or unavailable volume'
for volume in (1,199,200):
    assert (group(dict(pos='QB',rank=2,volume=volume))=='QB2 with 1–199 attempts')==(volume<200)
print('PASS • backup usage boundaries and unavailable volume')
