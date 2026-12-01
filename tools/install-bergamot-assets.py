#!/usr/bin/env python3
"""Install or verify the pinned assets for Fudoki's opt-in local Bergamot proof."""
import argparse
import hashlib
import json
import os
from pathlib import Path
from tempfile import NamedTemporaryFile
from urllib.request import urlopen


def matches(path, record):
    if not path.is_file() or path.stat().st_size != record['bytes']:
        return False
    with path.open('rb') as file:
        return hashlib.file_digest(file, 'sha256').hexdigest() == record['sha256']


def install(destination, record):
    destination.parent.mkdir(parents=True, exist_ok=True)
    with urlopen(record['url'], timeout=60) as response:
        with NamedTemporaryFile(dir=destination.parent, delete=False) as output:
            temporary = Path(output.name)
            try:
                remaining = record['bytes']
                while chunk := response.read(min(1024 * 1024, remaining + 1)):
                    remaining -= len(chunk)
                    if remaining < 0:
                        raise ValueError('response exceeds pinned size')
                    output.write(chunk)
                output.close()
                if not matches(temporary, record):
                    raise ValueError('file does not match pinned size and SHA-256')
                temporary.chmod(0o644)
                os.replace(temporary, destination)
            finally:
                temporary.unlink(missing_ok=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--check', action='store_true', help='Verify existing files without downloading.')
    args = parser.parse_args()
    root = Path(__file__).resolve().parents[1] / 'static/libs/bergamot'
    lock = json.loads((root / 'assets-lock.json').read_text(encoding='utf-8'))
    for record in lock['files']:
        filename = record['file']
        destination = root / 'assets' / lock['assetVersion'] / filename
        try:
            if not matches(destination, record):
                if args.check:
                    raise ValueError('missing or mismatched; run again without --check')
                print(f'Downloading {filename}…', flush=True)
                install(destination, record)
        except (OSError, ValueError) as error:
            parser.exit(1, f'{filename}: {error}\n')
    print(f"Verified {len(lock['files'])} pinned Bergamot assets in {destination.parent}.")


if __name__ == '__main__':
    main()
