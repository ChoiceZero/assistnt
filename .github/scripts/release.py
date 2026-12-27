#!/usr/bin/env python3
"""Pick the next release version and write its notes. Git tags are the source of truth.

  release.py plan  --channel stable|nightly
  release.py notes --tag 2026.12.2 [--previous 2026.12.1]
  release.py test

Year, month, and the count within the month: 2026.12.1, 2026.12.2, 2027.1.1. `plan` prints key=value lines
for $GITHUB_OUTPUT. `notes` needs `gh` and GH_TOKEN.
"""
import argparse
import datetime
import json
import os
import re
import subprocess

MAIN = "main"  # default branch: PRs from it (main -> release) are promotions, not changes


def run(*cmd):
    return subprocess.run(cmd, check=True, text=True, stdout=subprocess.PIPE).stdout


def parse(tags):
    """Return {(x, y, z): tag} for stable tags and {(channel, (x, y, z), n): tag} for prereleases."""
    pattern = re.compile(r"(\d+)\.(\d+)\.(\d+)(?:-([a-z]+)\.(\d+))?")
    stable, pre = {}, {}
    for tag in tags:
        m = pattern.fullmatch(tag)
        if not m:
            continue
        version = tuple(int(p) for p in m.group(1, 2, 3))
        if m[4]:
            pre[m[4], version, int(m[5])] = tag
        else:
            stable[version] = tag
    return stable, pre


def following(last, today):
    month = (today.year, today.month)
    return (*month, last[2] + 1 if last[:2] == month else 1)


def plan(tags, head_tags, channel, today=None):
    stable, pre = parse(tags)
    last = max(stable, default=(0, 0, 0))
    # A nightly already announced a version: that is the next one, unless the month has changed.
    pending = [version for _, version, _ in pre if version > last]
    target = max([following(last, today or datetime.date.today()), *pending])
    version = ".".join(map(str, target))
    last_stable = stable.get(max(stable)) if stable else ""

    if channel == "stable":
        previous = last_stable
    else:
        same = [key for key in pre if key[0] == channel]
        previous = pre[max(same)] if same else last_stable
        version += f"-{channel}.{max([n for _, v, n in same if v == target], default=0) + 1}"

    # Nothing to ship: this commit already has the release, or a stable one.
    skip = any(tag and tag in head_tags for tag in (previous, last_stable))
    return {
        "version": version,
        "tag": version,
        "previous": previous,
        "prerelease": str(channel != "stable").lower(),
        "skip": str(skip).lower(),
    }


def render(prs, shas, commits, tag, previous, repo_url):
    """List PRs whose merge commit is in the range; list commits only if there are none."""
    merged = [pr for pr in prs if (pr.get("mergeCommit") or {}).get("oid") in shas
              and (pr["headRefName"] != MAIN or pr["isCrossRepository"])]
    lines = ["## What's changed", ""]
    if merged:
        for pr in sorted(merged, key=lambda pr: pr["number"]):
            author = ((pr.get("author") or {}).get("login") or "ghost").removeprefix("app/")
            lines.append(f"- {pr['title']} by @{author} in {pr['url']}")
    else:
        lines += [f"- {commit}" for commit in commits] or ["- No changes"]
    lines.append("")
    if previous:
        lines.append(f"**Full changelog**: {repo_url}/compare/{previous}...{tag}")
    else:
        lines.append(f"**Full changelog**: {repo_url}/commits/{tag}")
    return "\n".join(lines) + "\n"


def notes(tag, previous):
    span = f"{previous}..HEAD" if previous else "HEAD"
    shas = set(run("git", "rev-list", span).split())
    commits = run("git", "log", "--no-merges", "--format=%s (%h)", span).splitlines()
    # shortcut: reads the 1000 newest merged PRs, page through them if one release exceeds that
    prs = json.loads(run("gh", "pr", "list", "--state", "merged", "--limit", "1000",
                         "--json", "number,title,url,author,mergeCommit,headRefName,isCrossRepository"))
    url = "{}/{}".format(os.environ["GITHUB_SERVER_URL"], os.environ["GITHUB_REPOSITORY"])
    return render(prs, shas, commits, tag, previous, url)


def test():
    december, january = datetime.date(2026, 12, 27), datetime.date(2027, 1, 2)

    def check(tags, channel, today, version, previous, head=()):
        result = plan(tags, head, channel, today)
        assert (result["version"], result["previous"]) == (version, previous), result
        return result["skip"]

    assert check([], "stable", december, "2026.12.1", "") == "false"
    check([], "nightly", december, "2026.12.1-nightly.1", "")
    tags = ["2026.12.1", "2026.12.2-nightly.9", "2026.12.2-nightly.10", "other"]
    check(tags, "nightly", december, "2026.12.2-nightly.11", "2026.12.2-nightly.10")
    check(tags, "stable", december, "2026.12.2", "2026.12.1")
    check(tags, "stable", january, "2027.1.1", "2026.12.1")
    check(tags, "nightly", january, "2027.1.1-nightly.1", "2026.12.2-nightly.10")
    assert check(tags, "stable", december, "2026.12.2", "2026.12.1", ["2026.12.1"]) == "true"


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    commands = parser.add_subparsers(dest="command", required=True)
    p = commands.add_parser("plan")
    p.add_argument("--channel", required=True, choices=["stable", "nightly"])
    n = commands.add_parser("notes")
    n.add_argument("--tag", required=True)
    n.add_argument("--previous", default="")
    commands.add_parser("test")
    args = parser.parse_args()
    if args.command == "plan":
        result = plan(run("git", "tag", "--list").split(),
                      run("git", "tag", "--points-at", "HEAD").split(), args.channel)
        print("\n".join(f"{key}={value}" for key, value in result.items()))
    elif args.command == "test":
        test()
    else:
        print(notes(args.tag, args.previous), end="")


if __name__ == "__main__":
    main()
