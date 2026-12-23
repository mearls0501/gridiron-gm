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
