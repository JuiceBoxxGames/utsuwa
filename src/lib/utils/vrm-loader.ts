import { VRMLoaderPlugin } from '@pixiv/three-vrm';
import { LoadingManager } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { m } from '$lib/paraglide/messages';

// Use the same resource policy for inspection, previews and the live avatar.
// Bundled models have one app URL. Imported models and embedded textures
// only need local blob and data URLs, including after a restore.
export function vrmLoader(source?: string) {
	const manager = new LoadingManager().setURLModifier(url => {
		if (/^(?:blob:|data:)/i.test(url) || (url === source && url.startsWith('/models/'))) return url;
		throw new Error(m.app_look_external());
	});
	const loader = new GLTFLoader(manager);
	loader.crossOrigin = 'anonymous';
	loader.register(parser => {
		const plugin = new VRMLoaderPlugin(parser);
		plugin.metaPlugin.needThumbnailImage = true;
		return plugin;
	});
	return loader;
}
