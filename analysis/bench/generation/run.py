"""Run built CLI variants at a common checkout. Linux or macOS, Python 3.9+."""
import argparse
import datetime
import hashlib
import json
import os
import pathlib
import statistics
import sys
import time

Path = pathlib.Path


def now():
    return datetime.datetime.now(datetime.timezone.utc).isoformat(timespec='milliseconds')


def summary(points):
    for mode in sorted({p['mode'] for p in points}):
        for variant in dict.fromkeys(p['variant'] for p in points):
            rows = [p for p in points if p['mode'] == mode and p['variant'] == variant]
            if not rows:
                continue
            fmt = []
            for key in ('wallMs', 'cpuMs', 'peakMiB'):
                xs = [p[key] for p in rows]
                fmt.append(f'{statistics.median(xs):.1f} [{min(xs):.1f}–{max(xs):.1f}]')
            print(mode, variant, len(rows), *fmt, sep=' | ')


def measure(root, directory, name, mode, opts, iteration):
    output = directory / f'{name}.{mode}.stdout'
    error = directory / f'{name}.{mode}.stderr'
    command = ['node', str(root / 'bin/mootant.js'), 'list', *opts]
    with output.open('wb') as stdout, error.open('wb') as stderr:
        start = now()
        t = time.monotonic_ns()
        pid = os.fork()
        if not pid:
            os.dup2(stdout.fileno(), 1)
            os.dup2(stderr.fileno(), 2)
            os.execvp(command[0], command)
        _, status, usage = os.wait4(pid, 0)
        wall = (time.monotonic_ns() - t) / 1e6
        end = now()
    if status:
        raise SystemExit(f'{name}/{mode} failed {status} {error.read_text()[:500]}')
    return dict(mode=mode, variant=name, iteration=iteration, start=start, end=end,
                wallMs=round(wall, 3), cpuMs=round(1000 * (usage.ru_utime + usage.ru_stime), 3),
                peakMiB=round(usage.ru_maxrss / (2**20 if sys.platform == 'darwin' else 1024), 3),
                size=output.stat().st_size, out=hashlib.sha256(output.read_bytes()).hexdigest(),
                err=hashlib.sha256(error.read_bytes()).hexdigest())


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('out', type=Path)
    parser.add_argument('variants', nargs='*', help='name=path to a built checkout, base first')
    parser.add_argument('--rounds', type=int, default=5)
    parser.add_argument('--tasks', default='core,dense')
    parser.add_argument('--summary', action='store_true')
    parser.add_argument('--since-ref', default='7045cd2')
    parser.add_argument('--multi-ref', default='18bdaf9')
    args = parser.parse_args()
    log = args.out / 'list.jsonl'
    if args.summary:
        summary([json.loads(row) for row in log.read_text().splitlines()])
        return
    assert args.rounds >= 3
    directories = [item.split('=', 1) for item in args.variants]
    assert len(directories) >= 2
    assert len({name for name, _ in directories}) == len(directories)
    args.out.mkdir(parents=True, exist_ok=True)
    tasks = {
        'core': ['core', '--json'],
        'dense': ['generation-dense.ts', '--json', '--skipped', '--verbose'],
        'agent': ['core', '--format', 'agent'],
        'verbose': ['core', '--verbose', '--json', '--skipped'],
        'text': ['core'],
        'since': ['core', '--json', '--since', args.since_ref, '--skipped', '--verbose'],
        'empty': ['core', '--json', '--since', 'HEAD'],
        'multi': ['core', '--json', '--since', args.multi_ref, '--skipped'],
    }
    points = []
    with log.open('x') as result:
        for mode in args.tasks.split(','):
            fixture = Path('generation-dense.ts')
            if mode == 'dense':
                with fixture.open('x', encoding='utf8', newline='') as f:
                    for i in range(1200):
                        f.write(f'export function fn{i}(x: number, y: number) {{\r\n'
                                '  const limit = x >= 0 && x <= y\r\n'
                                "  return limit ? '💚' : x + y + 1\r\n}\r\n")
            try:
                expected = None
                for run in range(args.rounds):
                    offset = run % len(directories)
                    for name, root in directories[offset:] + directories[:offset]:
                        point = measure(Path(root).resolve(), args.out, name, mode, tasks[mode], run + 1)
                        print(json.dumps(point), file=result, flush=True)
                        points.append(point)
                        pair = (point['out'], point['err'])
                        if expected is None:
                            expected = pair
                        if pair != expected:
                            raise SystemExit(f'{name}/{mode} differs, inspect stdout and stderr')
            finally:
                if mode == 'dense':
                    fixture.unlink()
    summary(points)


if __name__ == '__main__':
    main()
