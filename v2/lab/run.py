"""Bounded parallelism, pinned inputs, and resumable per-league evidence."""
import argparse, hashlib, json, subprocess, sys, time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
root=Path(__file__).resolve().parents[1]
tiers={'quick':(25,1),'development':(250,5),'release':(1000,10),'stress':(100,30)}
p=argparse.ArgumentParser()
p.add_argument('out',type=Path)
p.add_argument('--tier',choices=tiers,default='quick')
p.add_argument('--workers',type=int,default=4)
p.add_argument('--count',type=int)
p.add_argument('--years',type=int)
p.add_argument('--offset',type=int,default=0)
p.add_argument('--compare',type=Path)
args=p.parse_args()
count,years=tiers[args.tier]
count=count if args.count is None else args.count
years=years if args.years is None else args.years
if min(count,years,args.workers)<1 or args.offset<0: p.error('invalid panel')
seeds=[(2654435761*i)%2147483647 for i in range(1+args.offset,1+args.offset+count)]
version=subprocess.check_output(['node','-v'],text=True).strip()
pinned='v'+json.loads((root/'package.json').read_text())['engines']['node']
if version!=pinned:
    sys.exit(f'Expected Node {pinned}, found {version}. Use the version in .nvmrc.')
out=args.out.resolve()
out.mkdir(parents=True,exist_ok=True)
if (out/'invalid-panel.json').exists() or (not (out/'panel.json').exists() and any(out.glob('[0-9]*.json'))):
    sys.exit('Unverified output folder. Use a fresh folder.')
def fingerprint():
    digest=hashlib.sha256()
    for path in sorted([*root.glob('lib/**/*.ts'),*root.glob('lab/*.ts'),root/'package-lock.json']):
        digest.update(str(path.relative_to(root)).encode()+b'\0'+path.read_bytes())
    return digest.hexdigest()
manifest=dict(engine=fingerprint(),years=years,seeds=seeds,
              reference=hashlib.sha256((root/'lab/reference.json').read_bytes()).hexdigest(),
              node=version)
meta=out/'panel.json'
if meta.exists() and json.loads(meta.read_text())!=manifest:
    sys.exit('Different inputs. Use a fresh results folder.')
meta.write_text(json.dumps(manifest,indent=2))
for name in ('report.md','checks.json','flags.json'):
    (out/name).unlink(missing_ok=True)
start=time.monotonic()
def simulate(seed):
    dest=out/f'{seed}.json'
    if dest.exists():
        saved=json.loads(dest.read_text())
        if saved['seed']!=seed or len(saved['years'])!=years: raise ValueError(seed)
        return
    result=subprocess.run(['node_modules/.bin/tsx','lab/league.ts',str(years),str(seed)],
                          cwd=root,capture_output=True,text=True)
    if fingerprint()!=manifest['engine']:
        (out/'invalid-panel.json').write_text('{"reason":"engine changed"}')
        raise RuntimeError('Engine changed mid-run. Discard this folder.')
    if result.returncode:
        (out/f'{seed}.err').write_text(result.stderr)
        raise RuntimeError(f'Failed seed {seed}: {result.stderr[:400]}')
    data=json.loads(result.stdout)
    if data['seed']!=seed or len(data['years'])!=years: raise ValueError(seed)
    tmp=dest.with_suffix('.tmp')
    tmp.write_text(result.stdout)
    tmp.replace(dest)
    dest.with_suffix('.err').unlink(missing_ok=True)
with ThreadPoolExecutor(args.workers) as pool:
    for i,_ in enumerate(pool.map(simulate,seeds),1):
        print(f'{i}/{count} leagues • {time.monotonic()-start:.1f}s',flush=True)
if fingerprint()!=manifest['engine']:
    meta.rename(out/'invalid-panel.json')
    sys.exit('Code changed mid-run. Discard this folder.')
cmd=[sys.executable,str(root/'lab/report.py'),str(out)]
if args.compare: cmd.append(str(args.compare.resolve()))
subprocess.run(cmd,check=True)
