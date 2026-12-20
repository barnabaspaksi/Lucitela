export const FORM_PRESETS = {
	Drum: { height: 0.32, topRadius: 0.2, bottomRadius: 0.2, curve: 1, bulge: 0, pleats: 0, pleatDepth: 0, sides: 0 },
	Empire: { height: 0.3, topRadius: 0.12, bottomRadius: 0.23, curve: 1, bulge: 0, pleats: 0, pleatDepth: 0, sides: 0 },
	Bell: { height: 0.3, topRadius: 0.1, bottomRadius: 0.24, curve: 0.35, bulge: 0, pleats: 0, pleatDepth: 0, sides: 0 },
	Globe: { height: 0.4, topRadius: 0.07, bottomRadius: 0.07, curve: 1, bulge: 0.16, pleats: 0, pleatDepth: 0, sides: 0 },
	Tulip: { height: 0.34, topRadius: 0.22, bottomRadius: 0.07, curve: 2.2, bulge: 0.03, pleats: 0, pleatDepth: 0, sides: 0 },
	Pleated: { height: 0.3, topRadius: 0.13, bottomRadius: 0.22, curve: 1, bulge: 0, pleats: 40, pleatDepth: 0.05, sides: 0 },
	Hexagon: { height: 0.32, topRadius: 0.14, bottomRadius: 0.22, curve: 1, bulge: 0, pleats: 0, pleatDepth: 0, sides: 6 },
	Saucer: { height: 0.2, topRadius: 0.09, bottomRadius: 0.09, curve: 1, bulge: 0.2, pleats: 0, pleatDepth: 0, sides: 0 },
	Barrel: { height: 0.36, topRadius: 0.13, bottomRadius: 0.13, curve: 1, bulge: 0.07, pleats: 0, pleatDepth: 0, sides: 0 },
	Lantern: { height: 0.46, topRadius: 0.08, bottomRadius: 0.09, curve: 1, bulge: 0.15, pleats: 0, pleatDepth: 0, sides: 0 },
};

// Materials for ribs, rings and woven strands.
export const STICK_MATERIALS = {
	Rattan: { color: '#c8975a', roughness: 0.65, metalness: 0, translucency: 0.02 },
	'Black cane': { color: '#1e1a17', roughness: 0.55, metalness: 0, translucency: 0 },
	'Paper cord': { color: '#efe8dc', roughness: 0.85, metalness: 0, translucency: 0.12 },
	Walnut: { color: '#5a3a24', roughness: 0.5, metalness: 0, translucency: 0 },
	'White steel wire': { color: '#f1eee8', roughness: 0.4, metalness: 0, translucency: 0 },
	'Brass wire': { color: '#d1a04a', roughness: 0.3, metalness: 1, translucency: 0 },
};

export const MATERIAL_PRESETS = {
	'Rice paper': { color: '#f3e7d3', roughness: 0.9, metalness: 0, translucency: 0.7, absorption: 0.35, ior: 1.45, weave: 0, weaveScale: 30 },
	Linen: { color: '#e6d6bc', roughness: 0.95, metalness: 0, translucency: 0.6, absorption: 0.45, ior: 1.45, weave: 0.9, weaveScale: 45 },
	'Red silk': { color: '#b8262f', roughness: 0.55, metalness: 0, translucency: 0.7, absorption: 0.35, ior: 1.45, weave: 0.35, weaveScale: 80 },
	'Opal glass': { color: '#ffffff', roughness: 0.4, metalness: 0, translucency: 0.9, absorption: 0.55, ior: 1.5, weave: 0, weaveScale: 30 },
	'Frosted glass': { color: '#f4f8fb', roughness: 0.18, metalness: 0, translucency: 1, absorption: 0.05, ior: 1.5, weave: 0, weaveScale: 30 },
	'Amber glass': { color: '#e39a3b', roughness: 0.1, metalness: 0, translucency: 1, absorption: 0.6, ior: 1.52, weave: 0, weaveScale: 30 },
	'Brushed brass': { color: '#d4a24c', roughness: 0.32, metalness: 1, translucency: 0, absorption: 0, ior: 1.5, weave: 0, weaveScale: 30 },
	'Matte black': { color: '#1b1a19', roughness: 0.7, metalness: 0, translucency: 0, absorption: 0, ior: 1.5, weave: 0.4, weaveScale: 45 },
	'Polymer skin': { color: '#fbf8f2', roughness: 0.7, metalness: 0, translucency: 0.8, absorption: 0.55, ior: 1.45, weave: 0, weaveScale: 30 },
};

export function defaultRibs() {

	return {
		enabled: false, preset: 'White steel wire', ...STICK_MATERIALS[ 'White steel wire' ],
		count: 16, width: 2.5, depth: 2.5, twist: 0, rings: 6, ringWidth: 2, rims: true, placement: 'inside',
	};

}

export function defaultWeave() {

	return {
		enabled: false, preset: 'Rattan', ...STICK_MATERIALS.Rattan,
		strands: 16, angle: 45, width: 14, thickness: 2.2, crossing: 2.6, rims: true,
	};

}

const NO_PERF = { pattern: 'none' };
// Looks without a `ribs`, `weave` or `skin` entry get structures off and the skin on.
const NO_LINING = { enabled: false };

// Complete looks combining form, material, lining, perforation and bulbs.
export const LOOKS = {
	'Paper drum': { form: 'Drum', material: 'Rice paper', lining: NO_LINING, perforation: NO_PERF, bulbs: { count: 1, kelvin: 2700, lumens: 800, size: 0.03 } },
	'Linen empire': { form: 'Empire', material: 'Linen', lining: NO_LINING, perforation: NO_PERF, bulbs: { count: 2, kelvin: 2700, lumens: 600, ringRadius: 0.05, size: 0.03 } },
	'Perforated brass': {
		form: 'Bell', material: 'Brushed brass', lining: { enabled: true, color: '#f1d9a0', metalness: 1, roughness: 0.25 },
		perforation: { pattern: 'dots', columns: 36, rows: 9, holeSize: 0.45, stagger: true, margin: 0.08 },
		bulbs: { count: 1, kelvin: 2400, lumens: 1100, size: 0.008 },
	},
	'Opal globe': { form: 'Globe', material: 'Opal glass', lining: NO_LINING, perforation: NO_PERF, bulbs: { count: 1, kelvin: 3000, lumens: 900, size: 0.03 } },
	'Pleated silk': { form: 'Pleated', material: 'Red silk', lining: NO_LINING, perforation: NO_PERF, bulbs: { count: 3, kelvin: 2200, lumens: 400, ringRadius: 0.06, size: 0.02 } },
	'Black & gold': {
		form: 'Drum', material: 'Matte black', lining: { enabled: true, color: '#e0b25a', metalness: 1, roughness: 0.3 },
		perforation: { pattern: 'stars', columns: 22, rows: 5, holeSize: 0.5, stagger: true, margin: 0.12 },
		bulbs: { count: 1, kelvin: 2700, lumens: 1000, size: 0.008 },
	},
	'Nelson saucer': {
		form: 'Saucer', material: 'Polymer skin', lining: NO_LINING, perforation: NO_PERF,
		ribs: { enabled: true, preset: 'White steel wire', ...STICK_MATERIALS[ 'White steel wire' ], count: 24, width: 3.5, depth: 3, twist: 0, rings: 9, ringWidth: 3, rims: true, placement: 'inside' },
		bulbs: { count: 1, kelvin: 2700, lumens: 1100, size: 0.03 },
	},
	'Nelson spiral': {
		form: 'Lantern', material: 'Polymer skin', lining: NO_LINING, perforation: NO_PERF,
		ribs: { enabled: true, preset: 'White steel wire', ...STICK_MATERIALS[ 'White steel wire' ], count: 12, width: 3.5, depth: 3, twist: 160, rings: 0, ringWidth: 3, rims: true, placement: 'inside' },
		bulbs: { count: 1, kelvin: 2700, lumens: 1000, size: 0.03 },
	},
	'Basket weave': {
		form: 'Barrel', material: 'Linen', lining: NO_LINING, perforation: NO_PERF, skin: false,
		weave: { enabled: true, preset: 'Rattan', ...STICK_MATERIALS.Rattan, strands: 18, angle: 45, width: 13, thickness: 2.2, crossing: 2.6, rims: true },
		bulbs: { count: 1, kelvin: 2400, lumens: 1100, size: 0.008 },
	},
	'Black cane lattice': {
		form: 'Empire', material: 'Linen', lining: NO_LINING, perforation: NO_PERF, skin: false,
		weave: { enabled: true, preset: 'Black cane', ...STICK_MATERIALS[ 'Black cane' ], strands: 28, angle: 60, width: 6, thickness: 1.8, crossing: 2.2, rims: true },
		bulbs: { count: 1, kelvin: 2700, lumens: 1000, size: 0.006 },
	},
	'Cane over linen': {
		form: 'Drum', material: 'Linen', lining: NO_LINING, perforation: NO_PERF,
		weave: { enabled: true, preset: 'Rattan', ...STICK_MATERIALS.Rattan, strands: 22, angle: 40, width: 9, thickness: 1.8, crossing: 2.2, rims: true },
		bulbs: { count: 2, kelvin: 2700, lumens: 600, ringRadius: 0.05, size: 0.03 },
	},
	'Brass cage': {
		form: 'Globe', material: 'Rice paper', lining: NO_LINING, perforation: NO_PERF, skin: false,
		ribs: { enabled: true, preset: 'Brass wire', ...STICK_MATERIALS[ 'Brass wire' ], count: 14, width: 3, depth: 3, twist: 0, rings: 3, ringWidth: 2.5, rims: true, placement: 'outside' },
		bulbs: { count: 1, kelvin: 2200, lumens: 900, size: 0.006 },
	},
};

export function defaultState() {

	return {
		version: 2,
		look: 'Paper drum',
		render: { mode: 'Preview', exposure: 0.16, toneMapping: 'Neutral', whiteBalance: 3800, bounces: 6, renderScale: 1, maxSamples: 2000 },
		shade: { form: 'Drum', ...FORM_PRESETS.Drum, thickness: 1.5, mount: 1.22, skin: true },
		ribs: defaultRibs(),
		weave: defaultWeave(),
		material: { preset: 'Rice paper', ...MATERIAL_PRESETS[ 'Rice paper' ] },
		lining: { enabled: false, color: '#e0b25a', metalness: 1, roughness: 0.3 },
		perforation: { pattern: 'none', columns: 30, rows: 8, holeSize: 0.4, stagger: true, margin: 0.08 },
		bulbs: { count: 1, ringRadius: 0.06, height: 0.45, stagger: 0, size: 0.03, kelvin: 2700, lumens: 800, list: [] },
		room: { wallColor: '#dcd5ca', floorTone: '#8a5a3b', windowNits: 1.5, windowKelvin: 9000 },
	};

}
