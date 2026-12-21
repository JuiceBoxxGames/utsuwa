import {
	AnimationMixer, DirectionalLight, Group, MathUtils, PerspectiveCamera, Scene, WebGLRenderer, Vector3,
	type AnimationAction
} from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { VRMLoaderPlugin, VRMUtils, type VRM } from '@pixiv/three-vrm';
import { createVRMAnimationClip, VRMAnimationLoaderPlugin, VRMLookAtQuaternionProxy } from '@pixiv/three-vrm-animation';
import { normalizeModel, setIdlePose } from '$lib/services/avatar/vrm-setup';
import { loadVrmAnimation } from '$lib/services/vrm-animations';
import { clampFrameDelta } from '$lib/engine/spring-physics';
import { moods, smooth, type Chapter, type Mood, type Shot, type Companion, type GestureAction } from './motion';
import { createLaptop } from './laptop';

const clips = {
	idle: 'idle_5', wave: 'VRMA_02', spin: 'VRMA_05', peace: 'VRMA_03', nod: 'idle_3'
};
type Clip = keyof typeof clips;
const assets = '/landing-page/tour/';

async function readAsset(url: string, signal?: AbortSignal) {
	const response = await fetch(url, { signal });
	if (!response.ok || !response.body) throw new Error('Missing tour asset: ' + url);
	// Vite can send gzip as a content encoding. Workers Static Assets serves
	// the compressed file as-is. Decode exactly once in either case.
	const stream = response.headers.get('Content-Encoding') === 'gzip'
		? response.body
		: response.body.pipeThrough(new DecompressionStream('gzip'));
	return new Response(stream).arrayBuffer();
}

function animation(key: Clip) {
	return loadVrmAnimation(assets + clips[key] + '.vrma.gz', async (url) => {
		const loader = new GLTFLoader();
		loader.register((parser) => new VRMAnimationLoaderPlugin(parser));
		const gltf = await loader.parseAsync(await readAsset(url), '');
		const clip = gltf.userData.vrmAnimations?.[0];
		if (!clip) throw new Error('Missing tour animation: ' + url);
		return clip;
	});
}

async function readModel(id: string, signal: AbortSignal) {
	const data = await readAsset(assets + id + '.vrm.gz', signal);
	signal.throwIfAborted();
	const loader = new GLTFLoader();
	loader.register((parser) => new VRMLoaderPlugin(parser));
	const gltf = await loader.parseAsync(data, '');
	const vrm = gltf.userData.vrm as VRM;
	if (signal.aborted) {
		VRMUtils.deepDispose(vrm.scene);
		signal.throwIfAborted();
	}
	VRMUtils.removeUnnecessaryVertices(vrm.scene);
	vrm.scene.traverse((node) => { node.frustumCulled = false; });
	normalizeModel(vrm);
	setIdlePose(vrm);
	if (vrm.lookAt) {
		const proxy = new VRMLookAtQuaternionProxy(vrm.lookAt);
		proxy.name = 'VRMLookAtQuaternionProxy';
		vrm.scene.add(proxy);
	}
	return vrm;
}

export type Frame = {
	scene: Shot;
	time: number;
	x: number;
	y: number;
	action?: GestureAction;
	mood?: Mood;
	hideOverlay?: boolean;
	elapsed: number;
};

// This renderer never opens the app's stores or reads a visitor's save.
export function createAvatar(canvas: HTMLCanvasElement) {
	const renderer = new WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'low-power' });
	const scene = new Scene();
	const camera = new PerspectiveCamera(25, 1, 0.05, 12);
	const lookAt = new Vector3();
	const deviceView = new Vector3();
	const headPosition = new Vector3();
	const vertical = new Vector3(0, 1, 0);
	const expression = { happy: 0, curious: 0, sad: 0, playful: 0, frustrated: 0 };
	let laptop: ReturnType<typeof createLaptop> | undefined;
	let extraClips: (() => Promise<unknown>) | undefined;
	renderer.autoClear = false;
	const key = new DirectionalLight(0xffffff, Math.PI);
	key.position.set(1, 1, 1);
	const actor = new Group();
	scene.add(key, actor);
	let rig: VRM | undefined;
	let portrait = false;
	let firstFrame = true;
	let mixer: AnimationMixer;
	let actions: Partial<Record<Clip, AnimationAction>> = {};
	let playing: GestureAction | undefined;
	let previousPose: { clip: AnimationAction; weight: number } | undefined;

	function resize(side: number) {
		portrait = window.innerHeight >= window.innerWidth;
		const size = Math.min(1400, Math.round(side * Math.min(devicePixelRatio, 2)));
		if (size && size !== canvas.width) renderer.setSize(size, size, false);
	}

	function release() {
		if (!rig) return;
		mixer.stopAllAction();
		mixer.uncacheRoot(rig.scene);
		actor.remove(rig.scene);
		VRMUtils.deepDispose(rig.scene);
		rig = undefined;
		extraClips = undefined;
		actions = {};
		playing = previousPose = undefined;
	}

	async function load(companion: Companion, signal: AbortSignal) {
		// Start the two opening clips alongside the model. The animation cache
		// shares both pending and parsed clips across companion changes.
		void animation('idle');
		void animation('wave');
		const model = await readModel(companion.id, signal);
		if (signal.aborted) return VRMUtils.deepDispose(model.scene);
		release();
		rig = model;
		firstFrame = true;
		actor.scale.setScalar(1.58 / companion.height);
		actor.add(model.scene);
		mixer = new AnimationMixer(model.scene);

		const bind = async (id: Clip) => {
			const source = await animation(id);
			if (signal.aborted || rig !== model) return;
			const clip = createVRMAnimationClip(source, model);
			// The wave steps toward the camera. Keep its footwork on the stage.
			for (const t of clip.tracks) {
				if (!t.name.endsWith('.position')) continue;
				for (let i = 0; i < t.values.length; i += 3) {
					t.values[i] = 0;
					t.values[i + 2] = 0;
				}
			}
			const action = mixer.clipAction(clip);
			action.paused = true;
			action.setEffectiveWeight(0).play();
			actions[id] = action;
		};
		await Promise.all([bind('idle'), bind('wave')]);
		if (!signal.aborted) extraClips = () => Promise.allSettled([bind('spin'), bind('nod'), bind('peace')]);
	}

	// A visit that stops at the opening shot never builds the laptop or
	// downloads the secondary gestures. Prepare them as the camera moves.
	function prepare(chapter: Chapter) {
		const pending: Promise<unknown>[] = [];
		if (!laptop && (chapter === 'photo' || chapter === 'desktop')) {
			laptop = createLaptop(renderer);
			if (renderer.extensions.has('KHR_parallel_shader_compile')) {
				void renderer.compileAsync(laptop.scene, camera);
			} else {
				renderer.compile(laptop.scene, camera);
			}
			pending.push(laptop.ready);
		}
		if (chapter !== 'meet' && extraClips) {
			pending.push(extraClips());
			extraClips = undefined;
		}
		if (pending.length) return Promise.all(pending);
	}

	function render(frame: Frame, delta: number) {
		if (!rig) return;
		const { scene: s, time, x, y, action, elapsed } = frame;
		const gesture = action?.gesture;
		const source = action?.chapter;
		const blend = smooth(0, .32, elapsed);
		const hold = source === 'photo' ? 1 : 1 - smooth(2.25, 2.85, elapsed);
		const accent = source ? blend * hold * s[source] : 0;
		// If a new gesture interrupts a clip, fade its last pose into the next one.
		if (playing !== action) {
			const old = playing?.gesture;
			const clip = old && old !== 'wink' && old !== gesture ? actions[old] : undefined;
			previousPose = clip && action ? { clip, weight: clip.getEffectiveWeight() } : undefined;
			playing = action;
		}
		const spin = gesture === 'spin' ? accent : 0;

		for (const action of Object.values(actions)) action.setEffectiveWeight(0);
		let remaining = 1;
		function sample(name: Clip, seconds: number, weight: number) {
			const action = actions[name];
			if (!action || weight <= 0 || remaining <= 0) return;
			const mix = Math.min(remaining, weight);
			action.time = MathUtils.clamp(seconds, 0, action.getClip().duration - 0.001);
			action.setEffectiveWeight(mix);
			remaining -= mix;
		}

		// The gesture and the camera have separate clocks. Changing a gesture
		// must never restart a scroll or turn the avatar back to the front.
		if (gesture === 'wave') {
			// The greeting keeps both hands close to the face. The wider motion
			// shot has room for the full arm sweep.
			const hello = 2.97 + .30 * Math.sin(6.2 * elapsed);
			sample('wave', source === 'motion' ? 2.2 + elapsed : hello, accent);
		}
		if (gesture === 'spin') sample('spin', 0.78 + elapsed * 1.11, accent);
		if (gesture === 'peace' && source !== 'photo') sample('peace', 0.66 + elapsed, accent);
		if (gesture === 'nod') sample('nod', .45 + elapsed, accent);
		if (previousPose && blend < 1) {
			const weight = Math.min(remaining, previousPose.weight * (1 - blend));
			previousPose.clip.setEffectiveWeight(weight);
			remaining -= weight;
		}
		sample('peace', 1.6 + Math.sin(time * .82) * .35, .98 * s.photo + .84 * s.desktop);
		sample('nod', 1.38 + Math.sin(time * .84) * .45, .65 * s.memory);
		sample('wave', 3.03 + Math.sin(time * 2.5) * .29, .9 * s.download);
		sample('idle', time % (actions.idle?.getClip().duration ?? 1), remaining);
		mixer.update(0);

		const mood = frame.mood ?? 'happy';
		const ease = delta && !firstFrame ? 1 - Math.exp(-delta * 9) : 1;
		for (const id of moods) {
			const weight = id === mood ? s.expression : 0;
			expression[id] = MathUtils.lerp(expression[id], weight, ease);
		}
		const { happy, curious, sad, playful, frustrated } = expression;
		const wink = (gesture === 'wink' ? accent : 0) + playful;
		const nod = gesture === 'nod' ? accent * Math.sin(6.4 * elapsed) : 0;
		const sway = Math.sin(time * 1.75);
		const head = rig.humanoid.getNormalizedBoneNode('head');
		const chest = rig.humanoid.getNormalizedBoneNode('chest');
		const neck = rig.humanoid.getNormalizedBoneNode('neck');

		// Turn the shoulders away in the night scene. The head turns back
		// toward the visitor, sharing the rotation with the chest and neck.
		const twist = s.memory * (portrait ? .76 : 1);
		const tilt = .04 * sway + .07 * s.meet - .09 * s.photo + .08 * happy
			- .24 * curious + .18 * wink - .10 * sad;
		const yaw = x * .22 + .12 * s.motion + .18 * s.expression - .78 * twist;
		const pitch = y * .13 + .025 * Math.sin(time * 1.3) + .16 * nod + .17 * sad - .08 * curious + .09 * frustrated;
		if (head) {
			head.rotation.x += pitch;
			head.rotation.y += yaw;
			head.rotation.z += tilt;
		}
		if (chest) chest.rotation.y -= .45 * twist;
		if (neck) neck.rotation.y -= .24 * twist;
		actor.rotation.y = -.34 * s.desktop + x * .065;
		actor.position.set(.60 * s.desktop, .423 * s.desktop, .075 * s.desktop);

		const face = rig.expressionManager;
		const blink = Math.max(0, 1 - Math.abs((time + 1.18) % 3.88 - 2) / .1);
		const neutral = 1 - s.expression;
		face?.setValue('blink', blink);
		face?.setValue('relaxed', (.33 + .08 * sway) * neutral + .13 * curious);
		face?.setValue('happy', (.09 + .4 * accent + .12 * s.photo + .19 * s.download) * neutral
			+ happy * .86 + playful * .27);
		face?.setValue('sad', sad * .88);
		face?.setValue('angry', frustrated * .84);
		face?.setValue('aa', (.055 + sway * .035 + .14 * accent) * neutral + .24 * happy + .11 * playful);
		face?.setValue('oh', curious * .33);
		face?.setValue('blinkLeft', Math.max(wink, gesture === 'peace' ? accent : 0));
		key.color.setRGB(1 - .22 * s.memory, 1 - .19 * s.memory, 1);

		// The portrait fills a square canvas. Keep its top edge stable while
		// dollying closer, and follow the head so a wave can't leave the shot.
		const orbit = .05 * s.meet + .26 * s.motion + .39 * s.expression - 2.17 * twist
			+ .12 * s.photo + (portrait ? 0 : .14) * s.download + Math.PI * 2 * s.turns;
		const height = (.68 + .10 * accent) * s.meet + 1.26 * s.motion + .53 * s.expression + .72 * s.memory
			+ .92 * s.photo + 1.8 * s.desktop + 1.10 * s.download;
		const view = MathUtils.lerp(height, 1.65, spin * .9);
		const center = 1.635 - view * .5 + .035 * s.motion;
		const follow = s.meet + .7 * s.expression + .65 * s.memory;
		const cx = head ? head.getWorldPosition(headPosition).applyAxisAngle(vertical, -orbit).x * follow : 0;
		camera.position.set(cx, center + .07, view / (2 * Math.tan(MathUtils.degToRad(camera.fov / 2))));
		camera.position.lerp(deviceView.set(-2.46 + x * .4 + .25 * Math.sin(.58 * time), 3.29 - y * .25, 9.95), s.desktop);
		lookAt.set(cx, MathUtils.lerp(center, .79, s.desktop), .62 * s.desktop);
		camera.position.applyAxisAngle(vertical, orbit);
		lookAt.applyAxisAngle(vertical, orbit);
		key.position.set(1, 1, 1).applyAxisAngle(vertical, orbit);
		camera.lookAt(lookAt);
		// Settle hair and clothing in the first pose before revealing the canvas.
		if (firstFrame) {
			for (let i = 0; i < 35; i++) rig.update(1 / 30);
			firstFrame = false;
		} else rig.update(clampFrameDelta(delta));
		renderer.clear();
		if (s.desktop > 0 && laptop) {
			laptop.setPose(s.desktop, !!frame.hideOverlay, delta);
			renderer.render(laptop.scene, camera);
			renderer.clearDepth();
		}
		if (!frame.hideOverlay) renderer.render(scene, camera);
		if (head) {
			head.rotation.x -= pitch;
			head.rotation.y -= yaw;
			head.rotation.z -= tilt;
		}
		if (chest) chest.rotation.y += .45 * twist;
		if (neck) neck.rotation.y += .24 * twist;
	}

	function dispose() {
		release();
		laptop?.dispose();
		renderer.dispose();
	}
	return { load, prepare, render, resize, dispose };
}
