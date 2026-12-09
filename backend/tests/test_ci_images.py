"""The images CI runs, and what the app image ships (audit M-9, L4).

A tag is a name someone else can repoint. Three of them mattered here for
different reasons:

* the Postgres service image, where a moved tag means tests start failing
  with no commit to explain it;
* the Trivy scanner, which is handed the Docker socket and so runs with
  control of the daemon;
* the base images, already pinned before this task.

Dependabot does not update a service image or a `docker run` argument, so
these move only when a person moves them. That is the trade: a stale pin a
human can see beats a fresh one nobody chose.

"""
import pathlib
import re
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[2]
APP_IMAGE_WORKFLOW = ROOT / ".github" / "workflows" / "app-image.yml"
APP_DOCKERFILE = ROOT / "infra" / "azure" / "app.Dockerfile"
DOCKERIGNORE = ROOT / "infra" / "azure" / "app.Dockerfile.dockerignore"

# `name:tag` outside a comment, for the images we run rather than build.
TAGGED = re.compile(r"(?:image:\s*|docker run[^\n]*?\s)([a-z0-9./-]+):([\w.-]+)")


def _code(path: pathlib.Path) -> str:
    return "\n".join(
        line.split(" #")[0] if " #" in line else line
        for line in path.read_text(encoding="utf-8").splitlines()
        if not line.lstrip().startswith("#")
    )


class CiImagePinTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.code = _code(APP_IMAGE_WORKFLOW)

    def test_the_database_service_image_is_pinned_by_digest(self):
        self.assertRegex(self.code, r"image:\s*postgres@sha256:[0-9a-f]{64}")
        self.assertNotRegex(self.code, r"image:\s*postgres:")

    def test_the_scanner_is_pinned_by_digest(self):
        # it gets /var/run/docker.sock, so this one runs with control of
        # the daemon that builds and holds our images
        self.assertRegex(self.code, r"aquasec/trivy@sha256:[0-9a-f]{64}")
        self.assertNotRegex(self.code, r"aquasec/trivy:")

    def test_no_image_in_this_workflow_is_named_by_tag(self):
        for name, tag in TAGGED.findall(self.code):
            self.fail(f"{name}:{tag} is named by tag; pin it by digest")

    def test_the_scan_still_blocks_on_high_and_critical(self):
        # pinning the scanner is worth nothing if the gate stops failing
        self.assertIn("--severity HIGH,CRITICAL", self.code)
        self.assertIn("--exit-code 1", self.code)


class AppImageContentsTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.ignore = DOCKERIGNORE.read_text(encoding="utf-8")
        cls.workflow = _code(APP_IMAGE_WORKFLOW)

    def test_the_development_manifest_does_not_ship(self):
        # `COPY backend` takes the whole directory, so an exclusion here is
        # the only thing keeping it out. Shipped, it is a printed list of
        # every package and version, handed to anyone who pulls the image.
        self.assertIn("backend/requirements.txt", self.ignore)
        self.assertIn("backend/tests", self.ignore)

    def test_ci_checks_that_it_really_is_absent(self):
        # the ignore file is the intention; this is the observation
        self.assertIn("/app/backend/requirements.txt", self.workflow)


class BaseImagePatchTests(unittest.TestCase):
    """The base image is pinned by digest, so a fix Alpine ships after that
    digest was built reaches the app only if the Dockerfile asks for it."""

    @classmethod
    def setUpClass(cls):
        cls.code = _code(APP_DOCKERFILE)

    def test_openssl_is_raised_above_the_base_images_copy(self):
        self.assertIn("RUN apk upgrade --no-cache libcrypto3 libssl3", self.code)

    def test_busybox_is_raised_above_the_base_images_copy(self):
        # CVE-2026-140044 is reported on all three packages built from
        # BusyBox; leaving one out leaves the scan red.
        line = next(l for l in self.code.splitlines() if "apk upgrade" in l)
        for package in ("busybox", "busybox-binsh", "ssl_client"):
            self.assertIn(f" {package}", line)

    def test_sqlite_is_raised_above_the_base_images_copy(self):
        # CVE-2026-119373, -119374 and -119379: HIGH on sqlite-libs.
        line = next(l for l in self.code.splitlines() if "apk upgrade" in l)
        self.assertIn(" sqlite-libs", line)

    def test_only_named_packages_are_upgraded(self):
        # A bare `apk upgrade` would move every package on every build, with
        # no commit to explain a change in the image.
        for line in self.code.splitlines():
            if "apk upgrade" in line:
                self.assertRegex(line, r"apk upgrade --no-cache [a-z0-9]")

    def test_the_upgrade_runs_as_root_before_the_app_user_is_selected(self):
        self.assertLess(self.code.index("apk upgrade"), self.code.index("USER 10001"))


if __name__ == "__main__":
    unittest.main()
