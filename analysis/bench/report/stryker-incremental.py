"""Recompute the Stryker part from a dedicated incremental worktree's runs/."""
import argparse
import hashlib
import json
import re
from collections import Counter, defaultdict
from pathlib import Path
from statistics import median


def read_report(path, tag):
    report = json.loads((path / (tag + '.json')).read_bytes())
    config = report['config']
    assert report['framework']['version'] == '10.2.0'
    assert config['coverageAnalysis'] == 'perTest' and config['concurrency'] == 3
    assert config['incremental'] == (not tag.startswith(('cold', 'fresh')))
    assert set(config['mutate']) == set(report['files'])
    tests = {}
    for file, info in report['testFiles'].items():
        for test in info['tests']:
            tid = test['id']
            assert tid not in tests
            tests[tid] = [file, test['name'], test.get('location')]
    rows = {}
    for file, info in report['files'].items():
        for item in info['mutants']:
            key = item['id']
            assert key not in rows
            killer = item.get('killedBy') or []
            rows[key] = {
                'identity': [file, item['mutatorName'], item['location'], item.get('replacement')],
                'status': item['status'],
                'static': item.get('static'),
                'raw': killer,
                'test': [tests.get(tid, [None, tid, None]) for tid in killer],
                'file': [tests.get(tid, [None])[0] for tid in killer],
            }
    return rows


def compare(before, after):
    shared = sorted(set(before) & set(after))
    result = {
        'removed': sorted(set(before) - set(after)),
        'added': sorted(set(after) - set(before)),
    }
    for field in ('identity', 'status', 'raw', 'file', 'test'):
        result[field] = [k for k in shared if before[k][field] != after[k][field]]
    return result


def summarize(path, tag, rows):
    data = json.loads((path / (tag + '.time')).read_bytes())
    assert data['exit'] == 0 and data['signal'] is None
    record = {k: data[k] for k in ('start', 'end', 'ms', 'exit')}
    record['ms'] = round(record['ms'], 3)
    record['statuses'] = Counter(r['status'] for r in rows.values())
    record['unresolved'] = [k for k, row in rows.items() if None in row['file']]
    if tag.startswith(('warm', 'edit')):
        text = re.sub(r'\x1b\[[0-9;]*m', '', (path / (tag + '.out')).read_text())
        match = re.search(r'(\d+) of (\d+) mutant result\(s\) are reused', text)
        assert match and int(match[2]) == len(rows)
        record['reused'] = int(match[1])
        record['log'] = [line.strip() for line in text.splitlines() if any(
            phrase in line for phrase in ['using incremental report', 'Initial test run succeeded',
                                          'Mutants:', 'Tests:', 'are reused'])]
    return record


def by_status(rows):
    groups = defaultdict(list)
    for key, row in sorted(rows.items()):
        groups[row['status']].append(key)
    return groups


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('path', type=Path)
    parser.add_argument('result', type=Path)
    args = parser.parse_args()
    path = args.path
    tags = ['seed', 'fresh'] + [f'{case}.{i}' for case in ('cold', 'warm', 'edit') for i in range(1, 4)]
    inputs = {tag: read_report(path, tag) for tag in tags}
    data = {
        'node': (path / 'node').read_text().strip(),
        'commit': (path / 'commit').read_text().strip(),
        'files': (path / 'checksums').read_text().splitlines(),
        'seedHash': hashlib.sha256((path / 'seed.incremental.json').read_bytes()).hexdigest(),
        'referenceStatuses': {tag: by_status(inputs[tag]) for tag in ('seed', 'fresh')},
        'seedToFresh': compare(inputs['seed'], inputs['fresh']),
        'witnesses': {},
        'unresolvedExamples': {
            key: dict(links=row['raw'], static=row['static'], status=row['status'])
            for key, row in inputs['seed'].items() if None in row['file']
        },
        'points': {},
    }
    for tag in tags:
        rows = inputs[tag]
        row = summarize(path, tag, rows)
        source = json.loads((path / (tag + '.json')).read_bytes())['files']
        row['sources'] = {
            k: hashlib.sha256(v['source'].encode('utf8')).hexdigest() for k, v in source.items()
        }
        if tag not in ('seed', 'fresh'):
            reference = 'fresh' if tag.startswith('edit') else 'seed'
            row['reference'] = reference
            row['differences'] = compare(inputs[reference], rows)
            assert row['sources'] == data['points'][reference]['sources']
            for field in ('status', 'identity', 'file', 'test'):
                keys = row['differences'][field]
                if keys:
                    group = tag.split('.')[0]
                    data['witnesses'].setdefault(group + '.' + field, {
                        'key': keys[0], reference: inputs[reference][keys[0]], tag: rows[keys[0]]
                    })
        data['points'][tag] = row
    assert data['points']['seed']['sources'] != data['points']['fresh']['sources']
    if (path / 'm-fresh.json').exists():
        report = json.loads((path / 'm-fresh.json').read_bytes())
        spec = json.loads((path / 'm-fresh.time').read_bytes())
        assert spec['exit'] == 0 and spec['signal'] is None
        assert report['summary']['totalErrors'] == 0
        assert report['summary']['totalCached'] in (0, None)
        assert len({m['id'] for m in report['mutants']}) == len(report['mutants'])
        controls = dict(start=spec['start'], end=spec['end'],
                        statuses=Counter(m['status'] for m in report['mutants']),
                        reference={'m-warm': 'm-cold.1', 'm-edit-inc': 'm-fresh'},
                        comparisons={})
        for mode in ('m-warm', 'm-edit-inc'):
            for i in (1, 2, 3):
                label = f'{mode}.{i}'
                result = json.loads((path / (label + '.strict.json')).read_bytes())
                assert result['summary']['compared'] == 'status, file, test, cause'
                controls['comparisons'][label] = {
                    'same': result['summary']['same'], 'differences': result['differences'],
                    'transitions': result['transitions']
                }
        data['mootantControls'] = controls
    args.result.write_text(json.dumps(data, ensure_ascii=False, separators=(',', ':')) + '\n')
    for case in ('cold', 'warm', 'edit'):
        entries = [data['points'][f'{case}.{i}'] for i in (1, 2, 3)]
        times = [e['ms'] for e in entries]
        print(case, f'{median(times):.1f} [{min(times):.1f}–{max(times):.1f}]',
              'reuse', [e.get('reused') for e in entries],
              'unresolved', [len(e['unresolved']) for e in entries])
        for key in ('removed', 'added', 'identity', 'status', 'raw', 'file', 'test'):
            print(key, [len(e['differences'][key]) for e in entries], end=' ')
        print()


if __name__ == '__main__':
    main()
