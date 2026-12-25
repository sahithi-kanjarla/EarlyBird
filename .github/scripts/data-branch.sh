#!/usr/bin/env bash
# Keep pipeline state (job history, discovery leads) on the `data` branch, never on main.
#
#   data-branch.sh restore FILE...   copy FILEs from the data branch, if they are there
#   data-branch.sh save FILE...      put FILEs on the data branch, keeping its other files
#
# The branch holds a single commit that each save replaces, so the repository does not
# grow by a few MB every run. A save starts from the branch's latest commit, so two
# workflows saving different files do not overwrite each other, and pushes with
# --force-with-lease so a save that raced another one retries instead of clobbering it.
set -euo pipefail

BRANCH="${DATA_BRANCH:-data}"
REMOTE="${DATA_REMOTE:-origin}"
cmd="${1:?usage: data-branch.sh restore|save FILE...}"
shift

again() {  # run a git command up to 3 times: one network hiccup must not lose a run
  local n
  for n in 1 2 3; do
    "$@" && return 0
    sleep $((n * ${RETRY_WAIT:-5}))
  done
  return 1
}

tip() {  # the data branch's commit on the remote, or nothing if it does not exist yet
  again git ls-remote --heads "$REMOTE" "$BRANCH" | cut -f1
}

restore() {
  local sha
  sha="$(tip)"
  if [ -z "$sha" ]; then
    echo "No '$BRANCH' branch yet: starting without saved state."
    return 0
  fi
  again git fetch --quiet --depth=1 "$REMOTE" "$sha"
  for f in "$@"; do
    if git cat-file -e "$sha:$f" 2>/dev/null; then
      mkdir -p "$(dirname "$f")"
      git cat-file blob "$sha:$f" >"$f"
      echo "Restored $f ($(wc -c <"$f") bytes) from $BRANCH@${sha:0:7}"
    else
      echo "No $f on $BRANCH yet."
    fi
  done
}

save() {
  export GIT_AUTHOR_NAME="${GIT_AUTHOR_NAME:-github-actions[bot]}"
  export GIT_AUTHOR_EMAIL="${GIT_AUTHOR_EMAIL:-41898282+github-actions[bot]@users.noreply.github.com}"
  export GIT_COMMITTER_NAME="$GIT_AUTHOR_NAME" GIT_COMMITTER_EMAIL="$GIT_AUTHOR_EMAIL"
  local attempt sha index tree commit
  for attempt in 1 2 3 4 5; do
    sha="$(tip)"
    index="$(mktemp)"
    rm -f "$index"
    if [ -n "$sha" ]; then
      again git fetch --quiet --depth=1 "$REMOTE" "$sha"
      GIT_INDEX_FILE="$index" git read-tree "$sha"
    fi
    for f in "$@"; do
      [ -f "$f" ] || { echo "save: $f does not exist" >&2; return 1; }
      GIT_INDEX_FILE="$index" git update-index --add \
        --cacheinfo "100644,$(git hash-object -w "$f"),$f"
    done
    tree="$(GIT_INDEX_FILE="$index" git write-tree)"
    rm -f "$index"
    commit="$(git commit-tree "$tree" -m "Pipeline state from ${GITHUB_WORKFLOW:-a manual run} (${GITHUB_RUN_ID:-local})")"
    if git push --quiet --force-with-lease="refs/heads/$BRANCH:$sha" "$REMOTE" "$commit:refs/heads/$BRANCH"; then
      echo "Saved $* to $BRANCH@${commit:0:7}"
      return 0
    fi
    echo "Save raced another run (attempt $attempt); retrying." >&2
    sleep $((attempt * 5))
  done
  echo "Could not save state to $BRANCH." >&2
  return 1
}

case "$cmd" in
  restore) restore "$@" ;;
  save) save "$@" ;;
  *) echo "unknown command: $cmd" >&2; exit 2 ;;
esac
