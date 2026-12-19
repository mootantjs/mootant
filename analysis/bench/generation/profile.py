"""Summarize V8 samples by dist module, keeping inclusive counts non-additive."""
from collections import Counter
import json
from pathlib import Path
import sys


def label(frame):
    url = frame['url']
    if 'node_modules/' in url:
        return url.split('node_modules/')[-1].split('/')[0]
    if '/dist/' in url:
        return url.split('/dist/')[-1]
    if url.startswith('node:'):
        return url
    if not url:
        return frame['functionName'] or '(native)'
    return Path(url).name


def summarize(path):
    profile = json.loads(path.read_bytes())
    nodes = {item['id']: label(item['callFrame']) for item in profile['nodes']}
    parent = {child: item['id'] for item in profile['nodes'] for child in item.get('children', [])}
    own = Counter()
    inclusive = Counter()
    for leaf, hits in Counter(profile['samples']).items():
        own[nodes[leaf]] += hits
        active = set()
        current = leaf
        while current is not None:
            active.add(nodes[current])
            current = parent.get(current)
        for entry in active:
            inclusive[entry] += hits
    return own, inclusive


series = [summarize(Path(p)) for p in sys.argv[1:]]
for metric, index in [('self', 0), ('inclusive', 1)]:
    rows = [point[index] for point in series]
    labels = sorted(set().union(*rows), key=lambda key: (-sum(r[key] for r in rows), key))
    totals = [sum(point[0].values()) for point in series]
    print(metric, *totals, sep='\t')
    for label in labels:
        print(label, *(r[label] for r in rows), sep='\t')
