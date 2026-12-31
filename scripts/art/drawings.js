// Draws the two SVGs whose outlines are computed: the settings gear and the turf-roofed house.
import { writeFileSync } from 'node:fs';

/** Trims zeros from decimals (9.500 to 9.5, -0.5 to -.5) and writes the file. */
const save = (file, svg) =>
	writeFileSync(file, svg.replace(/(\.\d*?[1-9])0+(?=\D)/g, '$1').replace(/-0(?=\.)/g, '-'));

const n = (v) => String(Math.round(v * 10) / 10);
const INK = '#2b2118';

/* ---------- gear ---------- */
const cx = 32,
	cy = 34,
	teeth = 8;
const polar = (r, a, x = cx, y = cy) => `${n(x + r * Math.cos(a))} ${n(y + r * Math.sin(a))}`;
const gear = (ro, ri) => {
	let d = '';
	for (let i = 0; i < teeth; i++) {
		const a = (i / teeth) * 2 * Math.PI - Math.PI / 2,
			s = Math.PI / teeth;
		d += `${i ? 'L' : 'M'}${polar(ri, a - s * 0.62)}L${polar(ro, a - s * 0.4)}A${ro} ${ro} 0 0 1 ${polar(ro, a + s * 0.4)}L${polar(ri, a + s * 0.62)}A${ri} ${ri} 0 0 1 ${polar(ri, a + s * 1.38)}`;
	}
	return d + 'z';
};
const G = gear(25.5, 19.5);
save(
	'static/art/tool-settings.svg',
	`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
	<defs>
		<clipPath id="gear"><path d="${G}" /></clipPath>
		<clipPath id="hub"><circle cx="32" cy="34" r="12" /></clipPath>
	</defs>
	<!-- sticker edge -->
	<path d="${G}" fill="#fff" stroke="#fff" stroke-width="7" stroke-linejoin="round" />
	<!-- gear, lit from the top left -->
	<g clip-path="url(#gear)">
		<path d="M0 0h64v64H0z" fill="#86a0ad" />
		<path d="${G}" fill="#b3c6ce" transform="translate(-2.4 -2.6)" />
		<circle cx="32" cy="34" r="15.8" fill="#86a0ad" />
		<circle cx="33" cy="35.2" r="15.8" fill="#cddbe1" />
	</g>
	<path d="M${polar(17.8, -2.75)}A17.800 17.800 0 0 1 ${polar(17.8, -1.95)}M${polar(23, -2.5)}A23 23 0 0 1 ${polar(23, -2.25)}M${polar(23, -1.72)}A23 23 0 0 1 ${polar(23, -1.5)}" fill="none" stroke="#f1f7f9" stroke-width="1.800" stroke-linecap="round" />
	<g fill="#5f7784">
		${[0.5, 1.5, 2.5, 3.5]
			.map((k) => {
				const [x, y] = polar(17.7, (k * Math.PI) / 2 - Math.PI / 8).split(' ');
				return `<circle cx="${x}" cy="${y}" r="1.1" />`;
			})
			.join('\n\t\t')}
	</g>
	<path d="${G}" fill="none" stroke="${INK}" stroke-width="2.600" stroke-linejoin="round" />
	<!-- the hub is a pot of soil -->
	<circle cx="32" cy="34" r="12" fill="#6b4a2b" />
	<g clip-path="url(#hub)">
		<path d="M18 20h28v9q-14-6-28 6z" fill="#4c321a" />
		<path d="M24.500 41h.01M28 43.600h.01M36.500 43h.01M40 39.500h.01M25 36.500h.01M33 41.500h.01" stroke="#a2754a" stroke-width="2" stroke-linecap="round" />
	</g>
	<circle cx="32" cy="34" r="12" fill="none" stroke="${INK}" stroke-width="2.400" />
	<!-- seedling -->
	<path d="M32 41q-.8-6 .2-12.500" fill="none" stroke="${INK}" stroke-width="4.600" stroke-linecap="round" />
	<path d="M32.200 30Q21.500 30.500 20.500 20q11-.5 11.700 10zM32.200 29.500Q31.500 17 43.500 15.500 45 28.500 32.200 29.500z" fill="#6cbd58" stroke="${INK}" stroke-width="2.200" stroke-linejoin="round" />
	<path d="M32.200 30Q25.500 30 22.700 25q5 2.200 9.500 5zM32.200 29.500Q43.500 27 43.500 17q1.300 11.500-11.300 12.500z" fill="#3f8f3c" />
	<path d="M32 41q-.8-6 .2-12.500" fill="none" stroke="#8fd67a" stroke-width="2" stroke-linecap="round" />
	<path d="M23.400 22.300q3 .4 4.700 2.200M34.800 23.200q1.600-3.600 4.900-4.700" fill="none" stroke="#c9efb4" stroke-width="1.600" stroke-linecap="round" />
</svg>
`
);

/* ---------- turf-roofed house ---------- */
// Curved blades growing straight up from a line; `h` gives each blade's height, `lean` its bend.
const tufts = (x0, y0, x1, y1, h, lean) => {
	let d = '';
	h.forEach((v, i) => {
		const at = (t) => [
			x0 + ((x1 - x0) * (i + t)) / h.length,
			y0 + ((y1 - y0) * (i + t)) / h.length
		];
		const [mx, my] = at(0.5),
			[ex, ey] = at(1),
			[sx, sy] = at(0);
		const l = lean * (i % 2 ? 1 : 0.4);
		const tx = mx + l,
			ty = Math.min(sy, ey, my) - v;
		d += `Q${n(sx + (tx - sx) * 0.25)} ${n(sy + (ty - sy) * 0.65)} ${n(tx)} ${n(ty)}Q${n(ex + (tx - ex) * 0.25)} ${n(ey + (ty - ey) * 0.5)} ${n(ex)} ${n(ey)}`;
	});
	return d;
};
const roof = `M5.5 35${tufts(5.5, 35, 32, 12.5, [0.4, 2, 0.8, 2.2, 1.2], -1.6)}${tufts(32, 12.5, 58.5, 35, [1.8, 0.8, 2.2, 0.8, 0.6], 1.6)}L55 40L50 35.5L32 20L14 35.5L9 40z`;
const base = `M8 57.5${tufts(8, 57.5, 30, 57.5, [3.4, 6, 3.8, 1.6], -0.8)}H45${tufts(45, 57.5, 56, 57.5, [4.4, 6], 0.8)}Q56 61 50 61H14Q8 61 8 57.5z`;
const walls = 'M13 57V34L32 17.500 51 34v23z';
const house = `<g fill="#fff" stroke="#fff" stroke-width="6" stroke-linejoin="round">
		<path d="${walls}" />
		<path d="${roof}" />
		<path d="${base}" />
		<path d="M41 8h7.500v14H41z" />
	</g>
	<!-- chimney -->
	<path d="M41 8h7.500v16L41 18z" fill="#c8623a" />
	<path d="M46 8h2.500v16l-2.500-2z" fill="#96401d" />
	<path d="M41 13h7.500M44.500 13v5" fill="none" stroke="${INK}" stroke-width="1.200" />
	<path d="M41 8h7.500v16L41 18z" fill="none" stroke="${INK}" stroke-width="2.400" stroke-linejoin="round" />
	<!-- walls -->
	<path d="${walls}" fill="#fffaf0" />
	<path d="M46.500 57V30.200L51 34v23zM13 34l19-16.500L51 34v5.500L32 23.500l-19 16z" fill="#e3d5ba" />
	<path d="${walls}" fill="none" stroke="${INK}" stroke-width="2.600" stroke-linejoin="round" />
	<!-- round loft window, window, door -->
	<circle cx="32" cy="31.500" r="3.400" fill="#a8dcec" stroke="${INK}" stroke-width="2" />
	<path d="M30.800 31.200q.2-1.100 1.300-1.200" fill="none" stroke="#fff" stroke-width="1.200" stroke-linecap="round" />
	<rect x="17.500" y="41" width="9" height="8.500" rx="1.200" fill="#a8dcec" stroke="${INK}" stroke-width="2" />
	<path d="M19.500 45.200l2-2.200" stroke="#fff" stroke-width="1.400" stroke-linecap="round" />
	<path d="M22 41v8.500M17.500 45.300h9" stroke="${INK}" stroke-width="1.300" />
	<path d="M32.500 57V44.500a5.200 5.200 0 0 1 10.400 0V57z" fill="#e2703a" />
	<path d="M40.400 40.200a5.200 5.200 0 0 1 2.500 4.300V57h-2.500z" fill="#b84f1f" />
	<path d="M35 45v9" stroke="#ffb98f" stroke-width="1.400" stroke-linecap="round" />
	<path d="M32.500 57V44.500a5.200 5.200 0 0 1 10.400 0V57z" fill="none" stroke="${INK}" stroke-width="2.200" stroke-linejoin="round" />
	<circle cx="40" cy="50.500" r="1.100" fill="#f6c945" />
	<!-- turf roof -->
	<path d="${roof}" fill="#58a84a" />
	<path d="M9 40L32 20 55 40 57.300 37.200 32 16.200 6.700 37.200z" fill="#357a33" />
	<path d="M9.500 34l1.500-3.500M14.500 29.5l1-3.500M20 25l1-3.500M25.500 20.500l1-3.500M30.800 15.500l.7-3M37 19l-.8-3M42.500 24.500l-.6-2.500M48 28.500l-.8-3M53.500 33l-1-3" fill="none" stroke="#b4e59c" stroke-width="1.700" stroke-linecap="round" />
	<path d="${roof}" fill="none" stroke="${INK}" stroke-width="2.600" stroke-linejoin="round" />
	<!-- grass at the foot -->
	<path d="${base}" fill="#58a84a" />
	<path d="M10 59.500h44" stroke="#357a33" stroke-width="2" stroke-linecap="round" />
	<path d="${base}" fill="none" stroke="${INK}" stroke-width="2.400" stroke-linejoin="round" />`;
save(
	'static/icons/favicon.svg',
	`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
	<!-- sticker edge -->
	${house}
</svg>
`
);
