"""Summarize warm, changed environment and edited source records per project."""
from collections import Counter
import json
from pathlib import Path
from statistics import median
import sys


def span(values):
    def fmt(value):
        return f'{value:.3f}'.replace('.', ',')
    return f'{fmt(median(values))} [{fmt(min(values))}–{fmt(max(values))}]'


def read(out, label):
    def data(tail):
        return json.loads((out / f'steady-{label}.{tail}').read_bytes())
    cli = data('time')
    doc = data('json')
    stats = doc['summary']
    assert cli['exit'] == 0 and cli['signal'] is None
    assert stats['totalErrors'] == 0
    assert len({m['id'] for m in doc['mutants']}) == len(doc['mutants']) == stats['totalMutants']
    lines = (out / f'steady-{label}.err').read_text().splitlines()
    notes = [line for line in lines if 'dry run of an earlier run' in line]
    result = dict(start=cli['start'], end=cli['end'], ms=round(cli['ms'], 3),
                  durations=stats['duration'], statuses=Counter(m['status'] for m in doc['mutants']),
                  runs=stats['runs'], cached=stats['totalCached'], notes=notes)
    if label != 'seed.1':
        strict = data('strict.json')
        assert strict['summary']['compared'] == 'status, file, test, cause'
        result.update(same=strict['summary']['same'], differences=strict['differences'])
    return result


out = Path(sys.argv[1])
result = {'seed': read(out, 'seed.1')}
for mode in ('warm', 'env', 'edit'):
    points = [read(out, f'{mode}.{i}') for i in (1, 2, 3)]
    result[mode] = points
    print('| ' + ' | '.join([
        sys.argv[2], mode, span([p['ms'] / 1000 for p in points]),
        ', '.join(map(str, sorted({p['runs'].get('dry', 0) for p in points}))),
        ', '.join(map(str, sorted({p['cached'] for p in points}))),
        ' / '.join(str(len(p['differences'])) for p in points)
    ]) + ' |')
Path(sys.argv[3]).write_text(json.dumps(result, ensure_ascii=False, indent=2) + '\n')
