"""Check a private, offline production/media restore against its MySQL snapshot."""
import argparse
import hashlib
import re
from pathlib import Path

KINDS = {"original", "preview", "thumbnail"}


def digest(path):
    result = hashlib.sha256()
    with path.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            result.update(chunk)
    return result.hexdigest()


def verify(manifest, folder, expected_sha256, assets):
    if assets < 1 or folder.is_symlink() or not folder.is_dir():
        raise ValueError("Expected a nonempty recovery point and a private directory")
    if manifest.is_symlink() or digest(manifest) != expected_sha256:
        raise ValueError("Wrong recovery manifest")
    files, variants, generations = set(), {}, {}
    with manifest.open(encoding="ascii") as rows:
        for row in rows:
            asset, generation, kind, key, checksum, size = row.rstrip("\n").split("\t")
            if (not re.fullmatch("[a-f0-9]{32}", asset)
                    or not re.fullmatch("[a-f0-9]{32}", generation)
                    or not re.fullmatch("[a-f0-9]{64}", checksum)
                    or generations.setdefault(asset, generation) != generation
                    or kind not in KINDS or key != f"{asset}-{generation}-{kind}"
                    or key in files or not size.isdecimal() or int(size) < 1):
                raise ValueError("Invalid or duplicate variant")
            path = folder / key
            if (path.is_symlink() or not path.is_file()
                    or path.stat().st_size != int(size) or digest(path) != checksum):
                raise ValueError(f"Missing or corrupt variant at row {len(files)+1}")
            files.add(key)
            variants.setdefault(asset, set()).add(kind)
    if len(variants) != assets or any(kinds != KINDS for kinds in variants.values()):
        raise ValueError("Asset count or variant set mismatch")
    if {p.name for p in folder.iterdir()} != files:
        raise ValueError("Unexpected files in recovery directory")
    return len(files)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("manifest", type=Path)
    parser.add_argument("folder", type=Path)
    parser.add_argument("--sha256", dest="expected_sha256", required=True)
    parser.add_argument("--assets", type=int, required=True)
    try:
        count = verify(**vars(parser.parse_args()))
    except (OSError, ValueError) as error:
        parser.exit(1, f"Verification failed: {error}\n")
    print(f"Verified {count} files across {count // 3} photos")
