import tempfile
import unittest
from pathlib import Path

from verify_property_restore import digest, verify


class RestoreTest(unittest.TestCase):
    def test_matched_and_inconsistent_copies(self):
        with tempfile.TemporaryDirectory() as tmp:
            folder = Path(tmp) / "media"
            folder.mkdir()
            manifest = Path(tmp) / "restore.tsv"
            asset, generation = "a"*32, "b"*32
            rows = []
            for kind in ("original", "preview", "thumbnail"):
                key = f"{asset}-{generation}-{kind}"
                photo = folder / key
                photo.write_bytes(b"fixture")
                rows.append(f"{asset}\t{generation}\t{kind}\t{key}\t{digest(photo)}\t7\n")
            manifest.write_text("".join(rows))
            approved = digest(manifest)
            self.assertEqual(3, verify(manifest, folder, approved, 1))
            self.assertRaises(ValueError, verify, manifest, folder, "0"*64, 1)
            self.assertRaises(ValueError, verify, manifest, folder, approved, 2)
            extra = folder / "orphan"
            extra.touch()
            self.assertRaises(ValueError, verify, manifest, folder, approved, 1)
            extra.unlink()
            photo.write_bytes(b"changed")
            self.assertRaises(ValueError, verify, manifest, folder, approved, 1)
            photo.unlink()
            self.assertRaises(ValueError, verify, manifest, folder, approved, 1)
            manifest.write_text("".join(rows[:2]))
            self.assertRaises(ValueError, verify, manifest, folder, digest(manifest), 1)
