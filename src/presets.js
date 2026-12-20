export const FORM_PRESETS = {
	Drum: { height: 0.32, topRadius: 0.2, bottomRadius: 0.2, curve: 1, bulge: 0, pleats: 0, pleatDepth: 0, sides: 0 },
	Empire: { height: 0.3, topRadius: 0.12, bottomRadius: 0.23, curve: 1, bulge: 0, pleats: 0, pleatDepth: 0, sides: 0 },
	Bell: { height: 0.3, topRadius: 0.1, bottomRadius: 0.24, curve: 0.35, bulge: 0, pleats: 0, pleatDepth: 0, sides: 0 },
	Globe: { height: 0.4, topRadius: 0.07, bottomRadius: 0.07, curve: 1, bulge: 0.16, pleats: 0, pleatDepth: 0, sides: 0 },
	Tulip: { height: 0.34, topRadius: 0.22, bottomRadius: 0.07, curve: 2.2, bulge: 0.03, pleats: 0, pleatDepth: 0, sides: 0 },
	Pleated: { height: 0.3, topRadius: 0.13, bottomRadius: 0.22, curve: 1, bulge: 0, pleats: 40, pleatDepth: 0.05, sides: 0 },
	Hexagon: { height: 0.32, topRadius: 0.14, bottomRadius: 0.22, curve: 1, bulge: 0, pleats: 0, pleatDepth: 0, sides: 6 },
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
};

const NO_PERF = { pattern: 'none' };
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
};

export function defaultState() {

	return {
		look: 'Paper drum',
		render: { mode: 'Preview', exposure: 0.16, whiteBalance: 3800, bounces: 6, renderScale: 1, maxSamples: 2000 },
		shade: { form: 'Drum', ...FORM_PRESETS.Drum, thickness: 1.5, mount: 1.22 },
		material: { preset: 'Rice paper', ...MATERIAL_PRESETS[ 'Rice paper' ] },
		lining: { enabled: false, color: '#e0b25a', metalness: 1, roughness: 0.3 },
		perforation: { pattern: 'none', columns: 30, rows: 8, holeSize: 0.4, stagger: true, margin: 0.08 },
		bulbs: { count: 1, ringRadius: 0.06, height: 0.45, stagger: 0, size: 0.03, kelvin: 2700, lumens: 800, list: [] },
		room: { wallColor: '#dcd5ca', floorTone: '#8a5a3b', windowNits: 1.5, windowKelvin: 9000 },
	};

}
