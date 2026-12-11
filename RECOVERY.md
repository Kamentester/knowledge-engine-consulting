# Back up and restore an engine home

A backup includes **every engagement in one engine home**, along with case files, captured originals, indexes, the shared foundational library, and the private working model. Restore returns all of them to the backup point. It does not merge newer work or restore one engagement on its own.

## Make an offline backup

1. Stop agents, CLI commands, and document watchers that use this home. Finish or stop any file transfers and edits to the home. Keep it offline until the command finishes. The `--offline` flag confirms this precondition; it does not stop other processes.
2. Use the same absolute, canonical path you used for your engagements. Choose a new backup directory outside the engine home. Its parent must already exist. Use a trusted local filesystem and a private, encrypted volume for client work.
3. From the repository root, run the command below. Replace both example paths. Use an operator shell without `KNOWLEDGE_PROJECT` set.

```sh
ENGINE=/absolute/path/to/engine
BACKUP=/absolute/path/to/private/backups/before-upgrade
node native/workspace-cli.ts --home "$ENGINE" backup --offline "$BACKUP"
```

Look for `"status":"backed-up"`. The backup has a file inventory and SHA-256 checksums. They detect damage to the copy, but do not authenticate it. Keep the backup private; the command sets private file permissions but does not encrypt the copy. Keep the exact working release and its setup instructions separately. Use only trusted backups.

## Restore or roll back

1. Stop all access to the engine home again. Use the release that made the backup. Move any current home to a new, unused sibling name, and keep it for inspection. The restore command refuses an existing destination, including an empty directory. Do not point it at a different engine home: stored citations use the original path.
2. Run:

```sh
node native/workspace-cli.ts --home "$ENGINE" restore --offline "$BACKUP"
```

3. Look for `"status":"restored"`. The engine checks the copied files and SQLite databases before it makes the restored home visible. Run `list` to check the expected workspaces. In a known workspace, run `consult next` and check the saved revision and result. Reopen a saved citation with `data read` and inspect its original. If you use confirmed preferences, compare `user-model history` with the history you expect.

Keep the parked home until you accept the restore. If restore fails, inspect the error and check whether the destination exists before retrying or moving the parked home back. After a forced stop, a hidden `.ke-recovery-*` draft may remain next to the intended destination. Treat it as private, incomplete work, not a backup.

Rehearse before an upgrade with the [synthetic engagement](GETTING-STARTED.md). Make a backup, move the synthetic home aside, restore at the same path, and run the checks above. This tests recovery of saved work. It does not establish compatibility between database schemas in different releases.
