// node scripts/prepare-tour-models.mjs (requires cwebp). The full-resolution
// models in static/models and their licenses stay with the app. Only the
// landing page uses these smaller copies and the built-in streaming decoder.
import { execFileSync } from 'node:child_process';
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';

const folder = 'static/landing-page/tour';
mkdirSync(folder, { recursive: true });

function padded(bytes, fill = 0) {
	return Buffer.concat([bytes, Buffer.alloc((4 - bytes.length % 4) % 4, fill)]);
}

function chunk(type, data) {
	const header = Buffer.alloc(8);
	header.writeUInt32LE(data.length);
	header.write(type, 4);
	return Buffer.concat([header, data]);
}

function pack(gltf, views) {
	let size = 0;
	const data = views.map((bytes, i) => {
		Object.assign(gltf.bufferViews[i], { byteOffset: size, byteLength: bytes.length });
		const aligned = padded(bytes);
		size += aligned.length;
		return aligned;
	});
	gltf.buffers[0].byteLength = size;
	const header = Buffer.alloc(12);
	header.write('glTF');
	header.writeUInt32LE(2, 4);
	const json = chunk('JSON', padded(Buffer.from(JSON.stringify(gltf)), 32));
	const geometry = chunk('BIN\0', Buffer.concat(data));
	header.writeUInt32LE(12 + json.length + geometry.length, 8);
	return Buffer.concat([header, json, geometry]);
}

function writeAsset(name, source, original = source) {
	const compressed = gzipSync(source, { level: 9 });
	writeFileSync(folder + '/' + name + '.gz', compressed);
	console.log(name, original.length, '->', compressed.length, 'bytes');
}

writeAsset('idle_5.vrma', readFileSync('static/animations/idle_5.vrma'));
// Only keep the seconds the tour plays. Retain the original timestamps so
// scrolling and the app use the same animation clock. The mixer interpolates
// between the remaining keys at display refresh rate.
for (const [id, start, end, stride] of [
	['VRMA_02', 2.1, 5.2, 3],
	['VRMA_03', 0.5, 3.7, 3],
	['VRMA_05', 0.65, 4.1, 3],
	['idle_3', 0.8, 2.1, 2]
]) {
	const source = readFileSync('static/animations/' + id + '.vrma');
	const offset = 20 + source.readUInt32LE(12);
	const gltf = JSON.parse(source.toString('utf8', 20, offset));
	const sourceBin = source.subarray(offset + 8);
	const times = gltf.accessors[gltf.animations[0].samplers[0].input];
	const timeOffset = gltf.bufferViews[times.bufferView].byteOffset;
	const frames = Array.from({ length: times.count }, (_, i) => i).filter((i) => {
		const time = sourceBin.readFloatLE(timeOffset + 4 * i);
		return time >= start && time <= end && i % stride === 0;
	});
	const views = [];
	const frameCount = times.count;
	for (const accessor of gltf.accessors) {
		const view = gltf.bufferViews[accessor.bufferView];
		const width = view.byteLength / frameCount;
		if (accessor.count !== frameCount || accessor.componentType !== 5126 || accessor.byteOffset || view.byteStride) {
			throw new Error('Unexpected animation data in ' + id);
		}
		const bytes = Buffer.concat(frames.map(i =>
			sourceBin.subarray(view.byteOffset + i * width, view.byteOffset + (i + 1) * width)
		));
		views[accessor.bufferView] = bytes;
		accessor.count = frames.length;
		if (accessor.type === 'SCALAR') {
			accessor.min = [bytes.readFloatLE(0)];
			accessor.max = [bytes.readFloatLE(bytes.length - 4)];
		} else {
			delete accessor.min;
			delete accessor.max;
		}
	}
	writeAsset(id + '.vrma', pack(gltf, views), source);
}

for (const [name, source] of Object.entries({
	tsuki: 'AvatarSample_B', yuki: 'Vita', momo: 'Victoria_Rubin'
})) {
	const file = readFileSync('static/models/' + source + '.vrm');
	const end = 20 + file.readUInt32LE(12);
	const gltf = JSON.parse(file.toString('utf8', 20, end));
	const bin = file.subarray(end + 8);
	const views = gltf.bufferViews.map(({ byteOffset = 0, byteLength }) =>
		bin.subarray(byteOffset, byteOffset + byteLength)
	);

	for (const image of gltf.images) {
		const input = views[image.bufferView];
		if (input.length < 1024) continue;
		const limit = image.name === 'Thumbnail' ? 128 : /_nml|Hair_|Shoes_/.test(image.name) ? 512 : 1024;
		// All three originals have embedded PNG textures.
		if (image.mimeType !== 'image/png') throw new Error(image.name);
		const width = input.readUInt32BE(16), height = input.readUInt32BE(20);
		const scale = Math.min(1, limit / Math.max(width, height));
		views[image.bufferView] = execFileSync('cwebp', [
			'-quiet', '-resize', String(Math.round(width * scale)), String(Math.round(height * scale)),
			'-q', '90', '-m', '5', '-o', '-', '--', '-'
		], { input });
		image.mimeType = 'image/webp';
	}

	// VRoid exports individual locks of hair sharing one set of vertices.
	// Group their triangle indices by material to draw each color once.
	const hair = gltf.meshes.find((mesh) => mesh.name.startsWith('Hair'));
	const groups = Map.groupBy(hair.primitives, (p) => p.material);
	hair.primitives = Array.from(groups.values(), (parts) => {
		const first = parts[0];
		const indices = gltf.accessors[first.indices];
		const arrays = parts.map((part) => {
			const idx = gltf.accessors[part.indices];
			if (JSON.stringify(part.attributes) !== JSON.stringify(first.attributes) ||
				part.mode !== 4 || idx.componentType !== 5125 || idx.byteOffset) {
				throw new Error('Unexpected hair geometry in ' + source);
			}
			return views[idx.bufferView];
		});
		const combined = Buffer.concat(arrays);
		views[indices.bufferView] = combined;
		indices.count = combined.length / 4;
		return first;
	});

	// Drop the now-unused index buffers and store each triangle with 16-bit
	// indices. These three meshes all fit without rounding a single vertex.
	const accessors = [], buffers = [];
	const remap = new Map();
	function include(id) {
		if (remap.has(id)) return remap.get(id);
		const accessor = gltf.accessors[id];
		let bytes = views[accessor.bufferView];
		if (accessor.componentType === 5125 && accessor.type === 'SCALAR') {
			const indices = Buffer.alloc(accessor.count * 2);
			for (let i = 0; i < accessor.count; i++) indices.writeUInt16LE(bytes.readUInt32LE(i * 4), i * 2);
			accessor.componentType = 5123;
			bytes = indices;
		}
		accessor.bufferView = buffers.push(bytes) - 1;
		remap.set(id, accessors.push(accessor) - 1);
		return remap.get(id);
	}
	for (const mesh of gltf.meshes) {
		for (const part of mesh.primitives) {
			part.indices = include(part.indices);
			for (const fields of [part.attributes, ...(part.targets ?? [])]) {
				for (const key in fields) fields[key] = include(fields[key]);
			}
		}
	}
	for (const skin of gltf.skins) skin.inverseBindMatrices = include(skin.inverseBindMatrices);
	for (const image of gltf.images) image.bufferView = buffers.push(views[image.bufferView]) - 1;
	gltf.accessors = accessors;
	gltf.bufferViews = buffers.map(() => ({ buffer: 0 }));
	writeAsset(name + '.vrm', pack(gltf, buffers), file);
}
