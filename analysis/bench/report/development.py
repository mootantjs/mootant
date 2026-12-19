"""Combine the main Mootant cells with independent Stryker incremental cells."""
import argparse
from collections import Counter
import json
from pathlib import Path
from statistics import median


def span(xs, digits=2):
    def fmt(x):
        return f'{x:.{digits}f}'.replace('.', ',')
    return f'{fmt(median(xs))} [{fmt(min(xs))}–{fmt(max(xs))}]'


def read_mootant(path, project, mode):
    data = []
    reference = {}
    for i in (1, 2, 3):
        label = f'{project}.{mode}.{i}'
        report = json.loads((path / (label + '.json')).read_bytes())
        time = json.loads((path / (label + '.time')).read_bytes())
        assert time['exit'] == 0 and time['signal'] is None
        assert report['summary']['totalErrors'] == 0
        entries = {m['id']: (m['status'], m.get('killedIn'), m.get('cause'), m.get('killedBy'))
                   for m in report['mutants']}
        assert len(entries) == len(report['mutants']) == report['summary']['totalMutants']
        if not reference:
            reference = entries
        diff = {k: [reference.get(k), entries.get(k)] for k in sorted(set(reference) | set(entries))
                if entries.get(k) != reference.get(k)}
        notes = [line for line in (path / (label + '.err')).read_text().splitlines()
                 if 'dry run of an earlier run' in line]
        data.append(dict(start=time['start'], end=time['end'], ms=round(time['ms'], 3), notes=notes,
                         statuses=Counter(v[0] for v in entries.values()),
                         reused=report['summary']['totalCached'],
                         duration=report['summary']['duration'], runs=report['summary']['runs'],
                         strictDiffFromFirst=diff))
    return data


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('mootant', type=Path, help='runs directory of the primary benchmark')
    parser.add_argument('data', type=Path, help='directory with ms.json and sprintf.json from stryker-incremental.py')
    args = parser.parse_args()
    meta = {}
    for project in ('ms', 'sprintf'):
        stryker = json.loads((args.data / (project + '.json')).read_bytes())['points']
        for name, mode in [('cold', 'm-cold'), ('warm', 'm-warm'), ('edit', 'm-edit-inc')]:
            reference = [stryker[f'{name}.{i}'] for i in (1, 2, 3)]
            mootant = read_mootant(args.mootant, project, mode)
            meta[f'{project}.{mode}'] = mootant
            for tool, points in [('Mootant', mootant), ('Stryker', reference)]:
                ms = [p['ms'] for p in points]
                total = [sum(p['statuses'].values()) for p in points]
                actionable = [p['statuses'].get('Survived', 0) + p['statuses'].get('NoCoverage', 0)
                              for p in points]
                reused = [p.get('reused', 0) for p in points]
                per_mutant = [v / count for v, count in zip(ms, total)]
                per_candidate = [v / count for v, count in zip(ms, actionable)]
                fields = [project, name, tool, span([x / 1000 for x in ms]),
                          ', '.join(map(str, sorted(set(total)))),
                          ', '.join(map(str, sorted(set(actionable)))),
                          ', '.join(map(str, sorted(set(reused)))),
                          span(per_mutant, 1), span(per_candidate, 1)]
                print('| ' + ' | '.join(fields) + ' |')
    (args.data / 'mootant.json').write_text(json.dumps(meta, ensure_ascii=False, indent=2) + '\n')


if __name__ == '__main__':
    main()
