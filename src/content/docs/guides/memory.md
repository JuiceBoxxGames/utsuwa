---
title: Memory
description: What she remembers and how, the Memory settings page, semantic search, correcting and deleting memories, backups, and exactly what Clear All Data removes.
---

# Memory

She remembers what you tell her. Everything is stored on your device, and nothing is kept on a server. This page explains what she keeps, how to look at it, and how to fix or remove it.

## What she remembers

**Facts.** Short sentences about you, your relationship, and things you did together. They come from two places:

- With each reply, the model may write one memory about you when you share something worth keeping, like a preference, a plan, or someone in your life. It writes it in the third person and only from what you said.
- Utsuwa also picks out up to two likely facts from your message with simple rules, or one when the model already wrote one.

Each fact has a category: **About you**, **Relationship**, or **Shared experience**. When a new fact repeats one she already has, word for word or close in meaning, Utsuwa strengthens the existing fact instead of saving a copy.

**Conversation.** Every message you send and every reply she gives is saved as part of a session. When you come back later, past sessions get a short summary.

**Photos.** Images you show her in chat are kept on the photoboard, with her impression as a note. Open it with the photoboard button (top left, "Things you've shown her"). **Forget this** removes a photo.

**Relationship state.** Her mood, energy, stage, and relationship meters. See Settings > Character > **State & activity**.

**Reminders.** Timers and reminders she set for you. See the [Web Guide](/docs/guides/web-guide#reminders-and-timers).

### How she uses it

Before each reply, Utsuwa looks up the facts that match what you just said and adds them, with your recent messages, to her instructions. Important facts come up more often. In Dating sim mode, the facts also feed [personalized event moments](/docs/guides/expressions-and-moments#personalized-event-moments).

## Semantic search

Utsuwa finds memories by meaning, not just by matching words. Asking about "outdoor activities" can bring up a memory about hiking. This runs on your device with a small multilingual embedding model.

- **First run.** The app downloads the model from Hugging Face when it starts. After it loads, facts saved earlier without it are indexed in the background.
- **Offline or blocked.** If the model cannot download, memory still works. Utsuwa falls back to keyword search plus her most important facts. The memory graph stays empty until the model loads.
- **Privacy.** The model runs locally. Your memories are not sent anywhere to be searched.

## The Memory page

Open Settings > Memory, or click the brain button (top left) to go straight to the graph. The page has four tabs.

### Graph

A map of your memories. Lines connect memories that are similar in meaning.

- Toggle categories to filter the map.
- **Reset view** re-centers it. **Expand graph** opens it full size.
- Click a node, or pick one from **Inspect a memory**, to see **Memory details**: the text, how often it was referenced, and when it was created. **Open in Facts** jumps to that fact.

If the graph says "No connected memories yet", the embedding model has not loaded yet or your memories are not similar enough to connect. Your facts are still in the Facts tab.

### Facts

**Remembered facts** lists every fact, newest first, 25 per page.

- **Search memories** filters by text. **Category** filters by type.
- **Delete** removes a fact after you confirm with **Delete memory**.
- **Add a memory** saves a fact you write yourself. Choose a **Memory category** and an **Importance** from 0 to 100. Higher importance makes it come up more often.

### Sessions

- **Current** shows the saved messages of this session, or of the latest session after a reload.
- **Saved** lists past sessions with their summaries, message counts, and topics.

### Settings

**Memory storage** links to Settings > Data for backups. **Advanced** has two read-only tools: **State**, a view of her current character state, and **Parser test**, which shows how a sample reply would be parsed.

## Correcting a memory

Facts cannot be edited in place. To fix one:

1. Open Settings > Memory > **Facts** and find the fact with **Search memories**.
2. Click **Delete**, then **Delete memory**.
3. Under **Add a memory**, write the correct version and click **Add memory**.

You can also tell her in chat, for example "Actually, I moved to Osaka last year." She may save the new fact, but the old one stays until you delete it.

## Backups: export and import

Open **Settings > Data**. Choose a JSON file to move a companion between devices, or a desktop local backup to recover files and connections on the same computer.

### JSON save files

**Download Save File** exports the current character and personality, relationship progress, facts, sessions, chat history and completed events. Anyone who opens the file can read the conversations. Keep it somewhere private.

JSON leaves out credentials, settings, reminders, photos, avatars, wardrobe files, animations and backgrounds. Utsuwa rebuilds the search index when the embedding model loads.

Choose **Import Save** and check the preview. Desktop offers **Import as a new companion** by default. **Merge** keeps the current character and skips duplicate records. **Replace** replaces the character and history. On desktop it also clears that companion's reminders. Before a desktop merge or replacement, type the profile name and wait for Utsuwa to verify a local backup.

If an older save contains several companions, use **Companion to restore** to choose one. Check the name and message count in the JSON preview. Import the same file again to choose another companion. Utsuwa refuses a file if it cannot tell which companion owns a record.

### Desktop local backups

Use **Back up** to save the active companion with settings, saved connections, reminders and files. Utsuwa also makes a backup before creating the first extra companion and before a reset. Large photo collections and VRMs need extra disk space. If Utsuwa cannot verify the backup, it stops the change.

**Restore as new companion** leaves the source alone and opens a new profile. To prevent duplicate tasks, the copy starts with pending reminders paused and MCP servers disabled. Under **Restored reminders**, resume the future reminders you still need or delete them. Set a new reminder in chat if its time has passed. Check the connections under **Settings > MCP** before enabling them again.

Local backups use an encryption key in the app's data folder on this computer. Anyone who can open the app under the same desktop account can restore them. Losing the device or key can make those copies unavailable. Keep a separate JSON save and the originals of any files you need on another device.

## What Clear All Data removes

On the web, **Settings > Data > Clear All Data** asks you to confirm with **Yes, Delete Everything**. This clears character data, chats, memories, events, reminders, photos, avatars, looks, animations, backgrounds, connections and local preferences. The app reloads and starts setup again.

On desktop, **Reset** asks you to type the active profile name. It verifies a backup first, then clears that companion's data, files, settings and connections. It keeps other companions, device preferences and local backups. To remove a backup as well, use its trash button under **Local backups**. Resetting the app leaves downloaded files alone.
