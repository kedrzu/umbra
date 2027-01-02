#!/bin/bash
# Prints every artist the person already knows, one per line: played (all ranges of `top`), followed, and
# those of every saved track. The music skill leaves them out when it looks for something new.
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/.."

work=$(mktemp -d "${TMPDIR:-/tmp}/known-artists.XXXXXX")
trap 'rm -rf "$work"' EXIT

# pages <name> <column> <command…>: a list command page by page into $work/<name>.out. Each page names the
# option for the next one on stderr.
pages() {
    local name=$1 column=$2 next=()
    shift 2
    while true; do
        bun cli/umbra.ts spotify "$@" --limit 50 ${next[@]+"${next[@]}"} 2> "$work/$name.err" \
            | cut -f"$column" >> "$work/$name.out" || { cat "$work/$name.err" >&2; return 1; }
        read -ra next <<< "$(sed -n 's/^More results: rerun with \(.*\)\.$/\1/p' "$work/$name.err")"
        [ ${#next[@]} -gt 0 ] || break
    done
}

# The first call alone: it refreshes the sign-in, and a missing one is reported once.
bun cli/umbra.ts spotify me > /dev/null

pids=()
for range in short medium long; do
    pages "top-$range" 2 top artists --range "$range" & pids+=($!)
done
pages following 2 following & pids+=($!)
pages saved 3 saved tracks & pids+=($!)
for pid in "${pids[@]}"; do
    wait "$pid"
done

# A track lists all its artists in one column.
tr ',' '\n' < "$work/saved.out" | cat - "$work"/top-*.out "$work/following.out" | sed 's/^ *//; s/ *$//' | sort -fu
