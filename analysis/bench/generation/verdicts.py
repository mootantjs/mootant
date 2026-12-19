"""Keep comparison inputs except nondeterministic timings and failure text."""
import json
from pathlib import Path
import sys

directory = Path(sys.argv[1])
variants = sys.argv[2:]
result = {}
for runner in ('node-test', 'jest', 'mocha', 'vitest'):
    def record(build):
        data = json.loads((directory / build / f'{runner}.json').read_text())
        assert data['runner'] == runner
        return [dict((k, m[k]) for k in ('id', 'status', 'killedIn', 'cause', 'killedBy'))
                for m in data['mutants']]

    base = record('base')
    outcomes = {}
    for name in variants:
        strict = json.loads((directory / name / f'{runner}.strict.json').read_text())
        summary = strict['summary']
        assert summary['same'] == len(base) == 3
        assert not strict['differences'] and summary['equivalent']
        assert record(name) == base
        outcomes[name] = {'same': summary['same'], 'differences': summary['differences'],
                          'compared': summary['compared']}
    result[runner] = {'base': base, 'comparisons': outcomes}
print(json.dumps(result, indent=2))
