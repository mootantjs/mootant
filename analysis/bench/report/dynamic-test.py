"""Check whether isolated failed assertions named tests absent from the dry run."""
from collections import Counter
import hashlib
import json
from pathlib import Path
from statistics import median
import sys


def read(path):
    return json.loads(path.read_bytes())


def digest(parts):
    return hashlib.sha256(json.dumps(parts, separators=(',', ':'), ensure_ascii=False).encode()).hexdigest()


def inspect_cache(path, mutants):
    dry = read(path / 'dry-v9.json')
    current = read(path / 'run-v9.json')['entries']
    prefix = path.parent.parent / 'projects/sprintf'
    phase = dry['phase']['dry']
    tests = {item['id'] for item in phase['tests']}
    absent = {}
    for mutant in mutants:
        key = mutant['id']
        for testfile in phase['files']:
            file = str(Path(testfile['file']).relative_to(prefix))
            slot = digest([key, file, testfile.get('project'), 'isolated', ''])[:32]
            entry = current.get(slot)
            if (entry and entry['test'] and entry['test'] not in tests
                    and entry['status'] == 'Killed' and entry['cause'] == 'assertion'):
                absent[key] = dict(file=file, test=entry['test'], line=mutant['line'],
                                   incremental=entry['incremental'] is not None)
    return dict(hasGeneration='generation' in dry, dryTests=len(tests),
                stored=len(current), absent=absent)


def describe(path):
    doc = read(path.with_suffix(path.suffix + '.json'))
    stats = doc['summary']
    assert stats['totalErrors'] == 0
    assert len(doc['mutants']) == len({m['id'] for m in doc['mutants']}) == stats['totalMutants']
    output = dict(statuses=Counter(m['status'] for m in doc['mutants']), runs=stats['runs'],
                  cached=stats['totalCached'], score=stats['score'],
                  diagnostics=[d['code'] for d in doc['diagnostics']])
    if len(doc['mutants']) <= 5:
        output['verdicts'] = [{k: m.get(k) for k in ('id', 'status', 'cause', 'killedIn', 'killedBy')}
                              for m in doc['mutants']]
    else:
        output['rerun'] = [m['id'] for m in doc['mutants']
                           if m['status'] in ('Killed', 'Survived') and not m.get('cached')]
    strict = Path(str(path) + '.strict.json')
    if strict.exists():
        report = read(strict)
        assert report['summary']['compared'] == 'status, file, test, cause'
        output.update(same=report['summary']['same'], differences=report['differences'])
    time = Path(str(path) + '.time')
    if time.exists():
        point = read(time)
        assert point['exit'] == 0 and point['signal'] is None
        output.update(start=point['start'], end=point['end'], ms=round(point['ms'], 3),
                      durations=stats['duration'])
        output['notes'] = [line for line in Path(str(path) + '.err').read_text().splitlines()
                           if 'dry run of an earlier run' in line]
    return output


root = Path(sys.argv[1]).resolve()
data = dict(cache={}, runs={}, fixtures={})
for mode in ('base', 'probe'):
    mutants = read(root / (mode + '.seed.json'))['mutants']
    data['cache'][mode] = inspect_cache(root / (mode + '.cache'), mutants)
    for index in ('seed', '1', '2', '3', '4'):
        label = mode + '.' + index
        data['runs'][label] = describe(root / label)
    rows = [data['runs'][mode + '.' + i] for i in ('1', '2', '3', '4')]
    times = [r['ms'] for r in rows]
    print(mode, round(median(times), 2), min(times), max(times),
          'unknown assertions', len(data['cache'][mode]['absent']),
          'cached', [r['cached'] for r in rows], 'strict', [r.get('same') for r in rows])
data['runs']['probe.mismatched'] = describe(root / 'probe.mismatched')
for runner in ('node-test', 'mocha', 'vitest', 'jest'):
    fixture = {}
    for name in ('seed', 'warm', 'fresh', 'edit', 'edited'):
        fixture[name] = describe(root / 'fixture' / (runner + '.' + name))
    data['fixtures'][runner] = fixture
    print(runner, fixture['warm']['runs'], fixture['warm']['statuses'],
          fixture['edit']['statuses'], [fixture[i].get('same') for i in ('seed', 'warm', 'edit')])
Path(sys.argv[2]).write_text(json.dumps(data, ensure_ascii=False, indent=2) + '\n')
