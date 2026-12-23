"""Offline rebuild only. Pass directory of archived NFL CSVs and contracts parquet path."""
import csv, gzip, hashlib, json, sys
from pathlib import Path
import duckdb

folder, contracts = map(Path, sys.argv[1:])
sources = {}
def record(path):
    sources[path.name] = hashlib.sha256(path.read_bytes()).hexdigest()
    return path

birth = {}
stats = {}
for year in range(2019,2025):
    with gzip.open(record(contracts.parent/f'{year}.gz'),'rt') as f:
        for row in csv.DictReader(f):
            if row['birth_date'] and row['gsis_id']:
                birth[row['gsis_id']] = int(row['birth_date'][:4])
    with record(folder/f'{year}.csv').open() as f:
        for row in csv.DictReader(f):
            assert int(row['season']) == year and row['season_type'] == 'REG'
            key = year+1, row['player_id']
            assert key not in stats
            stats[key] = row

db = duckdb.connect()
db.execute('CREATE TABLE contracts AS SELECT * FROM read_parquet(?)', [str(record(contracts))])
deals = db.execute("""
WITH players AS (
  SELECT otc_id, any_value(gsis_id) AS id, any_value(position) AS pos,
         any_value(contract_history) AS history
  FROM contracts GROUP BY otc_id
), flat AS (
  SELECT otc_id,id,pos,unnest(history,recursive:=true) FROM players
)
SELECT year_signed,id,pos,apy,yrs FROM flat
WHERE pos IN ('QB','WR') AND contract_type='Extension' AND year_signed BETWEEN 2020 AND 2025
AND apy>0 AND yrs>0
QUALIFY row_number() OVER (PARTITION BY otc_id,year_signed ORDER BY yrs DESC,apy DESC,guarantees DESC,team,status)=1
ORDER BY pos,year_signed,id
""").fetchall()
caps = [198.2,182.5,208.2,224.8,255.4,279.2]
rows = []
for year, player, pos, apy, term in deals:
    line = stats.get((year,player))
    volume, yards = ('attempts','passing_yards') if pos=='QB' else ('targets','receiving_yards')
    usage = None if not line else dict(volume=int(line[volume]), yards=int(line[yards]))
    rows.append(dict(year=year,age=year-birth[player],id=player,pos=pos,pct=round(100*apy/caps[year-2020],5),term=term,usage=usage))
assert [sum(r['pos']==p for r in rows) for p in ('QB','WR')] == [28,44]
print(json.dumps(dict(sources=sources,rows=rows),separators=(',',':')))
