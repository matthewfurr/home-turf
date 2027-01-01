// Draws the two seamless grass tiles and the app icons. Run after drawings.js: the icons use its house.
import { chromium } from '@playwright/test';
import { readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';

const tmp = tmpdir();
const b = await chromium.launch();
const p = await b.newPage();
const tile = (o) =>
	p.evaluate((o) => {
		const S = 1024; // shown at 512 CSS px
		const c = Object.assign(document.createElement('canvas'), { width: S, height: S });
		const g = c.getContext('2d');
		let s = o.seed;
		const R = () => {
			s = (s + 0x6d2b79f5) | 0;
			let t = Math.imul(s ^ (s >>> 15), 1 | s);
			t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
			return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
		};
		const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
		const mix = (a, b, t) => `rgb(${rgb(a).map((v, i) => Math.round(v + (rgb(b)[i] - v) * t))})`;
		g.fillStyle = o.shade;
		g.fillRect(0, 0, S, S);
		// blades, sorted so nearer ones overlap farther ones, wrapped round every edge
		const blades = Array.from({ length: o.count }, () => ({
			x: R() * S,
			y: R() * S,
			len: o.len * (0.7 + R() * 0.7),
			lean: o.lean + (R() - 0.5) * o.spread,
			w: 2.6 + R() * 2.4,
			t: R(),
			bend: (R() - 0.5) * 9
		}));
		blades.sort((a, b) => a.y - b.y);
		const draw = (q, ox, oy) => {
			const x = q.x + ox,
				y = q.y + oy,
				tx = x + Math.sin(q.lean) * q.len,
				ty = y - Math.cos(q.lean) * q.len;
			if (Math.max(x, tx) < -9 || Math.min(x, tx) > S + 9 || y < -9 || ty > S + 9) return;
			const mx = (x + tx) / 2 + q.bend,
				my = (y + ty) / 2;
			const f = g.createLinearGradient(x, y, tx, ty);
			f.addColorStop(0, mix(o.shade, o.base, 0.35));
			f.addColorStop(0.55, mix(o.base, o.tip, q.t * 0.5));
			f.addColorStop(1, mix(o.base, o.tip, 0.25 + q.t * 0.75));
			g.fillStyle = f;
			g.beginPath();
			g.moveTo(x - q.w / 2, y);
			g.quadraticCurveTo(mx - q.w / 2, my, tx, ty);
			g.quadraticCurveTo(mx + q.w / 2, my, x + q.w / 2, y);
			g.fill();
		};
		// two full passes so blades that cross the bottom edge are covered the same way at the top
		for (const oy of [-S, 0, S])
			for (const q of blades) for (const ox of [-S, 0, S]) draw(q, ox, oy);
		const d = g.getImageData(0, 0, S, S).data,
			lin = (v) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
		const L = [];
		let m = [0, 0, 0];
		for (let i = 0; i < d.length; i += 4) {
			L.push(0.2126 * lin(d[i]) + 0.7152 * lin(d[i + 1]) + 0.0722 * lin(d[i + 2]));
			m[0] += d[i];
			m[1] += d[i + 1];
			m[2] += d[i + 2];
		}
		L.sort((a, b) => a - b);
		const cr = (l) => (1.05 / (l + 0.05)).toFixed(2);
		return {
			url: c.toDataURL('image/png'),
			mean:
				'#' +
				m
					.map((v) =>
						Math.round(v / (S * S))
							.toString(16)
							.padStart(2, '0')
					)
					.join(''),
			whiteOnMedian: cr(L[L.length >> 1]),
			whiteOn99: cr(L[Math.floor(L.length * 0.99)]),
			whiteOnMax: cr(L.at(-1))
		};
	}, o);
const save = async (name, o) => {
	const { url, ...stats } = await tile(o);
	writeFileSync(`${tmp}/${name}.png`, Buffer.from(url.split(',')[1], 'base64'));
	execFileSync('cwebp', [
		'-quiet',
		'-q',
		'50',
		'-m',
		'6',
		`${tmp}/${name}.png`,
		'-o',
		`static/lawn/${name}.webp`
	]);
	console.log(name, stats);
};
await save('grass-light', {
	seed: 7,
	count: 17000,
	len: 30,
	lean: 0.35,
	spread: 0.9,
	shade: '#2f6a31',
	base: '#3a7b38',
	tip: '#478c40'
});
await save('grass-dark', {
	seed: 11,
	count: 17000,
	len: 27,
	lean: -0.45,
	spread: 0.9,
	shade: '#285a2c',
	base: '#306c33',
	tip: '#3b7b3b'
});

const house = readFileSync('static/icons/favicon.svg', 'utf8').replace(
	'<svg ',
	'<svg width="68%" '
);
for (const [file, size] of [
	['icon-512', 512],
	['icon-192', 192],
	['apple-touch-icon', 180]
]) {
	await p.setViewportSize({ width: size, height: size });
	await p.setContent(
		`<body style="margin:0;height:100vh;display:grid;place-items:center;background:repeating-linear-gradient(90deg,#4a9244 0 20%,#3a7a38 20% 40%)">${house}`
	);
	await p.screenshot({ path: `static/icons/${file}.png` });
}
await b.close();
