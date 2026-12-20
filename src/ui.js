import GUI from 'lil-gui';
import { FORM_PRESETS, MATERIAL_PRESETS, LOOKS } from './presets.js';
import { MAX_BULBS } from './lamp.js';
import { kelvinToLinearRGB } from './kelvin.js';

export function buildGui( state, cb ) {

	const gui = new GUI( { title: 'Lucitela · lampshade studio', width: 320 } );
	const change = () => cb.onChange();
	const refresh = () => gui.controllersRecursive().forEach( c => c.updateDisplay() );

	// Render
	const fr = gui.addFolder( 'Render' );
	fr.add( state.render, 'mode', [ 'Preview', 'Path traced' ] ).name( 'mode' ).onChange( cb.onModeChange );
	fr.add( state.render, 'exposure', 0.05, 4, 0.01 ).onChange( change );
	fr.add( state.render, 'whiteBalance', 2000, 6500, 50 ).name( 'white balance (K)' ).onChange( change );
	fr.add( state.render, 'bounces', 1, 12, 1 ).name( 'light bounces' ).onChange( change );
	fr.add( state.render, 'renderScale', 0.25, 1, 0.05 ).name( 'path trace resolution' ).onChange( change );
	fr.add( state.render, 'maxSamples', 50, 5000, 50 ).name( 'max samples' );
	fr.add( { snapshot: cb.onSnapshot }, 'snapshot' ).name( 'save image (PNG)' );

	// Looks
	gui.add( state, 'look', Object.keys( LOOKS ) ).name( 'design preset' ).onChange( name => {

		const look = LOOKS[ name ];
		Object.assign( state.shade, FORM_PRESETS[ look.form ], { form: look.form } );
		Object.assign( state.material, MATERIAL_PRESETS[ look.material ], { preset: look.material } );
		Object.assign( state.lining, look.lining );
		Object.assign( state.perforation, look.perforation );
		const { kelvin, lumens, ...rest } = look.bulbs;
		Object.assign( state.bulbs, rest, { kelvin, lumens } );
		state.bulbs.list.forEach( b => Object.assign( b, { kelvin, lumens, on: true } ) );
		rebuildBulbFolders();
		refresh();
		cb.onStructureChange();

	} );

	// Shade form
	const fs = gui.addFolder( 'Shade · form' );
	fs.add( state.shade, 'form', Object.keys( FORM_PRESETS ) ).name( 'profile preset' ).onChange( name => {

		Object.assign( state.shade, FORM_PRESETS[ name ] );
		refresh();
		change();

	} );
	fs.add( state.shade, 'height', 0.1, 0.7, 0.005 ).name( 'height (m)' ).onChange( change );
	fs.add( state.shade, 'topRadius', 0.03, 0.4, 0.005 ).name( 'top radius (m)' ).onChange( change );
	fs.add( state.shade, 'bottomRadius', 0.03, 0.4, 0.005 ).name( 'bottom radius (m)' ).onChange( change );
	fs.add( state.shade, 'curve', 0.2, 4, 0.01 ).name( 'profile curve' ).onChange( change );
	fs.add( state.shade, 'bulge', - 0.1, 0.25, 0.005 ).name( 'bulge (m)' ).onChange( change );
	fs.add( state.shade, 'pleats', 0, 80, 1 ).onChange( change );
	fs.add( state.shade, 'pleatDepth', 0, 0.15, 0.002 ).name( 'pleat depth' ).onChange( change );
	fs.add( state.shade, 'sides', 0, 12, 1 ).name( 'facets (0 = round)' ).onChange( change );
	fs.add( state.shade, 'thickness', 0.3, 8, 0.1 ).name( 'wall thickness (mm)' ).onChange( change );
	fs.add( state.shade, 'mount', 0.6, 1.6, 0.01 ).name( 'mount height (m)' ).onChange( change );

	// Material
	const fm = gui.addFolder( 'Shade · material' );
	fm.add( state.material, 'preset', Object.keys( MATERIAL_PRESETS ) ).onChange( name => {

		Object.assign( state.material, MATERIAL_PRESETS[ name ] );
		refresh();
		change();

	} );
	fm.addColor( state.material, 'color' ).onChange( change );
	fm.add( state.material, 'translucency', 0, 1, 0.01 ).onChange( change );
	fm.add( state.material, 'absorption', 0, 1, 0.01 ).name( 'density / absorption' ).onChange( change );
	fm.add( state.material, 'roughness', 0, 1, 0.01 ).name( 'roughness (diffusion)' ).onChange( change );
	fm.add( state.material, 'metalness', 0, 1, 0.01 ).name( 'metalness (reflectivity)' ).onChange( change );
	fm.add( state.material, 'ior', 1, 2, 0.01 ).name( 'IOR' ).onChange( change );
	fm.add( state.material, 'weave', 0, 2, 0.01 ).name( 'fabric weave' ).onChange( change );
	fm.add( state.material, 'weaveScale', 10, 150, 1 ).name( 'threads / 10 cm' ).onChange( change );

	const fl = gui.addFolder( 'Shade · inner lining' );
	fl.add( state.lining, 'enabled' ).name( 'opaque lining' ).onChange( change );
	fl.addColor( state.lining, 'color' ).onChange( change );
	fl.add( state.lining, 'metalness', 0, 1, 0.01 ).onChange( change );
	fl.add( state.lining, 'roughness', 0, 1, 0.01 ).onChange( change );
	fl.close();

	const fp = gui.addFolder( 'Shade · perforation' );
	fp.add( state.perforation, 'pattern', [ 'none', 'dots', 'diamonds', 'stars', 'slots', 'spiral' ] ).onChange( change );
	fp.add( state.perforation, 'columns', 4, 80, 1 ).onChange( change );
	fp.add( state.perforation, 'rows', 1, 30, 1 ).onChange( change );
	fp.add( state.perforation, 'holeSize', 0.05, 0.95, 0.01 ).name( 'hole size' ).onChange( change );
	fp.add( state.perforation, 'stagger' ).onChange( change );
	fp.add( state.perforation, 'margin', 0, 0.3, 0.01 ).name( 'solid margin' ).onChange( change );
	fp.close();

	// Bulbs
	const fb = gui.addFolder( 'Light sources' );
	fb.add( state.bulbs, 'count', 1, MAX_BULBS, 1 ).name( 'bulbs' ).onChange( () => {

		rebuildBulbFolders();
		change();

	} );
	const swatch = document.createElement( 'div' );
	swatch.className = 'kelvin-swatch';
	const kelvinCtrl = fb.add( state.bulbs, 'kelvin', 1800, 6500, 50 ).name( 'colour temp (K) · all' ).onChange( v => {

		state.bulbs.list.forEach( b => ( b.kelvin = v ) );
		refresh();
		updateSwatch();
		change();

	} );
	kelvinCtrl.domElement.appendChild( swatch );
	fb.add( state.bulbs, 'lumens', 50, 2500, 10 ).name( 'lumens · all' ).onChange( v => {

		state.bulbs.list.forEach( b => ( b.lumens = v ) );
		refresh();
		change();

	} );
	fb.add( state.bulbs, 'ringRadius', 0, 0.25, 0.005 ).name( 'ring radius (m)' ).onChange( change );
	fb.add( state.bulbs, 'height', 0, 1, 0.01 ).name( 'height in shade' ).onChange( change );
	fb.add( state.bulbs, 'stagger', 0, 0.2, 0.005 ).name( 'vertical stagger (m)' ).onChange( change );
	fb.add( state.bulbs, 'size', 0.005, 0.06, 0.001 ).name( 'bulb radius (m)' ).onChange( change );

	let bulbFolders = [];
	function rebuildBulbFolders() {

		bulbFolders.forEach( f => f.destroy() );
		bulbFolders = [];
		for ( let i = 0; i < state.bulbs.count; i ++ ) {

			const f = fb.addFolder( `Bulb ${ i + 1 }` );
			const b = state.bulbs.list[ i ];
			f.add( b, 'on' ).onChange( change );
			f.add( b, 'kelvin', 1800, 6500, 50 ).name( 'colour temp (K)' ).onChange( change );
			f.add( b, 'lumens', 0, 2500, 10 ).onChange( change );
			f.close();
			bulbFolders.push( f );

		}

	}

	function updateSwatch() {

		const c = kelvinToLinearRGB( state.bulbs.kelvin ).clone();
		const m = Math.max( c.r, c.g, c.b );
		c.multiplyScalar( 1 / m );
		swatch.style.background = `#${ c.getHexString() }`;

	}

	rebuildBulbFolders();
	updateSwatch();

	// Room
	const fo = gui.addFolder( 'Room' );
	fo.addColor( state.room, 'wallColor' ).name( 'wall colour' ).onChange( change );
	fo.addColor( state.room, 'floorTone' ).name( 'floor wood tone' ).onChange( change );
	fo.add( state.room, 'windowNits', 0, 40, 0.1 ).name( 'dusk window (nits)' ).onChange( change );
	fo.add( state.room, 'windowKelvin', 4000, 15000, 100 ).name( 'window colour temp (K)' ).onChange( change );
	fo.close();

	// Design file
	const fd = gui.addFolder( 'Design' );
	const input = document.createElement( 'input' );
	input.type = 'file';
	input.accept = 'application/json';
	input.onchange = () => input.files[ 0 ] && cb.onImport( input.files[ 0 ] );
	fd.add( { export: cb.onExport }, 'export' ).name( 'export design (JSON)' );
	fd.add( { import: () => input.click() }, 'import' ).name( 'import design' );
	fd.add( { reset: cb.onReset }, 'reset' ).name( 'reset to default' );
	fd.close();

	return gui;

}
