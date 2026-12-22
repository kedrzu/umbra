# Sourced by the setup-*.sh installers after they parse their arguments. What they install (launchd
# jobs, Paseo schedules, containers) keeps the path of the checkout it came from, and a worktree is
# removed when its workspace is archived. So in a worktree only --status and --dry-run may run.
if [ -f "$PROJECT_ROOT/.git" ] && [ "${MODE_ACTION:-}" != "status" ] && [ "${DRY_RUN:-0}" != "1" ]; then
    main_checkout=$(git -C "$PROJECT_ROOT" rev-parse --path-format=absolute --git-common-dir)
    echo "To jest worktree: instalator zapisałby ścieżkę, która zniknie po archiwizacji." >&2
    echo "Najpierw scripts/land.sh, potem: ${main_checkout%/.git}/$(basename "$0")" >&2
    exit 1
fi
