"""Report median, range and change from the baseline in each JSONL series."""
import json
import sys
from pathlib import Path
from statistics import median


def display(values):
    def fmt(value):
        return f'{value:.1f}'.replace('.', ',')
    return f'{fmt(median(values))} [{fmt(min(values))}–{fmt(max(values))}]'


def render(name):
    groups = {}
    for line in Path(name).read_text().splitlines():
        p = json.loads(line)
        if 'mismatches' in p:
            assert not p['mismatches']
            continue
        if 'before' in p:
            for phase in ('first', 'final'):
                groups.setdefault(phase, {}).setdefault(p['name'], []).append({
                    label: (p[phase][field] - p['before'][field]) / 1024
                    for label, field in [('VmSize', 'VmSize'), ('VmRSS', 'VmRSS'), ('VmPeak', 'VmPeak')]
                })
            continue
        group = p.get('phase', p.get('mode'))
        variant = p.get('name', p.get('variant'))
        groups.setdefault(group, {}).setdefault(variant, []).append(p)
    for group, variants in groups.items():
        for variant, rows in variants.items():
            metrics = [key for key in ('wallMs', 'cpuMs', 'peakMiB', 'VmSize', 'VmRSS', 'VmPeak') if key in rows[0]]
            fields = [group, variant, str(len(rows))]
            fields.extend(display([row[k] for row in rows]) for k in metrics)
            if 'wallMs' in metrics:
                base = median(r['wallMs'] for r in variants['base'])
                shift = 100 * (median(r['wallMs'] for r in rows) / base - 1)
                fields.append('—' if variant == 'base' else f'{shift:+.1f}%'.replace('.', ','))
            print('| ' + ' | '.join(fields) + ' |')


for name in sys.argv[1:]:
    render(name)
