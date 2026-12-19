"""Check if edited lines and one-mutant rechecks agree with full reports."""
from collections import Counter
import json
from pathlib import Path
from statistics import median
import sys


def span(values, digits=3):
    def fmt(value):
        return f'{value:.{digits}f}'.replace('.', ',')
    return f'{fmt(median(values))} [{fmt(min(values))}–{fmt(max(values))}]'


def index(report):
    result = {m['id']: [m.get(k) for k in ('file', 'mutator', 'start', 'end', 'original', 'replacement',
                                             'status', 'killedIn', 'cause', 'killedBy')]
              for m in report['mutants']}
    assert len(result) == len(report['mutants'])
    return result


root = Path(sys.argv[1])
data = {}
for name in ('ms', 'sprintf'):
    for mode in ('m-since', 'm-one', 'test', 'list'):
        records = []
        for i in (1, 2, 3):
            label = f'{name}.{mode}.{i}'
            report = root / (label + '.json')
            timer = json.loads((root / (label + '.time')).read_bytes())
            assert timer['exit'] == 0 and timer['signal'] is None
            row = {k: timer[k] for k in ('start', 'end', 'exit', 'args')}
            row['ms'] = round(timer['ms'], 3)
            if mode != 'test':
                doc = json.loads(report.read_bytes())
                assert doc['summary']['totalErrors'] == 0
                row.update(total=len(doc['mutants']), bytes=report.stat().st_size)
                if mode != 'list':
                    before = 'm-edit-inc.1' if mode == 'm-since' else 'm-cold.1'
                    expected = index(json.loads((root / f'{name}.{before}.json').read_bytes()))
                    entries = index(doc)
                    row.update(reference=before, ids=list(entries),
                               statuses=Counter(m['status'] for m in doc['mutants']),
                               score=doc['summary']['score'], duration=doc['summary']['duration'],
                               runs=doc['summary']['runs'],
                               differences={key: [expected.get(key), entry] for key, entry in entries.items()
                                            if entry != expected.get(key)})
            records.append(row)
        data[name + '.' + mode] = records
        first = records[0]
        differences = sum(len(r.get('differences', {})) for r in records)
        print('| ' + ' | '.join([
            name, mode, span([p['ms'] / 1000 for p in records]), str(first.get('total', '—')),
            str(first.get('score', '—')).replace('.', ','),
            span([p['bytes'] for p in records], 0) if 'bytes' in first else '—',
            str(differences) if 'differences' in first else '—'
        ]) + ' |')
Path(sys.argv[2]).write_text(json.dumps(data, ensure_ascii=False, indent=2) + '\n')
