import { browser } from '$app/environment';
import { saveSetting } from '$lib/profiles/pending-settings.svelte';
import { withProfileWrite } from '$lib/profiles/session';
import { STORAGE_INVENTORY } from '$lib/db/storage-inventory';
import { clampPhysicsIntensity, PHYSICS_INTENSITY_DEFAULT } from '../engine/spring-physics.ts';
import { clampLipSyncIntensity, LIPSYNC_INTENSITY_DEFAULT } from '../services/lipsync/analyzer.ts';
import {
	CAMERA_DEFAULTS,
	CAMERA_LIMITS,
	DEFAULT_CHAT_DISPLAY_MODE,
	DEFAULT_SIDEBAR_POSITION,
	DEFAULT_TYPING_INDICATOR_DELAY_MS,
	DEFAULT_WAIT_TONE_ENABLED,
	DEFAULT_TEXT_REVEAL_SPEED,
	DEFAULT_CHAT_BAR_ALIGNMENT,
	REVEAL_SPEED_MS,
	type CameraSettings,
	type CameraProfile,
	type ChatDisplayMode,
	type SidebarPosition,
	type TextRevealSpeed,
	type ChatBarAlignment
} from './display-types';
import { parseDisplaySettings, sanitizeCamera } from './display-parser';
import {
	resetChatDisplay as computeResetChatDisplay,
	setChatDisplayMode as computeSetChatDisplayMode,
	setSidebarPosition as computeSetSidebarPosition
} from './display-store-logic';
import {
	sanitizeSceneBackground,
	type SceneBackground
} from '../services/scene-backgrounds.ts';
import {
	findStoredBackgroundImageId,
	loadBackgroundImage,
	removeBackgroundImage,
	saveBackgroundImage,
	type LoadedBackgroundImage
} from '../services/storage/scene-background-images.ts';

const STORAGE_KEY = STORAGE_INVENTORY.localStorage.display;

export type { CameraSettings, CameraProfile, ChatDisplayMode, SidebarPosition, TextRevealSpeed, ChatBarAlignment };
export {
	CAMERA_DEFAULTS,
	CAMERA_LIMITS,
	DEFAULT_CHAT_DISPLAY_MODE,
	DEFAULT_SIDEBAR_POSITION,
	DEFAULT_TYPING_INDICATOR_DELAY_MS,
	DEFAULT_WAIT_TONE_ENABLED,
	DEFAULT_TEXT_REVEAL_SPEED,
	DEFAULT_CHAT_BAR_ALIGNMENT,
	REVEAL_SPEED_MS
};

function createDisplayStore() {
	// The main scene and the desktop overlay window frame very differently,
	// so each keeps its own camera profile
	let camera = $state<CameraSettings>({ ...CAMERA_DEFAULTS });
	let overlayCamera = $state<CameraSettings>({ ...CAMERA_DEFAULTS });
	// One physics intensity for both surfaces: it's a model-feel setting, not framing
	let physicsIntensity = $state(PHYSICS_INTENSITY_DEFAULT);
	// How far her mouth opens when she talks; rigs differ between models
	let lipSyncIntensity = $state(LIPSYNC_INTENSITY_DEFAULT);
	// Persistent backdrop for the regular scene ('default' = the theme backdrop)
	let sceneBackground = $state<SceneBackground>({ type: 'default' });
	// The stored user image, decoded. Kept while a preset is active so the
	// picker can switch back to it.
	let sceneBackgroundImage = $state<LoadedBackgroundImage | null>(null);
	let imageLookup = 0;

	// Chat display mode and sidebar docking
	let chatDisplayMode = $state<ChatDisplayMode>(DEFAULT_CHAT_DISPLAY_MODE);
	let sidebarPosition = $state<SidebarPosition>(DEFAULT_SIDEBAR_POSITION);
	// Optional delay before the typing indicator appears
	let typingIndicatorDelayMs = $state(DEFAULT_TYPING_INDICATOR_DELAY_MS);
	// Optional soft audio ping while the companion is thinking
	let waitToneEnabled = $state(DEFAULT_WAIT_TONE_ENABLED);
	// Word-by-word reveal cadence for replies
	let textRevealSpeed = $state<TextRevealSpeed>(DEFAULT_TEXT_REVEAL_SPEED);
	// Where the floating bar sits along the bottom edge
	let chatBarAlignment = $state<ChatBarAlignment>(DEFAULT_CHAT_BAR_ALIGNMENT);
	let keepScreenAwake = $state(false);
	let moodExpressions = $state(true);
	let generatedMoments = $state(true);

	function applySavedSettings(saved: string | null) {
		const parsed = parseDisplaySettings(saved);
		camera = parsed.camera;
		overlayCamera = parsed.overlayCamera;
		physicsIntensity = parsed.physicsIntensity;
		lipSyncIntensity = parsed.lipSyncIntensity;
		sceneBackground = parsed.sceneBackground;
		void refreshStoredImage();
		chatDisplayMode = parsed.chatDisplayMode;
		sidebarPosition = parsed.sidebarPosition;
		typingIndicatorDelayMs = parsed.typingIndicatorDelayMs;
		waitToneEnabled = parsed.waitToneEnabled;
		textRevealSpeed = parsed.textRevealSpeed;
		chatBarAlignment = parsed.chatBarAlignment;
		keepScreenAwake = parsed.keepScreenAwake;
		moodExpressions = parsed.moodExpressions;
		generatedMoments = parsed.generatedMoments;
	}
	if (browser) {
		applySavedSettings(localStorage.getItem(STORAGE_KEY));
		// Keep open browser tabs and the desktop overlay from saving stale settings.
		window.addEventListener('storage', (event) => {
			if (event.storageArea === localStorage && (event.key === STORAGE_KEY || event.key === null)) {
				applySavedSettings(event.key === null ? null : event.newValue);
			}
		});
	}

	function save(strict = false) {
		if (browser) {
			saveSetting(
				STORAGE_KEY,
				JSON.stringify({
					camera: $state.snapshot(camera),
					overlayCamera: $state.snapshot(overlayCamera),
					physicsIntensity,
					lipSyncIntensity,
					sceneBackground: $state.snapshot(sceneBackground),
					chatDisplayMode,
					sidebarPosition,
					typingIndicatorDelayMs,
					waitToneEnabled,
					textRevealSpeed,
					chatBarAlignment,
					keepScreenAwake,
					moodExpressions,
					generatedMoments
				}),
				strict
			);
		}
	}

	function setCamera(update: Partial<CameraSettings>, profile: CameraProfile = 'main') {
		const current = profile === 'overlay' ? overlayCamera : camera;
		const next = sanitizeCamera({ ...current, ...update });
		if (profile === 'overlay') {
			overlayCamera = next;
		} else {
			camera = next;
		}
		save();
	}

	function resetCamera(profile: CameraProfile = 'main') {
		if (profile === 'overlay') {
			overlayCamera = { ...CAMERA_DEFAULTS };
		} else {
			camera = { ...CAMERA_DEFAULTS };
		}
		save();
	}

	function setPhysicsIntensity(value: number) {
		physicsIntensity = clampPhysicsIntensity(value);
		save();
	}

	function setLipSyncIntensity(value: number) {
		lipSyncIntensity = clampLipSyncIntensity(value);
		save();
	}

	async function refreshStoredImage() {
		const lookup = ++imageLookup;
		const preferred = sceneBackground.type === 'image' ? sceneBackground.value : undefined;
		const id = await findStoredBackgroundImageId(preferred).catch(() => null);
		if (lookup !== imageLookup) return;
		const loaded = id ? await loadBackgroundImage(id) : null;
		// An upload or removal may have landed while this was reading
		if (lookup !== imageLookup) return;
		// A missing file or failed read must not overwrite the saved selection.
		sceneBackgroundImage = loaded;
	}

	// Never leave the scene pointing at an image that isn't loaded
	function syncBackgroundImage() {
		if (sceneBackground.type !== 'image' || sceneBackgroundImage?.id === sceneBackground.value) return;
		sceneBackground = { type: 'default' };
		save();
	}

	function setSceneBackground(bg: SceneBackground) {
		sceneBackground = sanitizeSceneBackground(bg);
		syncBackgroundImage();
		save();
	}

	async function setCustomBackgroundImage(file: File) {
		const loaded = await saveBackgroundImage(file, id => {
			const previous = sceneBackground;
			sceneBackground = { type: 'image', value: id };
			try { save(true); }
			catch (error) {
				sceneBackground = previous;
				throw error;
			}
			imageLookup++;
		});
		sceneBackgroundImage = loaded;
	}

	async function clearCustomBackgroundImage() {
		imageLookup++;
		const id = sceneBackgroundImage?.id ?? (await findStoredBackgroundImageId());
		sceneBackgroundImage = null;
		if (sceneBackground.type === 'image') sceneBackground = { type: 'default' };
		if (id) await removeBackgroundImage(id);
		// Saved after the delete so other windows re-read an empty store
		save();
	}

	function setChatDisplayMode(mode: ChatDisplayMode) {
		const next = computeSetChatDisplayMode({ chatDisplayMode, sidebarPosition }, mode);
		chatDisplayMode = next.chatDisplayMode;
		sidebarPosition = next.sidebarPosition;
		save();
	}

	function setSidebarPosition(pos: SidebarPosition) {
		const next = computeSetSidebarPosition({ chatDisplayMode, sidebarPosition }, pos);
		chatDisplayMode = next.chatDisplayMode;
		sidebarPosition = next.sidebarPosition;
		save();
	}

	function resetChatDisplay() {
		const next = computeResetChatDisplay();
		chatDisplayMode = next.chatDisplayMode;
		sidebarPosition = next.sidebarPosition;
		typingIndicatorDelayMs = DEFAULT_TYPING_INDICATOR_DELAY_MS;
		waitToneEnabled = DEFAULT_WAIT_TONE_ENABLED;
		textRevealSpeed = DEFAULT_TEXT_REVEAL_SPEED;
		chatBarAlignment = DEFAULT_CHAT_BAR_ALIGNMENT;
		save();
	}

	function setTextRevealSpeed(speed: TextRevealSpeed) {
		textRevealSpeed = speed;
		save();
	}

	function setChatBarAlignment(alignment: ChatBarAlignment) {
		chatBarAlignment = alignment;
		save();
	}

	function setTypingIndicatorDelayMs(ms: number) {
		if (Number.isNaN(ms)) return;
		typingIndicatorDelayMs = Math.max(0, Math.min(10000, ms));
		save();
	}

	function setWaitToneEnabled(enabled: boolean) {
		waitToneEnabled = enabled;
		save();
	}

	return {
		get keepScreenAwake() { return keepScreenAwake; },
		setKeepScreenAwake(value: boolean) { keepScreenAwake = value; save(); },
		get moodExpressions() { return moodExpressions; },
		setMoodExpressions(value: boolean) { moodExpressions = value; save(); },
		get generatedMoments() { return generatedMoments; },
		setGeneratedMoments(value: boolean) { generatedMoments = value; save(); },
		get camera() {
			return camera;
		},
		get overlayCamera() {
			return overlayCamera;
		},
		get physicsIntensity() {
			return physicsIntensity;
		},
		get lipSyncIntensity() {
			return lipSyncIntensity;
		},
		get sceneBackground() {
			return sceneBackground;
		},
		get sceneBackgroundImage() {
			return sceneBackgroundImage;
		},
		get activeBackgroundImage() {
			return sceneBackground.type === 'image' && sceneBackgroundImage?.id === sceneBackground.value
				? sceneBackgroundImage
				: null;
		},
		get chatDisplayMode() {
			return chatDisplayMode;
		},
		get sidebarPosition() {
			return sidebarPosition;
		},
		get typingIndicatorDelayMs() {
			return typingIndicatorDelayMs;
		},
		get waitToneEnabled() {
			return waitToneEnabled;
		},
		get textRevealSpeed() {
			return textRevealSpeed;
		},
		get chatBarAlignment() {
			return chatBarAlignment;
		},
		setCamera,
		resetCamera,
		setPhysicsIntensity,
		setLipSyncIntensity,
		setSceneBackground,
		setCustomBackgroundImage: (file: File) => withProfileWrite(() => setCustomBackgroundImage(file)),
		clearCustomBackgroundImage: () => withProfileWrite(clearCustomBackgroundImage),
		setChatDisplayMode,
		setSidebarPosition,
		resetChatDisplay,
		setTypingIndicatorDelayMs,
		setWaitToneEnabled,
		setTextRevealSpeed,
		setChatBarAlignment
	};
}

export const displayStore = createDisplayStore();
