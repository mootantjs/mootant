"""Count missing keys separately from explicit null in full JSON v5 reports."""
from pathlib import Path
import json
import sys

records = {}
for project in ('sprintf', 'ms'):
    for label in ('m-cold', 'm-warm'):
        for index in (1, 2, 3):
            name = f'{project}.{label}.{index}.json'
            doc = json.loads((Path(sys.argv[1]) / name).read_text())
            assert doc['schemaVersion'] == 5 and doc['listed'] == 'all'
            assert 'files' in doc and 'mutators' in doc
            items = doc['mutants']
            missing = [m for m in items if 'killedBy' not in m]
            records[name] = dict(
                total=len(items),
                known=sum(m.get('killedBy') is not None for m in items),
                explicitNull=sum('killedBy' in m and m['killedBy'] is None for m in items),
                missing=[{k: m[k] for k in ('id', 'line', 'status', 'killedIn', 'cause')}
                         for m in missing],
            )
print(json.dumps(records, indent=2))
