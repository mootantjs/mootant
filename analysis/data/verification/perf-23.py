"""Audit raw Jest reports and plain replacement results independently."""
from collections import Counter
import json
from pathlib import Path
from statistics import median
import sys

lanes, physical = map(Path, sys.argv[1:3])


def load(label, suffix):
    return json.loads((lanes / f'{label}.{suffix}').read_text())


def canonical(rows):
    return [{key: val for key, val in m.items() if key not in ('duration', 'recheck')}
            for m in rows]


original = canonical(load('base-1', 'json')['mutants'])
assert len(original) == len({m['id'] for m in original}) == 144
print(Counter(m['status'] for m in original))
print(Counter(m['killedIn'] for m in original if m['status'] == 'Killed'))
seconds = {}
for series in ('base', 'lanes', 'cache', 'late'):
    timings = []
    for i in range(1, 5):
        label = f'{series}-{i}'
        run = load(label, 'time')
        assert run['exit'] == 0
        timings.append(run['ms'] / 1000)
        assert canonical(load(label, 'json')['mutants']) == original
    seconds[series] = median(timings)
    print(series, *(round(n, 5) for n in (median(timings), min(timings), max(timings))))
print('relative saving, %', round(100 * (1 - seconds['lanes'] / seconds['base']), 2))
results = [json.loads(line) for line in physical.read_text().splitlines()]
by_id = {r['id']: r for r in results}
assert len(results) == len(by_id) == len(original)
for m in original:
    r = by_id[m['id']]
    assert all(m[k] == r[k] for k in ('file', 'line', 'mutator', 'original',
                                      'replacement', 'killedBy', 'killedIn'))
    assert m['status'] == r['mootant'] and not r['signal'] and not r['timedOut']
    if m['status'] == 'Killed':
        witness = m['killedIn'] + ' > ' + m['killedBy']['name'].replace(' > ', ' ')
        assert r['oracle'] == 'killed' and r['code'] == 1 and witness in r['failed']
    else:
        assert m['status'] in ('NoCoverage', 'Survived')
        assert r['oracle'] == 'survived' and r['code'] == 0
print(Counter(r['variant'] for r in results))
print(Counter(r['oracle'] for r in results))
