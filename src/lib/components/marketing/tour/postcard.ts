// Draw the souvenir locally. No camera, app state or upload is involved.
export function postcard(
	source: HTMLCanvasElement | HTMLImageElement, name: string, caption: string, choice: number
) {
	const canvas = document.createElement('canvas');
	canvas.width = 1080;
	canvas.height = 1260;
	const ctx = canvas.getContext('2d')!;
	const ink = '#18181b';
	ctx.fillStyle = '#fff';
	ctx.fillRect(0, 0, canvas.width, canvas.height);
	ctx.save();
	ctx.beginPath();
	ctx.roundRect(42, 42, 996, 996, 8);
	ctx.clip();
	ctx.fillStyle = ['#272735', '#ebe4f3', '#f3e9e0'][choice];
	ctx.fillRect(42, 42, 996, 996);
	ctx.fillStyle = choice ? '#fff' : '#565469';
	ctx.beginPath();
	ctx.arc(510, 572, 407, 0, Math.PI * 2);
	ctx.fill();
	ctx.strokeStyle = choice ? ink : '#ffffff';
	ctx.lineWidth = 2;
	ctx.beginPath();
	ctx.ellipse(540, 514, 610, 243, -0.55, 0, Math.PI * 2);
	ctx.stroke();
	ctx.fillStyle = ctx.strokeStyle;
	for (const [x, y, size] of [[152, 333, 56], [884, 183, 64], [803, 120, 24], [114, 749, 20], [933, 634, 42]]) {
		ctx.save();
		ctx.translate(x, y);
		ctx.scale(size, size);
		for (let i = 0; i < 4; i++) {
			ctx.beginPath();
			ctx.moveTo(0, 0);
			ctx.lineTo(0, -1);
			ctx.quadraticCurveTo(0.08, -0.08, 1, 0);
			ctx.fill();
			ctx.rotate(Math.PI / 2);
		}
		ctx.restore();
	}
	ctx.drawImage(source, -12, 16, 1104, 1104);
	ctx.restore();
	ctx.fillStyle = ink;
	ctx.font = '500 57px "Inter Variable", sans-serif';
	ctx.fillText(caption, 48, 1143, 930);
	ctx.fillStyle = '#63636d';
	ctx.font = '400 32px "Inter Variable", sans-serif';
	ctx.fillText(name + '  /  ' + new Date().toLocaleDateString(document.documentElement.lang), 48, 1204);
	ctx.textAlign = 'right';
	ctx.fillText('utsuwa.ai', 1032, 1204);
	return canvas.toDataURL('image/jpeg', 0.94);
}
