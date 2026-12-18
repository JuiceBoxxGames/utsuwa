import { VRMLoaderPlugin, VRMUtils, type VRM } from '@pixiv/three-vrm';
import { LoadingManager, Matrix4, Quaternion, Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { m } from '$lib/paraglide/messages';
import { thumbnailForVrm } from './vrm-thumbnail';

type Bone = { node: number; bone: string };
type Node = { children?: number[]; translation?: number[]; rotation?: number[]; scale?: number[]; matrix?: number[] };
interface Document {
	extensions?: {
		VRM?: { humanoid?: { humanBones?: Bone[] } };
		VRMC_vrm?: { humanoid?: { humanBones?: Record<string, Bone> } };
	};
	nodes?: Node[];
	buffers?: { uri?: string }[];
	images?: { uri?: string }[];
}

// Read just the GLB metadata to compare proportions with the base avatar.
// Loading another set of textures could double memory use during an import.
async function header(file: Blob): Promise<Document> {
	const bytes = new DataView(await file.slice(0, 20).arrayBuffer());
	if (bytes.byteLength !== 20 || bytes.getUint32(0, true) !== 0x46546c67 ||
		bytes.getUint32(4, true) !== 2 || bytes.getUint32(8, true) !== file.size ||
		bytes.getUint32(16, true) !== 0x4e4f534a) throw new Error(m.app_look_invalid());
	const end = 20 + bytes.getUint32(12, true);
	if (end > file.size) throw new Error(m.app_look_invalid());
	return JSON.parse(await file.slice(20, end).text());
}

function rigHeight(doc: Document) {
	const bones = doc.extensions?.VRMC_vrm?.humanoid?.humanBones;
	const legacy = doc.extensions?.VRM?.humanoid?.humanBones;
	const nodes = doc.nodes ?? [];
	const parent = new Map<number, number>();
	nodes.forEach((node, i) => node.children?.forEach(child => parent.set(child, i)));
	function position(name: string) {
		let index: number | undefined = (bones?.[name] ?? legacy?.find(b => b.bone === name))?.node;
		if (index === undefined) return;
		const seen = new Set<number>();
		const point = new Vector3();
		while (index !== undefined) {
			if (seen.has(index) || !nodes[index]) return;
			seen.add(index);
			const n: Node = nodes[index];
			const mat = n.matrix ? new Matrix4().fromArray(n.matrix) : new Matrix4().compose(
				new Vector3().fromArray(n.translation ?? [0, 0, 0]),
				new Quaternion().fromArray(n.rotation ?? [0, 0, 0, 1]),
				new Vector3().fromArray(n.scale ?? [1, 1, 1])
			);
			point.applyMatrix4(mat);
			index = parent.get(index);
		}
		return point;
	}
	const head = position('head');
	const foot = position('leftFoot');
	return head && foot ? head.distanceTo(foot) : 0;
}

function hasFace(vrm: VRM) {
	const names = new Set(vrm.expressionManager?.expressions.map(e => e.expressionName.toLowerCase()));
	return names.has('blink') && ['happy', 'joy', 'angry', 'sad', 'sorrow', 'relaxed', 'fun'].some(n => names.has(n));
}

export async function inspectVrm(file: File, baseUrl?: string) {
	let doc: Document;
	try { doc = await header(file); }
	catch { throw new Error(m.app_look_invalid()); }
	if (!doc?.extensions?.VRM && !doc?.extensions?.VRMC_vrm) throw new Error(m.app_look_invalid());
	if (!doc.extensions.VRM?.humanoid?.humanBones?.length && !doc.extensions.VRMC_vrm?.humanoid?.humanBones?.head) {
		throw new Error(m.app_look_bones());
	}
	const resources = [...(doc.buffers ?? []), ...(doc.images ?? [])];
	if (resources.some(item => item.uri !== undefined && !/^data:/i.test(item.uri))) {
		throw new Error(m.app_look_external());
	}
	const manager = new LoadingManager().setURLModifier(url => {
		if (!/^(?:blob:|data:)/i.test(url)) throw new Error(m.app_look_external());
		return url;
	});
	const loader = new GLTFLoader(manager);
	loader.register(parser => {
		const plugin = new VRMLoaderPlugin(parser);
		plugin.metaPlugin.needThumbnailImage = true;
		return plugin;
	});
	let result;
	try {
		result = await loader.parseAsync(await file.arrayBuffer(), '');
	} catch { throw new Error(m.app_look_invalid()); }
	try {
		const vrm = result.userData.vrm as VRM | undefined;
		if (!vrm?.humanoid?.getNormalizedBoneNode('head') || !vrm.humanoid.getNormalizedBoneNode('hips')) {
			throw new Error(m.app_look_bones());
		}
		if (baseUrl && !hasFace(vrm)) throw new Error(m.app_look_face());
		let heightWarning = false;
		if (baseUrl) {
			try {
				const base = rigHeight(await header(await (await fetch(baseUrl)).blob()));
				const height = rigHeight(doc);
				heightWarning = !!base && !!height && Math.abs(height / base - 1) > 0.2;
			} catch { /* A size comparison is optional. */ }
		}
		return { preview: thumbnailForVrm(vrm) ?? undefined, heightWarning };
	} finally {
		VRMUtils.deepDispose(result.scene);
	}
}
