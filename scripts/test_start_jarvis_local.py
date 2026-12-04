import subprocess
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import start_jarvis_local as launcher


class ReleaseCheckoutTest(unittest.TestCase):
    tag = "release/web-2026.12.03-1"

    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.root = Path(directory.name)
        root_patch = patch.object(launcher, "ROOT", self.root)
        root_patch.start()
        self.addCleanup(root_patch.stop)
        self.git("init", "--quiet", "--initial-branch", launcher.PRODUCTION_BRANCH)
        self.git("config", "user.email", "release-test@example.invalid")
        self.git("config", "user.name", "Release test")
        (self.root / "package-lock.json").write_text("{}\n", encoding="utf-8")
        self.git("add", "package-lock.json")
        self.git("commit", "--quiet", "-m", "Release")
        self.commit = self.git("rev-parse", "HEAD")
        self.git("tag", "-a", self.tag, "-m", "Approved release")

    def git(self, *args):
        return subprocess.run(["git", *args], cwd=self.root, capture_output=True,
                              text=True, check=True).stdout.strip()

    def test_tagged_production_preserves_existing_lockfile_edit(self):
        lockfile = self.root / "package-lock.json"
        lockfile.write_text('{"existing": true}\n', encoding="utf-8")
        self.assertEqual(launcher.checked_out_release(None, False), (self.commit, self.tag))
        fingerprint = launcher.build_fingerprint({})
        lockfile.write_text('{"existing": false}\n', encoding="utf-8")
        self.assertNotEqual(launcher.build_fingerprint({}), fingerprint)
        self.assertEqual(lockfile.read_text(encoding="utf-8"), '{"existing": false}\n')
        self.assertEqual(self.git("rev-parse", "HEAD"), self.commit)

    def test_ahead_of_tag_is_refused_even_when_newer_commit_is_local(self):
        self.git("commit", "--quiet", "--allow-empty", "-m", "Unreleased work")
        for tag in (None, self.tag):
            with self.subTest(tag=tag), self.assertRaises(ValueError):
                launcher.checked_out_release(tag, False)

    def test_unrelated_changes_and_dev_mode_are_refused_on_production(self):
        with self.assertRaisesRegex(ValueError, "development branch"):
            launcher.checked_out_release(self.tag, True)
        (self.root / "unreleased.ts").write_text("export {};\n", encoding="utf-8")
        with self.assertRaisesRegex(ValueError, "local changes"):
            launcher.checked_out_release(self.tag, False)

    def test_development_and_explicit_detached_rollback(self):
        self.git("switch", "--quiet", "-c", "development/test")
        self.assertEqual(launcher.checked_out_release(None, True), (self.commit, None))
        self.git("switch", "--quiet", "--detach", self.tag)
        with self.assertRaisesRegex(ValueError, "Select the approved"):
            launcher.checked_out_release(None, False)
        self.assertEqual(launcher.checked_out_release(self.tag, False), (self.commit, self.tag))
        with self.assertRaisesRegex(ValueError, "Expected a release tag"):
            launcher.checked_out_release(self.tag + "~1", False)


if __name__ == "__main__":
    unittest.main()
