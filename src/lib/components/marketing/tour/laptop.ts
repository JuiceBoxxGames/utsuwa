import {
	CanvasTexture, CircleGeometry, Color, DirectionalLight, ExtrudeGeometry, Group, HemisphereLight, InstancedMesh,
	LoadingManager, Mesh, MeshBasicMaterial, MeshStandardMaterial, Object3D, PlaneGeometry, Scene, Shape,
	SRGBColorSpace, TextureLoader, type Material, type WebGLRenderer
} from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

// All dimensions share the avatar's scale. The hinge is at the origin.
function panel(parent: Group, w: number, h: number, r: number, depth: number, material: Material) {
	const shape = new Shape();
	const x = w / 2, y = h / 2;
	shape.moveTo(-x + r, -y);
	shape.lineTo(x - r, -y);
	shape.quadraticCurveTo(x, -y, x, -y + r);
	shape.lineTo(x, y - r);
	shape.quadraticCurveTo(x, y, x - r, y);
	shape.lineTo(-x + r, y);
	shape.quadraticCurveTo(-x, y, -x, y - r);
	shape.lineTo(-x, -y + r);
	shape.quadraticCurveTo(-x, -y, -x + r, -y);
	const geometry = new ExtrudeGeometry(shape, {
		depth, bevelEnabled: true, bevelSegments: 3, bevelSize: .009, bevelThickness: .008, curveSegments: 6
	});
	const mesh = new Mesh(geometry, material);
	parent.add(mesh);
	return mesh;
}

function keyboard(deck: Group) {
	const layout = ['esc · · · · · · · · · · · · ◯', '~ 1 2 3 4 5 6 7 8 9 0 - = ⌫', '⇥ Q W E R T Y U I O P [ ] ∖',
		'⇪ A S D F G H J K L ; ’ ↵', '⇧ Z X C V B N M , . / ⇧', 'fn ⌃ ⌥ ⌘ _ ⌘ ⌥ ◀ ▲ ▶'];
	const keys = new InstancedMesh(new RoundedBoxGeometry(1, 1, .2, 1, .09),
		new MeshStandardMaterial({ roughness: .65 }), 84);
	const graphite = new Color(0x121216);
	const illuminated = new Color(0xe2e5ff);
	const color = new Color();
	const shortcut: number[] = [];
	const key = new Object3D();
	const labels = document.createElement('canvas');
	labels.width = 1340;
	labels.height = 520;
	const ctx = labels.getContext('2d')!;
	ctx.font = '23px system-ui';
	ctx.textAlign = 'center';
	ctx.textBaseline = 'middle';
	ctx.fillStyle = '#bbbcc0';
	let idx = 0;
	layout.forEach((line, row) => {
		const caps = line.split(' ');
		const widths = caps.map((label, i) => {
			if (row === 5) return label === '_' ? 5 : label === '⌘' ? 1.35 : 1;
			return i === 0 || i === caps.length - 1 ? 1 + (14 - caps.length) / 2 : 1;
		});
		const total = widths.reduce((a, b) => a + b, 0);
		let column = 0;
		caps.forEach((label, i) => {
			const u = (column + widths[i] / 2) / total;
			const v = (row + .5) / 6;
			key.position.set((u - .5) * 2.65, (.5 - v) * 1.04 + .29, .015);
			key.scale.set(2.65 * widths[i] / total - .017, .149, .12);
			key.updateMatrix();
			if (label === '⌃' || (label === '⇧' && i === 0) || label === 'U') shortcut.push(idx);
			keys.setColorAt(idx, graphite);
			keys.setMatrixAt(idx++, key.matrix);
			if (label !== '_') ctx.fillText(label, u * labels.width, v * labels.height);
			column += widths[i];
		});
	});
	keys.count = idx;
	deck.add(keys);
	const legend = new CanvasTexture(labels);
	legend.colorSpace = SRGBColorSpace;
	const top = new Mesh(new PlaneGeometry(2.65, 1.04), new MeshBasicMaterial({ map: legend, transparent: true }));
	top.position.set(0, .29, .028);
	deck.add(top);
	function lightShortcut(amount: number) {
		color.copy(graphite).lerp(illuminated, amount);
		for (const index of shortcut) keys.setColorAt(index, color);
		keys.instanceColor!.needsUpdate = true;
	}
	return { legend, lightShortcut };
}

export function createLaptop(renderer: WebGLRenderer) {
	const scene = new Scene();
	const frame = new Group();
	scene.add(frame);
	const silver = new MeshStandardMaterial({ color: 0x8f9097, metalness: .43, roughness: .57 });
	const glass = new MeshStandardMaterial({ color: 0x0c0c0f, roughness: .46 });
	const graphite = new MeshStandardMaterial({ color: 0x424249, metalness: .4, roughness: .5 });
	const deck = new Group();
	deck.rotation.x = -Math.PI / 2;
	deck.position.z = 1.02;
	frame.add(deck);
	panel(deck, 3.24, 2.08, .135, .075, silver).position.z = -.085;
	panel(deck, 2.7, 1.09, .046, .001, glass).position.set(0, .29, -.006);
	panel(deck, 1.19, .64, .044, .001, graphite).position.set(0, -.626, -.006);
	panel(deck, 1.17, .62, .038, .001, silver).position.set(0, -.626, -.004);
	panel(deck, .47, .034, .014, .001, graphite).position.set(0, -1.027, -.008);
	const { legend, lightShortcut } = keyboard(deck);
	panel(deck, 2.64, .065, .025, .015, graphite).position.set(0, .968, -.003);
	for (const z of [.31, .57]) {
		const port = new Mesh(new RoundedBoxGeometry(.014, .036, .109, 2, .016), glass);
		port.position.set(-1.625, -.047, z);
		frame.add(port);
	}
	const lid = new Group();
	frame.add(lid);
	panel(lid, 3.24, 2.09, .12, .045, silver).position.set(0, 1.04, -.048);
	panel(lid, 3.21, 2.06, .103, .009, glass).position.set(0, 1.04, .006);
	const lens = new Mesh(new CircleGeometry(.015, 16), new MeshBasicMaterial({ color: 0x353746 }));
	lens.position.set(0, 2.047, .028);
	lid.add(lens);

	let disposed = false;
	const textures = new LoadingManager();
	const ready = new Promise<void>(resolve => { textures.onLoad = resolve; });
	const loader = new TextureLoader(textures);
	function texture(url: string) {
		const map = loader.load(url, (image) => {
			if (!disposed) renderer.initTexture(image);
		});
		map.colorSpace = SRGBColorSpace;
		return map;
	}
	renderer.initTexture(legend);
	const wallpaper = texture('/optimized/blog/dev-log-2026-5-29-abstract-1536.webp');
	const controls = texture('/landing-page/tour/overlay.png');
	const logo = texture('/brand-assets/logo.svg');
	const display = new Mesh(new PlaneGeometry(3.1, 1.93), new MeshBasicMaterial({ map: wallpaper }));
	display.position.set(0, 1.054, .028);
	lid.add(display);
	const mark = new Mesh(new PlaneGeometry(.84, .142), new MeshBasicMaterial({ map: logo, transparent: true }));
	mark.position.set(-.77, 1.06, .031);
	lid.add(mark);
	const toolbar = new Mesh(new PlaneGeometry(.65, .16), new MeshBasicMaterial({ map: controls, transparent: true }));
	toolbar.position.set(.645, .226, .033);
	lid.add(toolbar);
	const sky = new HemisphereLight(0xffffff, 0xd8d8e2, 1.4);
	const key = new DirectionalLight(0xfffdfa, 2.45);
	key.position.set(-2, 4, 1);
	const rim = new DirectionalLight(0xe1e3ff, 1.54);
	rim.position.set(2, 2, -4);
	scene.add(sky, key, rim);

	let glow = 0;
	function setPose(progress: number, hidden: boolean, delta: number) {
		frame.scale.setScalar(1 - (1 - progress) ** 2);
		lid.rotation.x = 1.49 - 1.58 * progress;
		frame.rotation.y = (1 - progress) * -.42;
		frame.position.y = -.75 * (1 - progress);
		if (toolbar.visible === hidden && progress > .99 && delta > 0) glow = 1;
		toolbar.visible = !hidden;
		if (glow > 0) {
			glow = delta ? Math.max(0, glow - delta * 1.8) : 0;
			lightShortcut(glow ** 2);
		}
	}

	function dispose() {
		disposed = true;
		scene.traverse((node) => {
			if (node instanceof Mesh) {
				node.material.dispose();
				node.geometry.dispose();
				if (node instanceof InstancedMesh) node.dispose();
			}
		});
		for (const texture of [wallpaper, controls, logo, legend]) texture.dispose();
	}
	return { scene, setPose, ready, dispose };
}
