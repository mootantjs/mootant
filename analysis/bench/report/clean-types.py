"""Store timings and comparisons for clean TS passes, omitting local manifest paths."""
from collections import Counter
import json
from pathlib import Path
import sys

work = Path(sys.argv[1])
series = []
labels = ['seed', 'base.1', 'probe.1', 'probe.2', 'base.2', 'base.3', 'probe.3', 'probe.4',
              'base.4', 'flag.seed', 'flag.same', 'flag.edit', 'flag.fresh', 'flag.restored',
              'flag.appeared', 'flag.now']
if (work / 'initial').exists():
    labels.extend(f'initial/{case}' for case in ('base.1', 'probe.1', 'probe.2',
                                                 'base.2', 'base.3', 'probe.3'))
for label in labels:
    time = json.loads((work / (label + '.time')).read_text())
    report = json.loads((work / (label + '.json')).read_text())
    summary = report['summary']
    assert time['exit'] == 0 and summary['totalErrors'] == 0
    point = dict(label=label, start=time['start'], end=time['end'], exit=time['exit'],
                 wallMs=round(time['ms'], 3), duration=summary['duration'],
                 statuses=Counter(m['status'] for m in report['mutants']),
                 totalCached=summary['totalCached'], runs=summary['runs'],
                 hit=(work / (label + '.hit')).is_file(),
                 diagnostics=[d['code'] for d in report['diagnostics']])
    if label.startswith('initial/'):
        manifest = work / (label + '.snapshot')
        point['manifestBytes'] = manifest.stat().st_size if manifest.exists() else None
        assert summary['totalCached'] == 0 and point['runs'].get('dry') == 1
    if label.startswith('flag.'):
        point['verdicts'] = [{k: m.get(k) for k in ('id', 'status', 'message', 'killedIn', 'cached')}
                             for m in report['mutants']]
    strict = work / (label + '.strict.json')
    if strict.exists():
        result = json.loads(strict.read_text())
        point['same'] = result['summary']['same']
        point['differences'] = result['differences']
    series.append(point)
data = dict(series=series)
for label in ('original', 'flag'):
    snapshot = work / (label + '.snapshot')
    if snapshot.exists():
        records = json.loads(snapshot.read_text())['records']
        data[label] = dict(bytes=snapshot.stat().st_size,
                           queries=Counter(json.loads(query)[0] for query, _ in records))
        if label == 'flag':
            data[label]['lookups'] = [
                json.loads(query)[0] + ' ' + Path(json.loads(query)[1]).name
                for query, _ in records if '/types-probe/kind' in query]
print(json.dumps(data, ensure_ascii=False, indent=2))
