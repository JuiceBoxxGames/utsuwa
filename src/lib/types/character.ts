// App mode - determines relationship mechanics
// Node-tested data module: import the Paraglide barrel by explicit file, not $lib.
import { m } from '../paraglide/messages.js';

export type AppMode = 'companion' | 'dating_sim';

// Emotion types for mood state
export type Emotion =
	| 'happy'
	| 'sad'
	| 'excited'
	| 'anxious'
	| 'content'
	| 'frustrated'
	| 'curious'
	| 'affectionate'
	| 'playful'
	| 'melancholy'
	| 'flustered'
	| 'neutral';

// Mood state with causality tracking
export interface MoodState {
	primary: Emotion;
	intensity: number; // 0-100
	secondary?: Emotion;
	causes: string[]; // Why she feels this way
}

// Relationship stages (progression path)
export type RelationshipStage =
	| 'companion' // Locked stage for Companion Mode
	| 'stranger'
	| 'acquaintance'
	| 'friend'
	| 'close_friend'
	| 'romantic_interest'
	| 'dating'
	| 'committed'
	| 'soulmate';

// Romantic style preferences
export type RomanticStyle = 'slow_burn' | 'passionate' | 'shy' | 'bold';

// Personality profile (can drift based on interactions)
export interface PersonalityProfile {
	// Core axes (-100 to 100)
	openness: number;
	warmth: number;
	assertiveness: number;
	playfulness: number;
	sensitivity: number;

	// Learned preferences (-100 to 100)
	likesTeasing: number;
	prefersDirectness: number;

	// Romantic approach
	romanticStyle: RomanticStyle;
}

// Persona extensions (module configs, agents, custom data)
export interface PersonaExtensions {
	modules?: Array<{ moduleId: string; enabled: boolean; settings?: Record<string, unknown> }>;
	agents?: Array<{ id: string; name: string; prompt: string; enabled?: boolean }>;
	customData?: Record<string, unknown>;
	[key: string]: unknown;
}

// Full character state (application-level interface)
// Combines persona metadata + character stats in single unified record
export interface CharacterState {
	id?: number;

	// Persona fields (unified - no more separate persona storage)
	name: string;
	systemPrompt: string;
	// Replaces the built-in <system> framing; empty or missing uses the default
	customSystemPrompt?: string;
	extensions: PersonaExtensions;

	// Mood
	mood: MoodState;

	// Energy
	energy: number; // 0-100

	// Multi-axis relationship stats
	affection: number; // 0-1000 (granular for progression)
	trust: number; // 0-100
	intimacy: number; // 0-100
	comfort: number; // 0-100
	respect: number; // 0-100

	// App mode
	appMode: AppMode;

	// Derived stage
	relationshipStage: RelationshipStage;
	savedDatingSimStage?: RelationshipStage; // Preserved when switching to Companion Mode

	// Personality
	personality: PersonalityProfile;

	// Temporal
	lastInteraction: Date | null;
	// Timestamp through which time-based decay has been applied, so a refresh or a
	// second window doesn't re-apply the same absence's decay. Re-armed on interaction.
	lastDecayAt?: Date | null;
	firstMet: Date;
	daysKnown: number;
	totalInteractions: number;
	currentStreak: number;
	longestStreak: number;
	streakLastDate: string | null;

	// Event tracking
	completedEvents: string[];

	// Timestamps
	createdAt: Date;
	updatedAt: Date;
}

// State update deltas (for applying changes)
export interface StateUpdates {
	moodChange?: {
		emotion: Emotion;
		intensityDelta?: number;
		cause?: string;
	};
	energyDelta?: number;
	affectionDelta?: number;
	trustDelta?: number;
	intimacyDelta?: number;
	comfortDelta?: number;
	respectDelta?: number;
	newMemory?: string;
	newInsideJoke?: string;
	triggeredEvent?: string;
	// Animation library id she wants to perform this reply
	action?: string;
	/** Session-only wardrobe request, never persisted as part of the persona. */
	look?: string;
	expression?: Emotion;
}

// Default system prompt for new characters
export const DEFAULT_SYSTEM_PROMPT =
	'You are a friendly AI assistant named Utsuwa. You communicate through a VRM avatar and can express emotions through facial expressions and gestures. Be helpful, conversational, and engaging.';

// Stage display info
export interface RelationshipStageInfo {
	name: string;
	description: string;
	color: string;
	icon: string;
}

export const RELATIONSHIP_STAGE_INFO: Record<RelationshipStage, RelationshipStageInfo> = {
	companion: {
		name: m.app_state_stage_companion(),
		description: m.app_state_stage_companion_desc(),
		color: 'var(--color-info)',
		icon: 'sparkles'
	},
	stranger: {
		name: m.app_state_stage_stranger(),
		description: m.app_state_stage_stranger_desc(),
		color: '#9ca0b0', // overlay0
		icon: '👤'
	},
	acquaintance: {
		name: m.app_state_stage_acquaintance(),
		description: m.app_state_stage_acquaintance_desc(),
		color: '#1e66f5', // blue
		icon: '👋'
	},
	friend: {
		name: m.app_state_stage_friend(),
		description: m.app_state_stage_friend_desc(),
		color: '#40a02b', // green
		icon: '😊'
	},
	close_friend: {
		name: m.app_state_stage_close_friend(),
		description: m.app_state_stage_close_friend_desc(),
		color: '#8839ef', // mauve
		icon: '💜'
	},
	romantic_interest: {
		name: m.app_state_stage_romantic_interest(),
		description: m.app_state_stage_romantic_interest_desc(),
		color: '#ea76cb', // pink
		icon: '💕'
	},
	dating: {
		name: m.app_state_stage_dating(),
		description: m.app_state_stage_dating_desc(),
		color: '#dd7878', // flamingo
		icon: '💑'
	},
	committed: {
		name: m.app_state_stage_committed(),
		description: m.app_state_stage_committed_desc(),
		color: '#d20f39', // red
		icon: '💖'
	},
	soulmate: {
		name: m.app_state_stage_soulmate(),
		description: m.app_state_stage_soulmate_desc(),
		color: '#e64553', // maroon
		icon: '💞'
	}
};

// Mood display info
export interface MoodInfo {
	name: string;
	description: string;
	color: string;
	icon: string;
}

export const MOOD_INFO: Record<Emotion, MoodInfo> = {
	happy: { name: m.app_state_mood_happy(), description: m.app_state_mood_happy_desc(), color: 'var(--mood-happy)', icon: 'smile' },
	sad: { name: m.app_state_mood_sad(), description: m.app_state_mood_sad_desc(), color: 'var(--mood-sad)', icon: 'sad' },
	excited: { name: m.app_state_mood_excited(), description: m.app_state_mood_excited_desc(), color: 'var(--mood-excited)', icon: 'sparkles' },
	anxious: { name: m.app_state_mood_anxious(), description: m.app_state_mood_anxious_desc(), color: 'var(--mood-anxious)', icon: 'alert-circle' },
	content: { name: m.app_state_mood_content(), description: m.app_state_mood_content_desc(), color: 'var(--mood-content)', icon: 'sun' },
	frustrated: { name: m.app_state_mood_frustrated(), description: m.app_state_mood_frustrated_desc(), color: 'var(--mood-frustrated)', icon: 'frown' },
	curious: { name: m.app_state_mood_curious(), description: m.app_state_mood_curious_desc(), color: 'var(--mood-curious)', icon: 'circle-help' },
	affectionate: { name: m.app_state_mood_affectionate(), description: m.app_state_mood_affectionate_desc(), color: 'var(--mood-affectionate)', icon: 'heart' },
	playful: { name: m.app_state_mood_playful(), description: m.app_state_mood_playful_desc(), color: 'var(--mood-playful)', icon: 'smile' },
	melancholy: { name: m.app_state_mood_melancholy(), description: m.app_state_mood_melancholy_desc(), color: 'var(--mood-melancholy)', icon: 'meh' },
	flustered: { name: m.app_state_mood_flustered(), description: m.app_state_mood_flustered_desc(), color: 'var(--mood-frustrated)', icon: 'zap' },
	neutral: { name: m.app_state_mood_neutral(), description: m.app_state_mood_neutral_desc(), color: 'var(--mood-neutral)', icon: 'minus' }
};
