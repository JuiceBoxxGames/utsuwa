import { embeddedThumbnail, imageToDataUrl } from '../services/avatar/vrm-setup';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { VRMLoaderPlugin, VRMUtils, type VRM } from '@pixiv/three-vrm';
import {
	WebGLRenderer,
	Scene,
	PerspectiveCamera,
	AmbientLight,
	DirectionalLight,
	Box3,
	Vector3
} from 'three';

// dispose() alone keeps the WebGL context alive until GC; without forcing the
// loss, generating thumbnails for many models can hit the browser's live
// context cap and kill the main scene's context
function disposeRenderer(renderer: WebGLRenderer) {
	renderer.dispose();
	renderer.forceContextLoss();
}

// Drop the arms from the T-pose so fallback renders look natural
function applyRelaxedPose(vrm: VRM) {
	const isV1 = vrm.meta?.metaVersion === '1';
	const armZ = Math.PI * 0.4;
	const left = vrm.humanoid?.getNormalizedBoneNode('leftUpperArm');
	const right = vrm.humanoid?.getNormalizedBoneNode('rightUpperArm');
	if (left) left.rotation.z = isV1 ? -armZ : armZ;
	if (right) right.rotation.z = isV1 ? armZ : -armZ;
	vrm.humanoid?.update();
}

/**
 * Generate a thumbnail for a VRM model. Prefers the model's embedded meta
 * thumbnail (the same image the main scene uses) so previews stay consistent;
 * falls back to rendering the model in a relaxed pose offscreen.
 */
export async function generateVrmThumbnail(url: string): Promise<string | null> {
	const loader = new GLTFLoader();
	loader.crossOrigin = 'anonymous';
	loader.register((parser) => {
		const plugin = new VRMLoaderPlugin(parser);
		if (plugin.metaPlugin) {
			plugin.metaPlugin.needThumbnailImage = true;
		}
		return plugin;
	});

	let vrm: VRM | undefined;
	try {
		const gltf = await loader.loadAsync(url);
		vrm = gltf.userData.vrm;
		return vrm ? thumbnailForVrm(vrm) : null;
	} catch (error) {
		console.warn('Could not load avatar thumbnail:', error);
		return null;
	} finally {
		if (vrm) VRMUtils.deepDispose(vrm.scene);
	}
}

// The fallback changes the pose, so pass a disposable model only.
export function thumbnailForVrm(vrm: VRM): string | null {
	let renderer: WebGLRenderer | undefined;
	try {
		const image = embeddedThumbnail(vrm);
		if (image) {
			try {
				const dataUrl = imageToDataUrl(image);
				if (dataUrl) return dataUrl;
			} catch {
				// An unreadable embedded image can still have a renderable model.
			}
		}

		const canvas = document.createElement('canvas');
		canvas.width = canvas.height = 512;
		renderer = new WebGLRenderer({ canvas, alpha: true, antialias: true, preserveDrawingBuffer: true });
		renderer.setSize(canvas.width, canvas.height, false);

		const scene = new Scene();
		const camera = new PerspectiveCamera(35, 1, 0.01, 100);
		scene.add(new AmbientLight(0xffffff, 0.8));
		const directionalLight = new DirectionalLight(0xffffff, 0.8);
		directionalLight.position.set(1, 1, 1);
		scene.add(directionalLight);

		VRMUtils.removeUnnecessaryVertices(vrm.scene);
		applyRelaxedPose(vrm);
		if (vrm.meta?.metaVersion !== '1') vrm.scene.rotation.y = Math.PI;
		scene.add(vrm.scene);

		const box = new Box3().setFromObject(vrm.scene);
		const center = box.getCenter(new Vector3());
		const size = box.getSize(new Vector3());
		const headY = center.y + size.y * 0.25;
		camera.position.set(0, headY, size.z * 2);
		camera.lookAt(0, headY, 0);
		renderer.render(scene, camera);
		return canvas.toDataURL('image/png');
	} catch (error) {
		console.warn('Could not generate avatar thumbnail:', error);
		return null;
	} finally {
		if (renderer) disposeRenderer(renderer);
	}
}

/**
 * Pre-generate thumbnails for all models that don't have one yet.
 */
export async function preGenerateThumbnails(
	models: Array<{ id: string; url: string; previewUrl?: string }>,
	onThumbnailGenerated: (modelId: string, dataUrl: string) => void
): Promise<void> {
	for (const model of models) {
		// Skip if already has a preview
		if (model.previewUrl) continue;

		const thumbnail = await generateVrmThumbnail(model.url);
		if (thumbnail) {
			onThumbnailGenerated(model.id, thumbnail);
		}
	}
}
