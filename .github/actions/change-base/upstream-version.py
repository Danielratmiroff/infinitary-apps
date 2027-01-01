"""Name the upstream commit a fork's branch brings in.

A branch that merges upstream's main into a fork holds every change upstream
merged since the fork last did, and measured from the fork's main it answers
for all of them: one such branch selected 4,346 test files and 605 journeys,
of which the fork's own changes reach about 400 and 195. Upstream's own checks
ran them all on its main. So the change is measured from the newest commit of
upstream's main the branch holds (docs/testing/fork-syncs.md).

Takes the branch's commit and the fork's main, and prints that upstream commit
when the fork's main does not hold it yet. Prints nothing when it does, as on
every other branch of the fork, or when GitHub names no parent the run's token
can read. Exits 1 when GitHub gives no answer in three tries: every job of a
run reads this for itself, and a job that fell back to main would split the
tests into other parts than the rest and leave some unrun.
"""

import http.client
import json
import os
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

TRIES = 3
# PRACTICE_LIST_PAUSE_SECONDS, which action.yml's own tries read, shortens the pauses in tests.
PAUSE_SECONDS = float(os.environ.get("PRACTICE_LIST_PAUSE_SECONDS", "10"))
TIMEOUT_SECONDS = 20
UNANSWERED = (OSError, ValueError, http.client.HTTPException)


def read(path):
    """The answer at `path` under this repository."""
    api = os.environ.get("GITHUB_API_URL", "https://api.github.com")
    request = urllib.request.Request(
        f"{api}/repos/{os.environ['GITHUB_REPOSITORY']}{path}",
        headers={"Accept": "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28"},
    )
    request.add_header("Authorization", f"Bearer {os.environ['BATCH_RUNS_TOKEN']}")
    for attempt in range(1, TRIES + 1):
        try:
            with urllib.request.urlopen(request, timeout=TIMEOUT_SECONDS) as answer:
                return json.load(answer)
        except UNANSWERED:
            if attempt == TRIES:
                raise
            time.sleep(attempt * PAUSE_SECONDS)


def compare(base, head):
    # The second page leaves out the file list, which the first page carries whole.
    return read(f"/compare/{urllib.parse.quote(base, safe=':')}...{head}?per_page=1&page=2")


def upstream_version(head, main):
    parent = read("").get("parent")
    if not parent:
        return None
    upstream = f"{parent['owner']['login']}:{parent['default_branch']}"
    try:
        version = compare(upstream, head)["merge_base_commit"]["sha"]
    except urllib.error.HTTPError as error:
        if error.code != 404:
            raise
        print(
            f"::warning title=Upstream version unknown::GitHub shows this run no {upstream}, "
            "so this check measures the branch from this repository's main.",
            file=sys.stderr,
        )
        return None
    return None if compare(main, version)["status"] in ("behind", "identical") else version


if __name__ == "__main__":
    try:
        found = upstream_version(*sys.argv[1:3])
    except UNANSWERED as error:
        print(f"Could not read the upstream version: {error}", file=sys.stderr)
        sys.exit(1)
    if found:
        print(found)
