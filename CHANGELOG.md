# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.24.0] - 2026-12-18

Several companions on desktop, a wardrobe for every avatar, and new speech options ahead of OpenAI's TTS retirement.

### Added
- **Companion profiles (desktop):** keep more than one companion, each with their own chats, memories, relationship progress, personality, providers, voice settings, files, wardrobe and MCP permissions. Open **Settings > Character > Companions > Add companion**. A new companion starts fresh, or can copy one saved provider connection (key and endpoint) from the active companion. Switch from Character settings or the companion button in the main window or overlay; both windows switch together. Language, theme, shortcuts and window placement stay with the device ([#380](https://github.com/JuiceBoxxGames/utsuwa/pull/380)).
- **Local backups (desktop):** Settings > Data can now make encrypted local backups that include files, settings, credentials and reminders, not just the JSON save. Restoring always creates a separate companion, with MCP servers turned off and pending reminders paused until you review them. Utsuwa makes and verifies a backup before adding your first extra companion and before any import, replace or reset, and stops if the backup is incomplete ([#380](https://github.com/JuiceBoxxGames/utsuwa/pull/380)).
- **Recovery screen (desktop):** if a save can't be opened, Utsuwa pauses saving and offers to try again, open another companion, or restore a backup as a separate copy, instead of starting over ([#380](https://github.com/JuiceBoxxGames/utsuwa/pull/380)).
- **Wardrobe:** give an avatar extra looks. Under **Settings > Character**, pick a base avatar and choose **Add look** to add a complete VRM of the same character in another outfit or hairstyle. Wear it yourself, or turn on **Let my companion choose this look** so your companion can change outfits during a conversation. Only the look's name and description go to your AI provider; the file stays on your device. Works on web and desktop ([#380](https://github.com/JuiceBoxxGames/utsuwa/pull/380)).
- **OpenAI Realtime speech:** new OpenAI voice setups use GPT Realtime 2.1 Mini, OpenAI's replacement for its retiring speech models. Utsuwa checks that each reading matches the reply word for word and stays silent rather than play audio that drifted ([#370](https://github.com/JuiceBoxxGames/utsuwa/pull/370), [#371](https://github.com/JuiceBoxxGames/utsuwa/pull/371)).
- **Lokutor:** an optional speech provider with ten voices, set up with your own Lokutor API key. It does not speak Japanese, Chinese or Korean and has no speed setting ([#369](https://github.com/JuiceBoxxGames/utsuwa/pull/369), [#371](https://github.com/JuiceBoxxGames/utsuwa/pull/371)).
- **Fish Audio Drama 3** is now in the Fish Audio model picker. Switching models keeps your voice and speed ([#368](https://github.com/JuiceBoxxGames/utsuwa/pull/368), closes [#350](https://github.com/JuiceBoxxGames/utsuwa/issues/350)).

### Changed
- **OpenAI speech retirement:** OpenAI retires TTS-1, TTS-1 HD and GPT-4o Mini TTS on January 6, 2027. If you use one of them, Utsuwa keeps your setup until then and shows a notice in chat, Settings and onboarding. From January 6, text chat keeps working and speech stops until you choose GPT Realtime, another provider, or turn speech off. Fable, Onyx and Nova voices need a new voice under Realtime. Local TTS and OmniVoice are not affected ([#370](https://github.com/JuiceBoxxGames/utsuwa/pull/370), closes [#355](https://github.com/JuiceBoxxGames/utsuwa/issues/355)).
- **Settings > Data** now describes exactly what each option keeps. The JSON save still covers the character, history, memories and milestones only; it excludes keys, settings, reminders and files.
- **Languages:** every new screen, and the voice settings that were still in English, are translated into Japanese and Russian. Backup dates and sizes follow the language you pick in Settings.

### Fixed
- **Avatars:** a custom VRM's thumbnail now shows in the gallery right after import, in both Settings and onboarding ([#366](https://github.com/JuiceBoxxGames/utsuwa/pull/366), closes [#340](https://github.com/JuiceBoxxGames/utsuwa/issues/340)).
- **Linux desktop:** opening Settings or Brain no longer uses native page transitions, which can crash some WebKitGTK setups on Wayland with NVIDIA. If you were affected, please confirm on [#341](https://github.com/JuiceBoxxGames/utsuwa/issues/341) ([#367](https://github.com/JuiceBoxxGames/utsuwa/pull/367)).
- **Startup:** the app and the recovery screen now open even when browser storage is full.
- **Desktop:** changing the language no longer reloads a window in the middle of a reply or a save, and each window keeps its own unsent draft.

### Upgrading
- Your existing companion keeps its storage and opens as before. Nothing is moved until you add a second companion, and Utsuwa verifies a backup first.
- If you still have a very old save with several personas, Utsuwa leaves the original database in place and makes a separate companion for each persona. The active persona keeps your files and connections; the others start without them. If this runs out of disk space, free some up and choose **Try again**.
- Anyone who can sign in to your computer account can open every companion and local backup. Keep the whole `profile-recovery` folder, including `device.key`, if you copy backups elsewhere.
- Avoid resetting your companion from an older version of Utsuwa after upgrading. Older versions only know about the original companion.

## [0.23.1] - 2026-12-16

### Fixed
- Choosing a language in Settings now updates the web app and keeps your choice after a reload. The language menu is also available on phones.
- The desktop app and its overlay both use your saved language when they open.

## [0.23.0] - 2026-12-16

Utsuwa now speaks Japanese and Russian.

### Added
- **Languages:** pick English, 日本語, or Русский in Settings. The whole app follows your choice: onboarding, chat, every settings page, photo mode, reminders, the desktop overlay, and all 31 story moments. Story moments your companion writes themselves already follow the language you chat in ([#354](https://github.com/JuiceBoxxGames/utsuwa/pull/354), [#358](https://github.com/JuiceBoxxGames/utsuwa/pull/358), [#359](https://github.com/JuiceBoxxGames/utsuwa/pull/359), [#361](https://github.com/JuiceBoxxGames/utsuwa/pull/361), [#363](https://github.com/JuiceBoxxGames/utsuwa/pull/363)).
- **Russian:** the full app translation, reviewed by a native speaker. Contributed by @elatroniks-sudo ([#354](https://github.com/JuiceBoxxGames/utsuwa/pull/354), [#358](https://github.com/JuiceBoxxGames/utsuwa/pull/358), [#359](https://github.com/JuiceBoxxGames/utsuwa/pull/359), [#361](https://github.com/JuiceBoxxGames/utsuwa/pull/361)).
- **Japanese:** the full app translation, with Japanese quotation marks in story moments. It is machine-assisted, so corrections from Japanese readers are welcome ([#363](https://github.com/JuiceBoxxGames/utsuwa/pull/363)).

### Changed
- **OmniVoice:** the example server in `tools/omnivoice` now runs on audio.cpp instead of PyTorch. On a 12 GB card it uses about 1.3 GB of VRAM instead of 4.9 GB and starts speaking in under a second, which leaves room for a local language model on the same GPU. Utsuwa connects to it exactly as before; to switch, rebuild the container and download the GGUF model as described in the OmniVoice guide. Contributed by @dezihh ([#352](https://github.com/JuiceBoxxGames/utsuwa/pull/352)).
- **Desktop:** Tauri 2.13 with its plugins updated in step ([#351](https://github.com/JuiceBoxxGames/utsuwa/pull/351)).
- **Dependency updates:** Svelte, Tailwind 4.3.5, Pagefind 1.6, Inter 5.3, Wrangler, and serde_json ([#346](https://github.com/JuiceBoxxGames/utsuwa/pull/346), [#338](https://github.com/JuiceBoxxGames/utsuwa/pull/338), [#339](https://github.com/JuiceBoxxGames/utsuwa/pull/339), [#336](https://github.com/JuiceBoxxGames/utsuwa/pull/336), [#337](https://github.com/JuiceBoxxGames/utsuwa/pull/337), [#356](https://github.com/JuiceBoxxGames/utsuwa/pull/356)).

### Fixed
- **Languages:** the desktop overlay now uses your saved language and switches along with the main window, and the page language is set correctly, so Japanese text renders with Japanese character shapes and screen readers pick the right voice ([#362](https://github.com/JuiceBoxxGames/utsuwa/pull/362)).

## [0.22.0] - 2026-11-27

A new look across the app, docs, and website, and your companion can now show you pictures.

### Added
- **Pictures:** ask your companion to show you something ("show me a red panda") and Utsuwa searches with the picture tool you pick under Settings > MCP (SearXNG, Brave image search and similar). Results open in a floating panel that leaves your companion visible, remembers where you put it, and becomes a bottom sheet on narrow screens. The desktop overlay shows the same panel. Settings > MCP shows which search tool is in use and whether thumbnails can load. Contributed by @dezihh ([#345](https://github.com/JuiceBoxxGames/utsuwa/pull/345)).
- **Website:** a rebuilt utsuwa.ai with a film of Utsuwa on a laptop, a smart-home wall panel, and a phone, in day and night versions that follow your theme. A new "Under the hood" section shows MCP tools, memory, relationship stages, fully local setups, reminders, and the desktop overlay. A footer switch picks System, Light, or Dark ([#348](https://github.com/JuiceBoxxGames/utsuwa/pull/348)).

### Changed
- **Ink colors:** the blue accent is gone. Buttons, links, and highlights in the app, docs, and website are now ink: near-black in light mode, near-white in dark mode. Stats, the memory graph, and other data colors are unchanged ([#348](https://github.com/JuiceBoxxGames/utsuwa/pull/348)).
- **App icon:** the desktop app has a new monochrome 器 icon. You'll see it after updating ([#348](https://github.com/JuiceBoxxGames/utsuwa/pull/348)).
- **Phones:** replies now sit just above the chat bar instead of following your companion's face, so they no longer cover it or drift off screen ([#348](https://github.com/JuiceBoxxGames/utsuwa/pull/348)).
- **Docs and blog** use the website's header and footer, and the Japanese landing page uses a Japanese typeface with reworked copy ([#348](https://github.com/JuiceBoxxGames/utsuwa/pull/348)).
- New share images, README banners, and abstract blog thumbnails ([#348](https://github.com/JuiceBoxxGames/utsuwa/pull/348)).

### Fixed
- **Pictures:** mentioning a photo ("I took a photo of my cat today") no longer opens the picture panel or delays the reply. A search starts only when you ask to see something ([#347](https://github.com/JuiceBoxxGames/utsuwa/pull/347)).

## [0.21.4] - 2026-11-07

Local and custom providers that refused the desktop app now connect.

### Fixed
- **Desktop:** chat, model lists, ElevenLabs voices and OmniVoice voice management no longer depend on a provider's CORS settings. LM Studio with its CORS toggle off, Together, and other OpenAI-Compatible endpoints that turned the app away now connect, and a wrong API key shows the provider's real error instead of "Failed to fetch" ([#333](https://github.com/JuiceBoxxGames/utsuwa/pull/333), closes [#311](https://github.com/JuiceBoxxGames/utsuwa/issues/311)).
- **Desktop on Windows:** Ollama works with its default settings. You no longer need to set `OLLAMA_ORIGINS`; if you added it only for Utsuwa, you can remove it ([#333](https://github.com/JuiceBoxxGames/utsuwa/pull/333)).

### Changed
- **Dependency updates:** Tauri plugin patches (HTTP, file system, opener, global shortcut), `@xsai/stream-text` 0.5, Svelte 5.57.3, mdsvex 0.12.8 and Pagefind 1.5.2 ([#329](https://github.com/JuiceBoxxGames/utsuwa/pull/329), [#295](https://github.com/JuiceBoxxGames/utsuwa/pull/295), [#293](https://github.com/JuiceBoxxGames/utsuwa/pull/293), [#296](https://github.com/JuiceBoxxGames/utsuwa/pull/296), [#294](https://github.com/JuiceBoxxGames/utsuwa/pull/294)).

## [0.21.3] - 2026-11-03

A bug-hunting release: we audited chat, voice, memory, providers and the UI and fixed what turned up.

### Fixed
- **Voice:** streaming speech (OmniVoice) repeated the last sentence or two of a reply when the model paused while writing it ([#320](https://github.com/JuiceBoxxGames/utsuwa/pull/320), closes [#319](https://github.com/JuiceBoxxGames/utsuwa/issues/319)).
- **Voice:** sending a message while she was still talking could play two sentences over each other, and lip sync stopped for the rest of the reply ([#324](https://github.com/JuiceBoxxGames/utsuwa/pull/324)).
- **Voice:** a lone `<` or `{` in a reply, as in "if x < 5" or ":-{", silenced everything after it. Decimals, version numbers and web addresses like "3.5" or "utsuwa.ai" were spoken as separate pieces ([#324](https://github.com/JuiceBoxxGames/utsuwa/pull/324)).
- **Voice:** text written just before a reply was cut off mid-sentence went unspoken; Stop didn't stop streaming speech once the text had finished; a quick tap of push-to-talk could leave the microphone recording; and browser voice input always listened for English. It now follows your browser's language ([#324](https://github.com/JuiceBoxxGames/utsuwa/pull/324)).
- **Chat:** when a provider reported an error in the middle of a reply (Anthropic's "overloaded", OpenRouter error chunks), she answered "Hmm... *thinking*", and that stand-in was saved, spoken and counted toward your stats. Temporary errors are now retried quietly, other errors return your message to the composer, and an empty reply shows an error ([#326](https://github.com/JuiceBoxxGames/utsuwa/pull/326)).
- **Chat:** thinking models on Ollama and OpenRouter in the desktop app were cut off with "Reply timed out" while they were still thinking ([#326](https://github.com/JuiceBoxxGames/utsuwa/pull/326)).
- **Chat:** bulleted lists and multiplication vanished from replies, so "6 * 7 = 42" became "6  5". Chat bubbles also lost their line breaks, so lists ran together on one line ([#326](https://github.com/JuiceBoxxGames/utsuwa/pull/326), [#327](https://github.com/JuiceBoxxGames/utsuwa/pull/327)).
- **Chat:** a voice message or typed message sent while she was still replying, or while chat was turned off, was thrown away. It now goes back into the message box ([#326](https://github.com/JuiceBoxxGames/utsuwa/pull/326)).
- **Chat:** pressing Stop after the reply arrived left the raw reply text in the bubble, and a "Run tool?" prompt from a stopped turn could still run the tool later. The "retrying" notice now clears as soon as the reply arrives ([#326](https://github.com/JuiceBoxxGames/utsuwa/pull/326), [#327](https://github.com/JuiceBoxxGames/utsuwa/pull/327)).
- **Memory:** an updated fact ("I'm 26 now", "I moved to Osaka") was treated as a duplicate of the old one and dropped, and a memory added by hand in the memory inspector could disappear. The newer version now replaces the old one ([#322](https://github.com/JuiceBoxxGames/utsuwa/pull/322)).
- **Memory:** half-sentences like "User said: I'm not" were saved as memories when the model had nothing to remember ([#322](https://github.com/JuiceBoxxGames/utsuwa/pull/322)).
- **Events:** the "Return After Absence" and "Missed You" moments could never happen, and a moment you closed without choosing reopened after every message ([#322](https://github.com/JuiceBoxxGames/utsuwa/pull/322)).
- **Relationship:** affection and trust kept fading during time away in Companion Mode, where they can't be earned back, so switching back to Dating Sim could drop your stage ([#322](https://github.com/JuiceBoxxGames/utsuwa/pull/322)).
- Sending several photos in one message kept only one of them on the photo board ([#322](https://github.com/JuiceBoxxGames/utsuwa/pull/322)).
- Merging a backup into an existing companion could permanently block one-time story moments ([#322](https://github.com/JuiceBoxxGames/utsuwa/pull/322)).
- A day streak froze at 1 after one visit with the device clock set far ahead ([#322](https://github.com/JuiceBoxxGames/utsuwa/pull/322)).
- **Providers:** OpenAI-Compatible endpoints whose address already includes a version path (Z.ai `.../api/paas/v4`, GitHub Models `.../inference`, Gemini `.../v1beta/openai`) got `/v1` added and failed. An Ollama address ending in `/v1` showed no models ([#321](https://github.com/JuiceBoxxGames/utsuwa/pull/321)).
- **Providers:** the OpenAI model list hid o1, o3 and o4-mini but showed image, speech and transcription models that can't chat. Refreshing a custom provider's list replaced the model name you'd typed, and a model list from an unreachable server loaded forever with an empty error ([#321](https://github.com/JuiceBoxxGames/utsuwa/pull/321)).
- **Settings:** text you were typing in Settings > Character was wiped when a reply finished in the background ([#323](https://github.com/JuiceBoxxGames/utsuwa/pull/323)).
- **Photo mode:** the camera limits never switched on, so you could orbit under the floor ([#323](https://github.com/JuiceBoxxGames/utsuwa/pull/323)).
- Switching avatars quickly could save one avatar's thumbnail under another, and the desktop overlay leaked memory each time a new custom avatar was picked ([#323](https://github.com/JuiceBoxxGames/utsuwa/pull/323)).

### Changed
- **OpenAI-Compatible base URLs:** Utsuwa now adds `/v1` only when you enter just the host (like `http://192.168.1.5:8000`). An address that already has a path is used as is. If you entered a partial path that relied on the old behavior, such as `https://api.groq.com/openai`, add the `/v1` yourself ([#321](https://github.com/JuiceBoxxGames/utsuwa/pull/321)).
- **Security updates:** the desktop updater moves to 2.14.1, which clears a critical advisory in its zip library, along with rustls, time and other dependency fixes. 14 of 32 open advisories are cleared. The rest have no compatible fix yet; the pull request lists each one and why the risk is low ([#325](https://github.com/JuiceBoxxGames/utsuwa/pull/325)).

## [0.21.2] - 2026-11-01

### Fixed
- **Desktop:** Local TTS and voice input couldn't reach servers that don't send CORS headers, like macos-speech-server, and showed "Could not reach a local TTS server" even though the server worked from the terminal. The desktop app now sends these requests from its native core, so a local server needs no CORS setup ([#317](https://github.com/JuiceBoxxGames/utsuwa/pull/317), closes [#316](https://github.com/JuiceBoxxGames/utsuwa/issues/316)).
- Local TTS servers that only speak WAV refused every request. Utsuwa now asks local servers for WAV instead of MP3. Kokoro-FastAPI and openedai-speech support both ([#317](https://github.com/JuiceBoxxGames/utsuwa/pull/317)).
- A local TTS server with no voice list showed as unreachable in the provider menu. A missing voice list no longer counts as down ([#317](https://github.com/JuiceBoxxGames/utsuwa/pull/317)).

### Changed
- MCP tools that return images now give the model a short `[image: image/png]` note instead of the raw image data, which could fill its context. MCP responses over 12 MB are refused. This is the groundwork for picture search, contributed by @dezihh ([#307](https://github.com/JuiceBoxxGames/utsuwa/pull/307)).

## [0.21.1] - 2026-10-26

### Fixed
- **Desktop:** an Anthropic API key got a red border and no model list, though the same key worked on the website. The app asked Anthropic for its models without the header Anthropic requires for requests made straight from an app window, so they were refused. Chat already sent it ([#310](https://github.com/JuiceBoxxGames/utsuwa/pull/310), closes [#309](https://github.com/JuiceBoxxGames/utsuwa/issues/309)).

## [0.21.0] - 2026-10-25

### Added
- **Mouth movement** in Settings > Display, for custom avatars whose mouth opens too wide or barely moves when she talks. It goes from 0.5x to 1.5x, and the desktop overlay follows it ([#304](https://github.com/JuiceBoxxGames/utsuwa/pull/304)).

### Fixed
- **DeepSeek reminders never fired** when tools were on (an MCP server, or OmniVoice with native tool calling). The wake-up request ended on her last reply, which DeepSeek's thinking mode rejects with "reasoning_content must be passed back". Reminders now go out as their own turn, and nothing extra shows in the chat ([#301](https://github.com/JuiceBoxxGames/utsuwa/pull/301), closes [#288](https://github.com/JuiceBoxxGames/utsuwa/issues/288)).
- Models that think for a long time before the first word, like DeepSeek V4 Pro on a hard question, were cut off with "Reply timed out" after 90 seconds. Streamed thinking now counts as progress ([#301](https://github.com/JuiceBoxxGames/utsuwa/pull/301)).
- MCP tool rounds send the model's reasoning back, as DeepSeek's API requires ([#301](https://github.com/JuiceBoxxGames/utsuwa/pull/301)).
- Asking for a motion did nothing with OmniVoice native tool calling on. In that mode models reply with tool calls only and skip the block that carries motions and expressions. Both are now recovered, for built-in and custom motions ([#305](https://github.com/JuiceBoxxGames/utsuwa/pull/305), closes [#298](https://github.com/JuiceBoxxGames/utsuwa/issues/298)).
- Lip sync opened the mouth so far on loud audio that the jaw clipped through the face, on the stock avatars too. The five mouth shapes were stacking on top of each other; together they now open at most one full mouth ([#303](https://github.com/JuiceBoxxGames/utsuwa/pull/303), closes [#289](https://github.com/JuiceBoxxGames/utsuwa/issues/289)).
- Bold text vanished from replies and left `**` behind, so "the count is **42**" showed as "the count is **" ([#302](https://github.com/JuiceBoxxGames/utsuwa/pull/302)).
- **Linux:** voice input recorded nothing in the AppImage, whose bundled WebKitGTK can't record with MediaRecorder. It now records WAV in that case ([#285](https://github.com/JuiceBoxxGames/utsuwa/pull/285), closes [#277](https://github.com/JuiceBoxxGames/utsuwa/issues/277)).
- **Linux:** the desktop app always denied the microphone, and on hosts with a newer GStreamer the AppImage played no voice audio. The app now allows microphone access on Linux, and the AppImage bundles its own GStreamer plugins. The AppImage and its updates grow by about 11 MB ([#274](https://github.com/JuiceBoxxGames/utsuwa/pull/274), closes [#273](https://github.com/JuiceBoxxGames/utsuwa/issues/273) and [#272](https://github.com/JuiceBoxxGames/utsuwa/issues/272)).

### Changed
- Dependency rollup: Tauri 2.12.2 with plugin-fs 2.7.0 (which includes a security fix), three.js 0.186, and in-range updates that clear 15 of 18 audit advisories ([#283](https://github.com/JuiceBoxxGames/utsuwa/pull/283)).

## [0.20.3] - 2026-10-09

### Added
- A **Can see images** switch under the model in Settings > LLM Model, for the chat model and the separate vision model. The note under it says whether the provider reported the answer, it was guessed from the model name, or you set it. Flipping it back to the detected answer clears your choice. The paperclip follows the switch for whichever model gets photos ([#275](https://github.com/JuiceBoxxGames/utsuwa/pull/275)).

### Changed
- Utsuwa asks the provider which models take images instead of checking the name against a list. Ollama, LM Studio, and OpenRouter-style providers report it with their model lists, so a model like Gemma 4 in LM Studio works without an app update. On OpenAI, Anthropic, Google, and xAI, a new model can see photos unless it is a known text-only one. DeepSeek still trusts only Flash, because it ignores images it can't read instead of returning an error ([#275](https://github.com/JuiceBoxxGames/utsuwa/pull/275), closes [#265](https://github.com/JuiceBoxxGames/utsuwa/issues/265)).

### Fixed
- Some VRM models loaded too low in the frame, with only the upper body showing. Cleaning up unused joints applied the mesh's own offset a second time, so the avatar was placed from the wrong bounds ([#264](https://github.com/JuiceBoxxGames/utsuwa/pull/264)).

## [0.20.2] - 2026-10-05

### Fixed
- On the desktop app, MCP servers on any port other than 80 or 443 were refused with "url not allowed on the configured scope". That included Home Assistant on `:8123` and local servers on dev ports. The app's network permission only matched default ports; it now allows any port, which is what it was meant to do ([#262](https://github.com/JuiceBoxxGames/utsuwa/pull/262)).

### Changed
- The desktop app runs on Tauri 2.12, with the updater, HTTP, file, opener, shortcut, and process plugins on their latest 2.x releases ([#261](https://github.com/JuiceBoxxGames/utsuwa/pull/261)).
- Release builds use tauri-action v1, and CI uses newer setup-node, pnpm, upload-artifact, and rust-cache actions ([#260](https://github.com/JuiceBoxxGames/utsuwa/pull/260), [#218](https://github.com/JuiceBoxxGames/utsuwa/pull/218), [#219](https://github.com/JuiceBoxxGames/utsuwa/pull/219)).

## [0.20.1] - 2026-10-02

### Fixed
- On the desktop app the Character settings page scrolled the whole window, so it had a scrollbar inside a scrollbar and could scroll sideways too. Two hidden field labels were sitting outside the page's own scroll area. Now only the page scrolls ([#258](https://github.com/JuiceBoxxGames/utsuwa/pull/258)).
- The Quick Tests in Settings > Developer (Test Blink, Smile, Surprised, Sad, and Mouth Open) did nothing. They used face shapes most VRM models don't have, and the automatic mood, blink, and lip-sync faces overwrote them on the next frame anyway. Each test now uses the model's own expression when the detailed shapes aren't there. The tests and the expression sliders hold over the automatic faces until you reset them or leave the page ([#258](https://github.com/JuiceBoxxGames/utsuwa/pull/258)).

## [0.20.0] - 2026-10-02

### Added
- **Your own system prompt.** Settings > Character has a new System prompt field that replaces the built-in framing and rules at the top of every prompt, in both modes. Empty keeps the default, which the field shows as a placeholder. **Start from default** copies it in to edit, and **Reset to default** clears your version after you confirm. Memory, mood, relationship state, and the reply format are still added after it, so a custom prompt can't break replies ([#253](https://github.com/JuiceBoxxGames/utsuwa/pull/253), closes [#245](https://github.com/JuiceBoxxGames/utsuwa/issues/245)).
- `{{char}}` and `{{user}}` macros in Personality and the system prompt, so character cards from other frontends paste in cleanly. `{{char}}` becomes your companion's name and `{{user}}` becomes "the user" ([#253](https://github.com/JuiceBoxxGames/utsuwa/pull/253)).
- **A separate model for photos.** Settings > LLM Model > Vision sends photos to a different model, which describes them, and your chat model replies from that description without receiving the image. Text-only chat models can react to photos, and image tokens can go to a cheaper or local model. If the vision model isn't set up or can't be reached, the photo goes back to the chat box with an error; it never falls back to the chat model. The privacy notice names the provider that actually receives the photo ([#254](https://github.com/JuiceBoxxGames/utsuwa/pull/254), closes [#244](https://github.com/JuiceBoxxGames/utsuwa/issues/244)).

### Changed
- The hosted web app allows up to 240 API requests a minute per IP address. Normal use stays far below it; self-hosted builds are unchanged ([#251](https://github.com/JuiceBoxxGames/utsuwa/pull/251)).
- New landing page hero and download page, plus a dev log on the blog ([#243](https://github.com/JuiceBoxxGames/utsuwa/pull/243)).

### Fixed
- The DeepSeek model list was empty. DeepSeek renamed its models (`deepseek-chat` is now `deepseek-flash`, plus `deepseek-v4-pro`), and the list only kept the old names. `deepseek-flash` can now see photos; `deepseek-v4-pro` is text-only and says so ([#252](https://github.com/JuiceBoxxGames/utsuwa/pull/252), [#244](https://github.com/JuiceBoxxGames/utsuwa/issues/244)).
- The DeepSeek provider icon was an alert symbol, so the provider looked broken. It now shows DeepSeek's whale ([#255](https://github.com/JuiceBoxxGames/utsuwa/pull/255)).
- Character edits (name, personality, system prompt) save right away. Before, an edit made just before reloading or closing the window could be lost ([#253](https://github.com/JuiceBoxxGames/utsuwa/pull/253)).
- When the very first message in a chat failed before she answered, a photo attached to it was lost instead of going back to the chat box ([#254](https://github.com/JuiceBoxxGames/utsuwa/pull/254)).

## [0.19.2] - 2026-09-26

### Changed
- Temporary provider failures are retried automatically. Rate limits, overloaded servers, and dropped connections get up to two retries, after 2 and 4 seconds or after the provider's own `Retry-After` when it is 20 seconds or less, with a short "retrying" notice while it waits. Bad keys and bad requests are never retried, and neither is a reply that has already started. Stop cancels the wait ([#241](https://github.com/JuiceBoxxGames/utsuwa/pull/241)).
- A message that fails before she answers goes back into the chat box, photos included, so you can resend it without retyping and without the question landing in the history twice ([#241](https://github.com/JuiceBoxxGames/utsuwa/pull/241)).

### Fixed
- Custom OpenAI-compatible endpoints could never attach images, even with a vision model like Gemini through an aggregator. The paperclip now checks the model name for these endpoints, the same way it does for Ollama and LM Studio ([#240](https://github.com/JuiceBoxxGames/utsuwa/pull/240), fixes [#237](https://github.com/JuiceBoxxGames/utsuwa/issues/237)).
- Provider errors on the web app showed raw text like `Remote sent 401 response: {...}`. They now show the provider's own message, the same as the desktop app ([#241](https://github.com/JuiceBoxxGames/utsuwa/pull/241)).

## [0.19.1] - 2026-09-25

### Fixed
- After a gesture the avatar never fully returned to idle: the finished clip stayed at full weight and blended with the idle, so the arms hung between the two poses. The finished emote now fades out as the idle fades in ([#238](https://github.com/JuiceBoxxGames/utsuwa/pull/238)).
- The desktop overlay and the main window held separate conversations after startup. Every recorded turn is now shared between windows, so both show the same transcript and the model sees the same history ([#238](https://github.com/JuiceBoxxGames/utsuwa/pull/238)).

## [0.19.0] - 2026-09-25

This release is the codebase audit: three tranches of hardening, cleanup, and structure work with no new features. Every change was verified live before merging.

### Changed
- Chat requests always settle: a per-turn abort with a 90 second stall limit and a 10 minute cap, a Stop button while a reply streams, and a keepsake write that can no longer fail the turn ([#214](https://github.com/JuiceBoxxGames/utsuwa/pull/214)).
- One LLM transport for chat, memory extraction, and generated moments. On the hosted web build the memory extraction fallback now goes through the server route, so it works with cloud providers that block browser calls ([#223](https://github.com/JuiceBoxxGames/utsuwa/pull/223)).
- Toasts are accessible: one component with a live region, a real Dismiss button, and a timer that pauses on hover and focus. Event scenes are proper dialogs that take focus, keep Tab inside, close on Escape, and return focus ([#224](https://github.com/JuiceBoxxGames/utsuwa/pull/224)).
- Contrast fixed at the token level: secondary text passes 4.5:1 on every app fill, controls drawn on the accent blue use dark ink, blue text on neutral fills uses its own darker token, and error messages use error surfaces. One radius scale across controls, panels, and dialogs ([#229](https://github.com/JuiceBoxxGames/utsuwa/pull/229)).
- Photo mode and the camera panel use the shared tabs, segmented controls, and swatch sizes, announce captures, and return focus on close. The docs mobile drawer traps focus and closes on Escape ([#234](https://github.com/JuiceBoxxGames/utsuwa/pull/235)).
- Module settings are typed, with one defaults object each; saves missing a key now read its default ([#226](https://github.com/JuiceBoxxGames/utsuwa/pull/226)).
- The embedding model moved to `@huggingface/transformers` 3. Vectors are identical, so nothing re-indexes. The ONNX runtime now ships with the app instead of loading a script from a CDN ([#227](https://github.com/JuiceBoxxGames/utsuwa/pull/227)).
- Docs and blog index pages load only frontmatter, three.js sits in its own cached chunk, and the settings pages no longer download it ([#225](https://github.com/JuiceBoxxGames/utsuwa/pull/225)).
- Onboarding reuses the settings state, so switching TTS providers during setup no longer keeps the previous provider's model id ([#233](https://github.com/JuiceBoxxGames/utsuwa/pull/233)).
- Internal structure: the app and overlay share one session bootstrap; VrmModel, the chat send loop, and the OmniVoice settings are split into tested modules; dead code and duplicate helpers removed; the MCP guide documents the stdio allowlists and the tool confirmation flow ([#230](https://github.com/JuiceBoxxGames/utsuwa/pull/230), [#231](https://github.com/JuiceBoxxGames/utsuwa/pull/231), [#232](https://github.com/JuiceBoxxGames/utsuwa/pull/232), [#234](https://github.com/JuiceBoxxGames/utsuwa/pull/235)).

### Fixed
- Provider proxies reject private, loopback, and metadata hosts after DNS resolution and refuse redirects, closing SSRF bypasses ([#210](https://github.com/JuiceBoxxGames/utsuwa/pull/210)).
- Security headers on every route, a narrower desktop file scope, and an MCP stdio policy with a full command-line allowlist, an env allowlist, output caps, and a per-server confirmation ([#213](https://github.com/JuiceBoxxGames/utsuwa/pull/213)).
- Clear All Data removes every store and key, storage quota errors are reported instead of swallowed, and memories are capped in length ([#212](https://github.com/JuiceBoxxGames/utsuwa/pull/212)).
- CI cancels superseded runs, and the browser suite skips the avatar in tests that never look at it, cutting the desktop job from about 20 minutes to under 10 ([#211](https://github.com/JuiceBoxxGames/utsuwa/pull/211), [#228](https://github.com/JuiceBoxxGames/utsuwa/pull/228)).

### Upgrade notes
- Desktop builds are about 21 MB larger because the ONNX runtime is bundled instead of fetched from a CDN. The model itself still downloads once from Hugging Face on first use.
- Self-hosted web builds that run MCP stdio servers must set `MCP_STDIO_ALLOWED_COMMANDS`; see the MCP guide.

## [0.18.0] - 2026-09-24

### Added
- Animation library: upload your own `.vrma` motions, describe them, and let the companion use them. She can trigger one gesture per reply when it fits, with cooldowns so she never spams. The built-in emotes ship with names and descriptions contributed by @dezihh ([#196](https://github.com/JuiceBoxxGames/utsuwa/pull/196)).
- Base animations: choose which idle motions she cycles through and give her a thinking motion for the wait before a reply. Proposed by @dezihh ([#198](https://github.com/JuiceBoxxGames/utsuwa/pull/198)).
- Brief facial reactions on request: the model can flash an expression when a moment calls for it, layered over the resting mood face. Proposed by @dezihh ([#193](https://github.com/JuiceBoxxGames/utsuwa/pull/193)).
- Personalized event moments: anniversary and story scenes are written by the companion from your shared memories, in the language you write in. State changes always come from the built-in scene, which plays unchanged when there is no provider or generation fails. Toggle under Settings > Display. Proposed by @dezihh ([#195](https://github.com/JuiceBoxxGames/utsuwa/pull/195)).
- Self-hosted web builds can proxy local TTS engines (OmniVoice, Kokoro-FastAPI, openedai-speech) through the server when the browser is blocked by CORS, behind `ALLOW_LOCAL_PROVIDER_HOSTS=true`. Proposed by @dezihh ([#194](https://github.com/JuiceBoxxGames/utsuwa/pull/194)).

### Changed
- Repo hygiene: stale settings paths in errors and guides now name the LLM Model, TTS, and STT pages; unreferenced assets (about 22 MB) and dead CSS removed; copy cleaned up ([#199](https://github.com/JuiceBoxxGames/utsuwa/pull/199)).
- In-range updates for svelte, SvelteKit, and vite clear their security advisories ([#200](https://github.com/JuiceBoxxGames/utsuwa/pull/200)).

### Upgrade notes
- Custom animations, uploaded backgrounds, and animation settings are stored on the device and are not part of the save export.

## [0.17.0] - 2026-09-23

### Added
- Fish Audio is available as a TTS provider, with voices from its official library or any voice id. Web requests go through a pass-through route because Fish Audio's API has no CORS support; desktop calls it directly ([#183](https://github.com/JuiceBoxxGames/utsuwa/pull/183)).
- The avatar's resting face follows her tracked mood, scaled by intensity, with a toggle in Settings > Display ([#185](https://github.com/JuiceBoxxGames/utsuwa/pull/185)).
- Upload your own background image from the camera controls. It persists locally, shows behind the avatar, and bakes into room photo captures ([#188](https://github.com/JuiceBoxxGames/utsuwa/pull/188)).
- The transcription timeout for a local STT server is configurable in Settings > Voice Input ([#184](https://github.com/JuiceBoxxGames/utsuwa/pull/184)).

### Changed
- The LLM, TTS, and Voice Input settings pages use the shared section layout, labels, and fields introduced in 0.16.0 ([#187](https://github.com/JuiceBoxxGames/utsuwa/pull/187)).
- The marketing site has a new landing page, download page, and a Japanese version at `/ja` ([#186](https://github.com/JuiceBoxxGames/utsuwa/pull/186)).

### Fixed
- A transcription request that outran the STT timeout was treated like a user cancel and failed with no message. It now reports the timeout ([#184](https://github.com/JuiceBoxxGames/utsuwa/pull/184)).

## [0.16.0] - 2026-09-21

### Changed
- A UI pass across the app introduces a shared design system for light and dark mode. Neutral fills define controls and panels, with `#04B2FD` primary actions and white text and icons on blue controls.
- Settings, dropdowns, dialogs, photo controls, chat, and the desktop overlay share component styling. `DESIGN.md` documents the palette, spacing, focus behavior, and layout rules.
- Character settings separates Profile from State & activity. The mood popup, settings page, and overlay use the same companion state summary.
- Onboarding presents smaller steps for avatar, name, mode, chat, and voice while preserving its artwork and card styling. Optional services can be set up later.
- Remove obsolete components and duplicate styles from the previous UI.

### Fixed
- Chat window messages have filled bubbles, and composite text inputs show one focus indicator around the whole control.
- Onboarding completion saves before leaving setup, preventing setup from reopening after a reload.
- Overlay controls support keyboard and touch access, synchronize appearance with the main window, and report failed navigation without hiding the companion.

## [0.15.0] - 2026-09-18

### Added
- MCP tools in companion chat, contributed by @dezihh in [#177](https://github.com/JuiceBoxxGames/utsuwa/pull/177). Desktop connects directly to HTTP MCP servers. Self-hosted web deployments can opt into HTTP and stdio servers.
- Settings > MCP manages servers, bearer authentication, and tool discovery. Speech tools continue to work alongside MCP calls.

- A docked chat window and immersive composer share message controls and companion stats. Camera pan persists separately for the main and overlay views.
- A Memory workspace combines the graph, saved facts, sessions, and settings, with links from graph details to individual facts.
- An optional screen wake lock keeps supported devices awake while the app is visible.

### Changed
- Settings share responsive controls and styles across providers and MCP. Chat controls support keyboard focus and accessible copying.

### Fixed
- MCP requests keep credentials on the configured origin, reject metadata addresses, and apply timeouts while reading responses. Expired HTTP sessions reconnect once, and SSE replies match the pending request.
- Tool rounds preserve the original question and keep tool responses together when optional user-message copies are enabled.

### Upgrade notes
- MCP remains off by default on web. Operators can enable it with `MCP_ENABLED=server`; stdio also requires an explicit command allowlist. Protect enabled web deployments with authentication. See the [MCP guide](https://docs.utsuwa.ai/docs/guides/mcp).
- Desktop supports HTTP MCP servers only. Anthropic does not support the MCP tool loop yet.

## [0.14.0] - 2026-09-09

### Added
- OmniVoice can switch languages and voices within a reply. Configure an alternative language with its own preset or cloned voice, speed, and synthesis settings under Settings > Speech (TTS). A test button previews the alternative voice, and its profile warms up in the background. Contributed by @dezihh in [#154](https://github.com/JuiceBoxxGames/utsuwa/pull/154).
- Optional native speech tool calls require a language for each segment. Local language detection helps validate language tags and route speech to the configured voice. Inline speech markup remains available for models without tool support, including Anthropic.

### Changed
- The landing, download, blog, and docs pages have updated layouts and navigation, with responsive images and smaller image downloads.
- OmniVoice prepares short foreign-language segments to reduce silent or swallowed words and supports expressive speech markers without displaying them in chat.

### Fixed
- Streaming chat and speech now handle fragmented markup, reasoning blocks, internal state, and reminder tags without leaking control text into dialogue. Ordinary dialogue, apostrophes, and decimal numbers survive speech cleanup.
- Queued speech playback keeps avatar lip-sync working.
- The avatar view shows a fallback when WebGL is unavailable instead of crashing during renderer creation.

### Upgrade notes
- Update and restart your local OmniVoice proxy to use the new synthesis parameters. Docker users should rebuild the image after pulling the updated source. See the [OmniVoice guide](https://docs.utsuwa.ai/docs/guides/omnivoice#updating-the-proxy-after-code-changes).
- Multilingual speech is in beta, with the most testing in German, Spanish, and English. Other languages are less mature, and very short foreign words can still produce weak or missing audio.
- If your model rejects speech tools or speaks mixed text/tool replies out of order, disable **Force language per segment** in OmniVoice settings.

## [0.13.2] - 2026-08-25

### Fixed
- **Your ElevenLabs voice is actually yours now**: the custom Voice ID box was saving to a setting the speech pipeline never read, so everyone heard the default voice no matter what they pasted. The field now drives the voice that plays, offers the built-in voices as suggestions, carries over any ID you had already entered, and a wrong ID tells you so instead of quietly falling back. Reported by @Jessika07.
- The TTS model dropdown no longer forgets your selection every time you open the tab.
- **Download Save File works in the desktop app**: it writes the file straight into your Downloads folder and shows you the filename. A brand-new profile also could not export at all, on web or desktop; that is fixed too.

## [0.13.1] - 2026-08-03

### Added
- **Design your OmniVoice voice**: OmniVoice grew a proper settings panel. Pick a language and a preset voice side by side, or describe the voice you want by gender, age, pitch, and accent and let it build one. Sliders for speed and synthesis quality, a Test button that speaks a phrase in the active language, and a Regenerate button when a voice drifts and you want a fresh one. Voices now keep a persistent profile, so the speaker sounds like the same person from sentence to sentence instead of shifting between takes. You can also clone a voice from a few seconds of reference audio, manage your clones, and switch between synthetic and cloned modes. Contributed by @dezihh.

### Fixed
- **She speaks on iPhones again**: iOS Safari requires audio to start inside your tap, and her voice arrived just late enough to be refused, silently. The audio pipeline now unlocks the moment you hit send, so TTS works on iOS for every provider. One thing the fix cannot do: if the ring/silent switch is on, iOS mutes her anyway. Check the switch before assuming she has nothing to say.
- Animation files are fetched once and reused instead of being downloaded again on every idle cycle. Less network chatter, quicker transitions.

## [0.13.0] - 2026-07-28

### Added
- **OmniVoice, a local voice that speaks a lot of languages**: a new keyless TTS provider that runs entirely on your own machine, no cloud account and no API key. Pick it under Settings > Speech (TTS), choose one of thirteen preset voices, set a language and a speed, and she talks. It needs a small proxy you run yourself, which ships in `tools/omnivoice` with a Docker setup for both NVIDIA and CPU machines. The [setup guide](/docs/guides/omnivoice) walks through it. An NVIDIA GPU makes it quick; CPU works but takes its time. Contributed by @dezihh.
- **You can see whether your local voice server is awake**: local TTS providers now show a small green or red dot in the provider dropdown, so you know at a glance whether the thing on the other end is actually running before you send a message and wait for silence. Contributed by @dezihh.

### Changed
- The OmniVoice proxy listens on port 8881 rather than 8880, so it can sit alongside a Kokoro or openedai-speech server without the two fighting over the same address.
- The OmniVoice proxy is published on localhost only. It has no password and accepts requests from anywhere, so it stays on your machine unless you deliberately open it up. The setup guide shows the one-line change if you want to reach it from another device, and what you are agreeing to when you do.

### Fixed
- Docker Desktop users on Mac and Windows can reach the OmniVoice proxy now. The old container setup used a networking mode that only ever worked on Linux and quietly did nothing everywhere else.

## [0.12.1] - 2026-07-19

### License
- Utsuwa is now licensed under AGPL-3.0-or-later. Everything you could do before you can still do: use it, change it, self-host it, share it. The one new rule is for people who ship a modified Utsuwa to others, including as a hosted service: their changes have to stay open too. Releases up to 0.12.0 remain MIT.

### Added
- **The chat window grew up**: the old sidebar is now a proper messenger-style window with the input docked inside it. Type where you read. Drag it anywhere by the header, resize it from any edge or corner, snap it to either side, and it remembers exactly where you left it. On phones it opens low on the screen so her face stays in view above the conversation. If it ever ends up somewhere off screen, a Reset position button in Settings > Display brings it home.
- **She tells you what she is doing**: the typing dots are gone. While a reply is in flight you now see a soft shimmer that narrates the actual step, Remembering while she digs through your history, Looking at your photo when you have shown her one, and Thinking while she writes. No fake theatre, the labels follow the real pipeline.
- **Replies reveal word by word**: her messages fade in a word at a time instead of appearing all at once, in the bubble and in the chat window. Pick the pace (or turn it off) under Settings > Display > Text Reveal. Respects reduced-motion preferences.
- **She reacts when you move the camera**: orbiting or whipping the camera around now sends a ripple through her hair, clothes, and anything else with physics, in the main view and in photo mode. Her body stays planted, only the soft parts swing. The existing Movement slider scales the effect.
- **Floating bar placement**: the input bar can sit left, center, or right along the bottom edge, under Settings > Display > Floating Bar.

### Changed
- The display modes have new names: Immersive (bubble by her head), Chat window, Both, and Off. Your saved preference carries over unchanged.
- Typing a long message now trails forward on a single line instead of stacking rows, in both the floating bar and the chat window.
- The input bar and mood button moved to the softer gray surface from the design system, and the bar holds its exact size when you switch between typing and voice input.
- The Display settings page was cleaned up to match its siblings: borderless panels and the same toggle switch used everywhere else.

### Fixed
- Resizing the chat window after closing and reopening it no longer fights you. Resize now works from every edge and corner, and the window re-clamps itself when your browser window changes size.
- Dragging a photo in while the chat window is open now highlights the window itself instead of a ghost of the hidden floating bar.
- The floating bar no longer shifts off center when opening the companion status tray.

## [0.12.0] - 2026-07-17

### Added
- **Dedicated settings pages for LLM, TTS, and STT**: AI service configuration moved out of the Character page into three focused pages in the settings sidebar, so finding the model picker no longer means scrolling past persona settings. The refresh button next to the model list now always refetches from the provider instead of serving a cached list. Contributed by @dezihh.
- **Typing indicator delay and wait tone**: two new options under Settings > Display > Typing Indicator. Set a delay so the typing dots only appear when a reply is actually taking a while, and optionally enable a soft two-note ping that plays while she is thinking. Both are off by default. Contributed by @dezihh.

### Changed
- **She starts speaking sooner**: long replies are now synthesized and spoken sentence by sentence instead of as one block, so the first sentence can play while the rest is still being generated. For cloud voices this means a few smaller TTS requests per reply instead of one large one, capped at two at a time to stay inside provider concurrency limits. If a sentence fails to synthesize, the rest still plays and the error surfaces as a toast instead of being swallowed. This also lays the groundwork for streaming TTS providers in a future release. Contributed by @dezihh.
- CI now runs a full production build alongside type checks and tests, so build-only failures cannot slip through green checks.

## [0.11.0] - 2026-07-09

### Added
- **Chat history sidebar**: a floating, draggable, resizable panel with the full conversation, with display modes (bubble, sidebar, both, or off) and a new Settings > Display page. Drag it by the header, resize from the corner, snap it to either edge; position and size persist. In sidebar-only mode a closed panel reopens when she starts responding so a reply is never missed. Contributed by @dezihh.

### Fixed
- Photos taken in Photo Mode on the desktop app now land in your Downloads folder, the same place the web app puts them. Previously desktop captures were saved only to internal storage with nothing visible to show for it.

## [0.10.0] - 2026-07-09

### Added
- **Photo Mode**: the camera button now opens a full photo mode instead of taking an instant screenshot. Pose her from a growing pose library, set her expression, pick a background, add a color filter, vignette, or a polaroid or film frame, drop draggable stickers on the shot, and capture at high resolution with a quick snap or a 3 second self-timer. A compact tabbed panel keeps every control in the corner, out of your shot, and everything you see in the preview is exactly what the saved photo looks like. Head tracking is in there too: toggle it on and she follows your camera with her eyes and chin while she holds a pose.
- **Reminders and timers**: ask her to remind you of something ("remind me in 10 minutes to stretch") and she will schedule it, bring it up when it fires, and notice timers that came due while the app was closed. Pending and fired reminders live in a new alarm dropdown in the top bar. Works across the main app and the desktop overlay. Contributed by @dezihh.
- **She reacts to touch**: tap her, in the regular view or in photo mode, and she responds with an expression and a little physics ripple through her hair and clothes. How she reacts depends on where you tap and how close the two of you are: early on she is easily flustered, and the warmer reactions are something you earn.
- **Scene backgrounds**: the backdrop behind her is yours to change now, in the Controls panel. Pastel gradients like Sakura, Peach, and Lavender, and cute patterns like polka dots, hearts, sparkles, candy stripes, and gingham. Your pick sticks across restarts, and photos taken in Room mode capture it faithfully.
- **Physics intensity**: a Movement slider in the Controls panel, from Subtle to Lively, scales how much her hair, skirt, and everything else the model author rigged responds to motion. Every model keeps its own tuning; the slider just turns the dial.

### Fixed
- Spring-bone physics no longer explodes after a tab refocus or a long window drag; the worst frame the physics ever sees is now a calm one.
- Fired reminders no longer count as you interacting: they cannot advance the relationship, reset the away-time clock, or plant memories, and the "last time you talked" recap works again after every restart.

### Changed
- **Reminder system is now multi-window aware**: the main app and desktop overlay coordinate fired timers via `BroadcastChannel`, so the alarm icon updates on every open surface. The LLM reaction still runs exactly once, handled by the window that atomically claims the reminder.
- **Fired and missed reminders now survive a browser reload**: reminders stay in the alarm dropdown until you dismiss them; the dismissed state is persisted in IndexedDB.

## [0.9.2] - 2026-07-07

### Added
- **Temporary VRM preview in Developer Tools**: upload a .vrm file and preview it in the viewport without saving anything. The model lives in memory only, and your real avatar returns automatically when you leave the page or click Restore Original. Contributed by @dezihh.

### Fixed
- With a Context Window configured, an oversized message in chat history (a large paste, for example) no longer slips through truncation and overflows the model's window. The message that breaks the budget is now dropped along with everything older, while your newest message is always kept.

### Changed
- The landing page now shows AR mode among the feature callouts, with a real capture from an Android device.

## [0.9.1] - 2026-07-06

### Added
- **OpenAI-compatible endpoints, first class**: the OpenAI-Compatible provider now discovers models from your endpoint automatically (including a local Ollama), offers them in a searchable dropdown, and exposes advanced parameters: temperature, top P, max tokens, and presence and frequency penalties. Contributed by @dezihh.
- **Context window control**: a new Context Window setting in AI Services and onboarding, for every LLM provider. When enabled, memory injection scales to your model's window (small local models get a lean memory layer, larger models get more turns and facts) and older chat history is trimmed so prompts fit, always keeping the persona and your newest message. Leave it off and behavior is unchanged. Also contributed by @dezihh: this release ships our first community contributions, thank you.

### Fixed
- Custom OpenAI-compatible endpoints: a base URL entered without /v1 now works for chat, not just the model dropdown, and keyless endpoints no longer receive a fabricated Authorization header that strict gateways rejected.
- Switching TTS providers no longer carries the previous provider's voice along, which could make the new provider fail silently with a voice it doesn't know. The voice now resets to the new provider's default, and playback failures show a brief message naming the actual problem instead of the companion just going quiet.

## [0.9.0] - 2026-07-05

### Added
- **She notices the distance now**: if the relationship weakens after a long absence, the stage no longer silently drops. Small dips hold steady, and a real drift is acknowledged in a new "Growing Apart" conversation where she tells you how it feels and you choose how to respond.
- **Memory that speaks your language**: the on-device memory model is now multilingual, so companions remember and recall properly in Japanese, Korean, Russian, and more, not just English. Existing memories re-index themselves automatically (see note below).
- **Chatting in other languages now counts**: messages written in non-Latin scripts previously barely moved the relationship because the mechanics only understood English. The model's own read of the conversation now carries full weight for those messages.

### Fixed
- Declining the confession no longer permanently blocks relationship progression, and the main and overlay windows no longer overwrite each other's progress.
- Opening the app during the second day of an absence no longer swallows the reunion: time-away effects now apply when you actually return, not to a moment that didn't count.
- Streaks survive daylight-saving transitions and device clock changes, and apologizing to your companion no longer reads as negativity.
- Repeated observations merge into one memory instead of filling the memory book with near-duplicates, so recall stays sharp over long relationships.
- Event popups fixed: no more dead click zone on dialogue and no crash when closing at the wrong moment.

### Changed
- Smoother streaming replies and faster startup for collections with several custom avatars.
- The character settings page was rebuilt from one 2,300-line file into focused sections, with identical behavior.
- Every change now runs the full test suite (197 tests) and type checks in CI before it can merge.

### Note for existing users
On your first launch after this update, Utsuwa downloads the new multilingual memory model (about 100 MB, one time, cached after that) and re-indexes your saved memories in the background. Everything keeps working during the re-index; memory recall briefly leans on keyword matching until it finishes.

## [0.8.0] - 2026-07-04

### Added
- **Camera that fits itself**: the camera now frames each model by its actual proportions on load (head near the top of the screen, crop around the thigh), so tall and short models both land well without any adjustment.
- **Live camera settings**: zoom, height, and field-of-view sliders in a popover that adjusts the scene in real time, with a reset back to the fitted default. No more settings-page roundtrips. Settings persist, and your old camera-distance preference migrates automatically.
- **Settings cluster**: the top-right button expands into a tidy column holding the settings pages, camera controls, the theme toggle (now a single cycling button: system, light, dark), and AR.
- **AR mode (WebXR)**: on Android Chrome and headset browsers, place your companion on your real floor with camera passthrough: she auto-places via floor detection, one finger drags her around, two fingers pinch to resize, and the chat UI stays visible. On devices without WebXR (including iPhones), the AR button opens a guide instead.
- **Overlay resize and lock**: hover the desktop overlay for a soft frame, drag the top-left corner tab to resize the window (your size is remembered), and lock her position so clicks can't drag the window.
- **Overlay camera profile**: overlay mode keeps its own zoom/height/FOV settings, independent of the main app, adjustable from the new hover rail.

### Changed
- **Overlay speech is readable now**: replies appear in a docked dialog bubble above the bottom controls instead of chasing the head of a window that itself moves.
- The Display settings page was removed; its two controls (theme and camera) moved into the settings cluster.

### Fixed
- **Overlay hover framerate drop**: hovering the overlay ran an expensive model raycast on every mouse movement for a feature that was disabled; it's gone, and hover no longer stutters (this was most noticeable on Windows).

## [0.7.2] - 2026-07-04

### Changed
- **Viewer scene overhaul**: a clean, minimal stage for your companion, with a single white key light with tone mapping disabled so MToon models render with their authored colors, pure-white (light) / near-black (dark) backdrop with a soft studio floor, and free orbit controls with unrestricted pan and zoom.
- **New default avatars**: Tsuki, Yuki, and Momo (VRoid Project sample models) replace the previous bundled model. Each model's license is documented in `static/models/README.md`.

### Fixed
- **Model thumbnails no longer flip between T-pose renders and portraits**: previews now consistently use the model's embedded thumbnail, and generation no longer races storage restore on startup.
- **Readable error when an OpenAI-compatible base URL points at a website**: instead of a wall of raw HTML, chat now shows a short hint to double-check the base URL.

### Added
- **Privacy Policy and Terms of Use** pages on the website, linked from the footer.

## [0.7.1] - 2026-07-03

### Fixed
- **Onboarding now configures OpenAI-compatible endpoints**: selecting the OpenAI-Compatible provider during setup showed no fields to fill in. It now offers an optional API key, a base URL, and a model, and won't let you continue until a base URL and model are set.

### Added
- **Voice input during onboarding**: a new optional Voice Input (STT) step lets you set up a local Whisper server, Groq, or OpenAI while getting started, matching what the settings page already offered.

## [0.7.0] - 2026-07-03

### Added
- **Custom OpenAI-compatible LLM endpoint**: point Utsuwa at any OpenAI-compatible API (OpenRouter, Together, Mistral, Perplexity, a local vLLM, LiteLLM, and more) with a base URL, an optional API key, and a model of your choice.
- **Local speech-to-text**: run voice input entirely on your machine with any OpenAI-compatible Whisper server (Speaches, faster-whisper-server, whisper.cpp). Audio never leaves your device, and there's no API key or per-minute cost. Includes a new Local STT Setup guide.
- **OpenAI (Whisper) speech-to-text**: OpenAI's cloud Whisper is now a voice-input option alongside Groq, a local server, and the browser's Web Speech API.
- **Developer animation preview**: the animation dropdown in the developer panel now lists the bundled emote clips so you can trigger them directly.

### Fixed
- **Relationship progression no longer stalls at Romantic Interest**: accepting a milestone moment (such as the confession) now correctly advances the stage, so Dating, Committed, and Soulmate are reachable.
- **Conversations are remembered**: chat turns and sessions now persist to local storage, so your companion's history and memory survive reloads.
- **Time-away handling**: the once-per-absence mood and relationship decay no longer stacks up on load, so returning after a break feels natural rather than punishing.
- **Save import is now atomic** and de-duplicates on merge, so importing a backup can no longer half-apply or create duplicate facts, sessions, or events.
- **Cleaner replies and overlay parity**: fixed a case where truncated model output could leak raw JSON into dialogue, and the desktop overlay now uses the same response pipeline as the main app.
- Onboarding starts from a friendly default persona, no longer closes when you click inside it, and restores your saved relationship stage without downgrading it.
- A range of smaller fixes and dead-code cleanup from a full code audit (hotkey handling, TTS model and speed handling, response streaming, and several avatar and memory edge cases).

### Security
- **SSRF protection**: the hosted API blocks requests to private, loopback, and cloud-metadata addresses made through client-supplied provider URLs.
- Release workflow actions are pinned to commit SHAs.

### Changed
- Consolidated provider default base URLs and the companion-turn pipeline into single shared sources to reduce drift.
- Refreshed the README and documentation (STT options, provider list, roadmap, and acknowledgments) to match the current app.

> Versions 0.5.x and 0.6.x shipped without changelog entries during a rapid iteration stretch; everything from that window is summarized in the 0.7.0 notes above.

## [0.4.0] - 2026-06-29

### Added
- **Local text-to-speech**: connect any OpenAI-compatible TTS server (Kokoro-FastAPI, openedai-speech) for a self-hosted companion voice with no API key. New "Local TTS" provider with voice, model, and base URL settings, plus a setup guide.

### Fixed
- Desktop app now reliably boots into the app on **macOS** (and all platforms). The previous launch raced on macOS WebKit; the window now opens directly into the app, with routing gated by a build-time flag so the landing page and docs are never reachable inside the desktop window.
- Info modal "Docs" link now points to the docs subdomain (docs.utsuwa.ai) and opens in the system browser on desktop.
- Info modal logo is now a clean mark (blue in light mode, white in dark) without the badge container.
- Desktop update notification now appears from the top of the window.
- OpenAI TTS now respects the selected model instead of always using `tts-1`.

## [0.3.1] - 2026-06-28

### Fixed
- Desktop app now opens directly into the app instead of the marketing landing page.
- Landing, docs, and blog links inside the desktop app open in the system browser rather than navigating the app window.

## [0.3.0] - 2026-06-28

### Added
- Cross-platform desktop builds for **macOS, Windows, and Linux**, produced automatically by CI on each tagged release
- In-app auto-updates for the desktop app: a quiet check on launch, an unobtrusive update banner with download progress, and a manual "Check for updates" in the About dialog
- Tauri desktop application with transparent overlay mode (macOS, Windows, and Linux)
- Transparent overlay mode with always-on-top window
- Draggable companion character positioning
- Floating chat icon with expandable input bar
- Window switching between main app and overlay mode
- Platform detection layer (`isTauri()` / `isWeb()`)
- Global hotkey infrastructure (Ctrl+Shift shortcuts)
- Groq STT provider (Whisper) for voice input on all platforms including desktop

### Technical
- `.github/workflows/release.yml` - cross-platform release pipeline (macOS universal, Windows, Linux) on `v*` tag push
- `src-tauri/` - Tauri v2 project with Rust backend, updater + process plugins, and signed updater artifacts
- `src/lib/stores/updater.svelte.ts` / `src/lib/components/updater/UpdateBanner.svelte` - update flow and banner UI
- `src/lib/services/platform/` - Platform abstraction layer
- `src/routes/overlay/` - Overlay mode route and components
- `src/lib/stores/overlay.svelte.ts` - Overlay state management
- `src/lib/services/stt/groq-stt.ts` - Groq STT service
- `src/lib/stores/stt.svelte.ts` - STT store with auto-selection (Groq if key configured, else Web Speech)

## [0.2.5] - 2026-05-29

### Fixed
- Fixed browser-based Ollama and LM Studio local model discovery by fetching installed local models from the user's device instead of relying on typed/default model names.
- Fixed Ollama `model not found` confusion by requiring users to select an installed model from the discovered model dropdown.
- Improved Ollama hosted-site CORS troubleshooting with origin-specific `OLLAMA_ORIGINS` guidance and a link to Ollama's official web origins FAQ.
- Fixed local development route rendering hangs caused by the Shiki highlighter bundle used in SvelteKit routes.

### Changed
- Updated local LLM onboarding and settings to use discovered local models for Ollama and LM Studio.
- Updated local LLM setup and troubleshooting documentation.
- Removed the stale local LLM blog article.

## [0.2.2] - 2026-01-31

### Added
- Dynamic model fetching from provider APIs with caching (LLM and TTS)
- Model dropdown with loading states and refresh button
- API endpoint for fetching models from LLM and TTS providers
- Debounced API calls to prevent rapid requests on blur
- Red border with shake animation on invalid API key

### Changed
- Reordered provider setup: Provider → API Key → Model (onboarding and settings)
- Cloud providers now fetch models from API only (no static fallbacks)
- Simplified to 7 LLM providers: OpenAI, Anthropic, Google, DeepSeek, xAI, Ollama, LM Studio
- Simplified to 2 TTS providers: ElevenLabs, OpenAI TTS
- Updated all documentation to reflect current provider list

### Removed
- Removed static model lists for cloud providers (models fetched from API)
- Removed untested LLM providers: Player2, vLLM, Mistral AI, and others
- Removed untested TTS providers
- Deleted stale docs/plans directory

### Fixed
- Anthropic model ID format corrected (was causing 404 errors)
- Chat API now handles provider errors gracefully (no more server crashes)
- Race condition when rapidly switching LLM providers
- Google API key now sent via header instead of URL query (security)
- Model fetch timeout (10s) prevents infinite loading spinner
- Cached models expire after 24 hours
- Loading state properly resets on provider change
- Anthropic model name formatting for versioned models
- Empty model lists no longer show as errors
- Docs search links now work correctly (removed .html suffix)
- Model cache invalidated when API key changes
- Provider configuration UI completion and cleanup
- Local providers properly marked as added when selected
- TypeScript errors resolved

## [0.2.1] - 2026-01-28

### Added
- Documentation hub at `/docs` with mdsvex-powered markdown rendering
- Pagefind search with Cmd/Ctrl+K keyboard shortcut
- Shiki syntax highlighting with dual theme support (light/dark)
- Copy-to-clipboard button on code blocks
- Breadcrumb and prev/next page navigation
- Troubleshooting guide
- Architecture overview documentation
- Contributing guide (in-app)
- Lint script to package.json

### Changed
- Standardized on pnpm as package manager
- Updated all documentation to use pnpm commands
- Minimum Node.js version updated to 22+
- Version chip now reads directly from package.json

## [0.2.0] - 2026-01-26

### Added
- Semantic memory search using local embeddings (Transformers.js)
- Facts are now matched by meaning, not just keywords
- Auto-backfill embeddings for existing facts on upgrade
- Version number now injected from package.json at build time

### Changed
- Memory retrieval uses semantic similarity with keyword fallback
- Database schema updated to v3 (adds embedding field to facts)
- InfoModal and export now use centralized version from package.json

## [0.1.0] - 2026-01-24

### Added
- Initial release
- VRM avatar viewer with orbit controls
- 3D speech bubbles tracking model head position
- Multi-provider LLM support (7 providers)
- Multi-provider TTS support (2 providers)
- Audio-driven lip-sync
- VRMA-based animations (idle, talking, blinking)
- Companion system with multi-axis relationships
- 8-stage relationship progression (Stranger to Soulmate)
- Visual novel event system with choices
- Memory system (facts, sessions, working memory)
- Time-based mood and relationship decay/recovery
- Local-first IndexedDB storage with export/import
- Theme system with light/dark modes
- Voice input via Web Speech API
