import { personaStore } from '$lib/stores/persona.svelte';
import { characterStore } from '$lib/stores/character.svelte';
import { vrmGalleryStore } from '$lib/stores/vrm-gallery.svelte';
import { allEvents } from '$lib/data/events';
	import { defaultSystemRules } from '$lib/ai/prompt-builder';
	import { m } from '$lib/paraglide/messages';
	import type { CompletedEventRecord, EventType } from '$lib/types/events';

// Achievement data with event definitions joined
export interface Achievement {
	id: string;
	name: string;
	type: EventType;
	completedAt: Date;
}

// Shared state for the persona settings page. Created once by +page.svelte and
// passed to the section components via props. Effects stay in the page.
export function createPersonaPageState() {
	// Character state - single companion system
	const isCharacterLoading = $derived.by(() => characterStore.isLoading);
	const appMode = $derived.by(() => characterStore.appMode);
	const isDatingSimMode = $derived.by(() => characterStore.appMode === 'dating_sim');

	// Completed events with full records (includes dates)
	let completedEventRecords = $state<CompletedEventRecord[]>([]);

	const achievements = $derived.by(() => {
		return completedEventRecords
			.map(record => {
				const eventDef = allEvents.find(e => e.id === record.eventId);
				if (!eventDef) return null;
				return {
					id: record.eventId,
					name: eventDef.name,
					type: eventDef.type,
					completedAt: record.completedAt
				} as Achievement;
			})
			.filter((a): a is Achievement => a !== null)
			.sort((a, b) => b.completedAt.getTime() - a.completedAt.getTime());
	});

	// Labels and icons for achievement types
	const achievementConfig: Record<EventType, { icon: string; label: string }> = {
		milestone: { icon: 'trophy', label: m.app_set_ach_milestone() },
		anniversary: { icon: 'heart', label: m.app_set_ach_anniversary() },
		conditional: { icon: 'award', label: m.app_set_ach_unlocked() },
		random: { icon: 'sparkles', label: m.app_set_ach_surprise() },
		scheduled: { icon: 'calendar', label: m.app_set_ach_event() }
	};

	function formatAchievementDate(date: Date): string {
		return new Date(date).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
	}

	// Persona form state
	let formName = $state('');
	let formSystemPrompt = $state('');
	let formCustomSystemPrompt = $state('');
	let resetPromptOpen = $state(false);
	// Shown as the placeholder and copied in by "Start from default"
	const defaultRules = $derived(defaultSystemRules(appMode, '{{char}}'));
	let uploadModalOpen = $state(false);
	let modeConfirmOpen = $state(false);
	let pendingMode = $state<'companion' | 'dating_sim' | null>(null);

	function saveName() {
		personaStore.updateCard({ name: formName.trim() || 'Utsuwa' });
	}

	// The original English default some characters were created with. Treated as
	// "not customized" so the field shows the localized default instead.
	const LEGACY_DEFAULT_PROMPT =
		'You are a friendly AI assistant named Utsuwa. You communicate through a VRM avatar and can express emotions through facial expressions and gestures. Be helpful, conversational, and engaging.';

	function isDefaultSystemPrompt(text: string): boolean {
		const t = text.trim();
		return t === '' || t === LEGACY_DEFAULT_PROMPT || t === m.app_prompt_default().trim();
	}

	function saveSystemPrompt() {
		// An untouched default saves as empty so it keeps following the UI language.
		personaStore.updateCard({ systemPrompt: isDefaultSystemPrompt(formSystemPrompt) ? '' : formSystemPrompt });
	}

	// Saving the untouched default would pin this mode's framing even after a
	// mode switch, so an unedited copy saves as empty (use the default).
	function saveCustomSystemPrompt() {
		const text = formCustomSystemPrompt.trim();
		personaStore.updateCard({ customSystemPrompt: text === defaultRules ? '' : formCustomSystemPrompt });
	}

	function resetCustomSystemPrompt() {
		formCustomSystemPrompt = '';
		personaStore.updateCard({ customSystemPrompt: '' });
		resetPromptOpen = false;
	}

	async function handleUpload(file: File) {
		await vrmGalleryStore.addModel(file);
		uploadModalOpen = false;
	}

	function requestModeChange(mode: 'companion' | 'dating_sim') {
		if (mode === appMode) return;
		pendingMode = mode;
		modeConfirmOpen = true;
	}

	function confirmModeChange() {
		if (pendingMode) {
			characterStore.setAppMode(pendingMode);
		}
		modeConfirmOpen = false;
		pendingMode = null;
	}

	function cancelModeChange() {
		modeConfirmOpen = false;
		pendingMode = null;
	}

	return {
		// Getters
		get isCharacterLoading() {
			return isCharacterLoading;
		},
		get appMode() {
			return appMode;
		},
		get isDatingSimMode() {
			return isDatingSimMode;
		},
		get completedEventRecords() {
			return completedEventRecords;
		},
		set completedEventRecords(value: CompletedEventRecord[]) {
			completedEventRecords = value;
		},
		get achievements() {
			return achievements;
		},
		get formName() {
			return formName;
		},
		set formName(value: string) {
			formName = value;
		},
		get formSystemPrompt() {
			return formSystemPrompt;
		},
		set formSystemPrompt(value: string) {
			formSystemPrompt = value;
		},
		get formCustomSystemPrompt() {
			return formCustomSystemPrompt;
		},
		set formCustomSystemPrompt(value: string) {
			formCustomSystemPrompt = value;
		},
		get defaultRules() {
			return defaultRules;
		},
		isDefaultSystemPrompt,
		get resetPromptOpen() {
			return resetPromptOpen;
		},
		set resetPromptOpen(value: boolean) {
			resetPromptOpen = value;
		},
		get uploadModalOpen() {
			return uploadModalOpen;
		},
		set uploadModalOpen(value: boolean) {
			uploadModalOpen = value;
		},
		get modeConfirmOpen() {
			return modeConfirmOpen;
		},

		// Constants
		achievementConfig,

		// Actions
		formatAchievementDate,
		saveName,
		saveSystemPrompt,
		saveCustomSystemPrompt,
		resetCustomSystemPrompt,
		handleUpload,
		requestModeChange,
		confirmModeChange,
		cancelModeChange
	};
}

export type PersonaPageState = ReturnType<typeof createPersonaPageState>;
