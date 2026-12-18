# Companion profiles and wardrobe

## What belongs to a companion

The desktop client resolves the active ID in [the startup hook](../src/hooks.client.ts) before SvelteKit imports stores. The app waits for the live character read before showing controls. The app checks the row ID on each character read and again inside each save transaction. If a previously seen row disappears or its ID changes, the app stops that operation before it can write. [The inventory](../src/lib/db/storage-inventory.ts) owns the database names, file directories, keys and channels.

| Owner | Data |
| --- | --- |
| Device | UI language, theme, global shortcuts, window preferences, companion directory and local recovery files |
| Companion | Character, relationship, events, memories, turns, settings, providers, MCP configuration, voice, display, reminders, avatars, looks, animations, backgrounds and photos |
| Window and companion | Unsent text, plus up to 20 visible turn IDs to restore the chat panel on a switch |
| Activation | Live requests, approvals, microphone capture, audio, selected look, cooldown and window messages |

The original ID points to the released databases and keys for saves on schema 2 or later. Additional profiles use UUIDs. Names are labels. Renaming leaves the storage location and persona alone. Never derive a path from a label. Older versions clear keys starting with `utsuwa-`, so additional profiles and the directory use dot prefixes.

Schema 1 had several personas in one database. On desktop the first launch saves an encrypted copy and keeps the old database and persona cards intact. It matches histories by persona ID and prepares one database per persona. A message without a persona ID follows its session. A tagged message can also identify a session that lacks an owner. If the IDs disagree, the upgrade stops before publishing any profiles. The previously active persona keeps the old connections and media. If the active ID is missing, the old default persona takes priority. Each additional persona starts without connections or media. A pending conversion records the backup and the destination IDs. Retry reads back any completed pages, checks them against the backup and writes missing pages. The directory exposes all converted profiles in one transaction after verification.

A new companion starts without connections. Explicit provider reuse copies one provider ID, key and endpoint. The model, generation settings, voice, conversation, MCP credentials and approvals stay separate. Any user of the same desktop account can open any of these profiles.

## Switching and recovery

1. The coordinator pauses the main window and overlay. Busy replies, recording, pending uploads, unresolved tools and attached images block switching. Each window saves its draft and flushes pending writes. Changing the desktop language uses the same check because both windows must reload.
2. New companions and restores go to fresh stores. Both windows check the destination. The directory transaction compares the prior revision and commits the active ID and activation together. A stale writer cannot win a second time.
3. Each window reads the committed directory and reloads when its activation changes. Callbacks retain the old storage binding. A late broadcast cannot join a later activation, even if the user switched back to the same companion.
4. In-place imports and resets verify a backup before recording an intent in the directory. A crash leaves the affected save blocked until recovery. A partial deletion stays archived for retry. Permanent deletion requires the exact name of an archived secondary profile.

The directory has two copies in a single IndexedDB database. They protect against an unreadable record. Whole-store recovery also checks the per-profile databases. If normal startup cannot identify a safe target, it stops before opening writable stores. Recovery preserves the prior directory records. Each profile has a separate local storage key with its ID and write status. If the directory disappears, the recovery picker checks that status before offering a profile. The original single-companion database predates those keys. A failed restore can leave readable chat rows before file verification and permission checks finish. On restart, the app keeps the partial copy in Archived companions for explicit deletion and never offers it as a working companion.

### Local backups

The [desktop commands](../src-tauri/src/recovery.rs) store encrypted files in `profile-recovery` under the app's local data directory. Each part uses AES-256-GCM with a fresh nonce, the backup ID and the part number. The app checks row and file counts against the source and rejects missing files or settings. It reads each part back before publishing the directory by rename. Before an import or reset, it also reopens the published copy and authenticates every part again. If that check fails, the source stays in place. An incomplete staging directory ends in `.pending` and stays out of the backup list. The first switch out of the original profile, manual backup, merge, replacement and reset all use the same format. When a backup contains multiple old personas, the restore picker opens one at a time.

Recovery files include credentials. Keep the whole recovery directory and its `device.key` together. The key lives under the same OS account. Someone with access to both can decrypt copies. Never commit a real save, recovery directory, key or trace from a user's app.

Restoration verifies records and file contents in a new profile before changing its permissions. The copy disables MCP servers, requires approval for tools and pauses unexecuted reminders. Review restored reminders in Settings > Data. The source keeps its own settings. Deleting a companion leaves the recovery copies until the user deletes them separately.

JSON exports are portable and readable. They omit credentials, settings, files and reminders. A user restoring on another device needs the original media files and fresh connections. For multi-persona JSON, the preview selects one card. It uses persona IDs and linked session IDs to match records. Ambiguous files fail validation before any changes.

## Running the checks

Use a disposable browser context and the dedicated native example. The example builds a random app ID and separate WebView data store. It refuses to run on macOS before 14, where the test cannot request a separate WebKit profile. This requirement applies only to the test executable.

```sh
pnpm install --frozen-lockfile
pnpm check
pnpm test
pnpm test:browser
WORKERS_CI=1 pnpm build
cargo fmt --manifest-path src-tauri/Cargo.toml -- --check
cargo test --locked --manifest-path src-tauri/Cargo.toml --lib
cargo check --locked --manifest-path src-tauri/Cargo.toml --all-targets
cargo clippy --locked --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings
```

The [branch workflow](../.github/workflows/desktop-profiles.yml) runs these native scenarios on macOS, Windows and Linux. To reproduce locally on macOS, run the following from the repository root. Use `linux` or `windows` for the platform variable on those systems. Linux needs a display or `xvfb-run -a`.

```sh
export TAURI_ENV_PLATFORM=macos
pnpm build
cargo run --locked --manifest-path src-tauri/Cargo.toml --example profile_smoke --features tauri/custom-protocol
UTSUWA_TEST_PERSONAS=1 cargo run --locked --manifest-path src-tauri/Cargo.toml --example profile_smoke --features tauri/custom-protocol

previous=$(mktemp -d)
git archive d37d8928acea6252d5acae1ee1e2094a8fa694ce | tar -x -C "$previous"
(cd "$previous" && pnpm install --frozen-lockfile && pnpm build)
UTSUWA_TEST_RELEASE="$previous/build" cargo run --locked --manifest-path src-tauri/Cargo.toml --example profile_smoke --features tauri/custom-protocol
UTSUWA_TEST_FIRST_RUN=1 UTSUWA_TEST_RELEASE="$previous/build" cargo run --locked --manifest-path src-tauri/Cargo.toml --example profile_smoke --features tauri/custom-protocol
```

The first run opens two native WebViews with a synthetic populated save. It adds a wardrobe file, switches both windows, starts a switch from the overlay and checks that a reset requires the correct name. It compares the original records and file hashes after resetting the second companion. It delays the live character read to check that the restore button stays unavailable until the character loads. It restores each backup and checks permissions and paused reminders.

The second run opens a schema 1 save with two distinct histories. It checks both windows after switching companions and then changes the language to Japanese and Russian in Settings. Both windows must use the selected language and keep the same companion.

The third run edits the fixture with the released v0.23.1 frontend, upgrades, creates another companion, reopens the old frontend, uses its global reset and upgrades again. It compares saved records and file hashes. Finally it interrupts a second restore after the character state commits, deletes the test directory database and checks that recovery offers only complete companions.

The fourth run starts with empty storage. It creates a character in Japanese using v0.23.1, compares the whole saved character after upgrade, and makes a backup in Russian. It damages a setting in the test store and restores a separate copy. The test compares both character records with the released save and checks that recovery left the damaged setting alone.

Only the test executable serves the old frontend. It uses today's Tauri host and does not install or run an older OS package.

An old desktop build sees the original companion. Its reset can erase that original. Before downgrading, preserve the recovery directory and export any companions you need to transfer. Test a rollback only with disposable data.
