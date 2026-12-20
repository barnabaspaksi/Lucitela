import GUI from 'lil-gui';
import { FORM_PRESETS, MATERIAL_PRESETS, LOOKS, STICK_MATERIALS, PH_FINISHES, defaultRibs, defaultWeave, defaultPH } from './presets.js';
import { tierCount, phLayout, tierSurface } from './ph.js';
import { weaveOpenness, shadeSurface } from './structure.js';
import { MAX_BULBS } from './lamp.js';
import { kelvinToLinearRGB } from './kelvin.js';

const SINGLE = 'Single shade';
const LAYERED = 'Layered reflectors (PH)';
const TIER_FACETS = { 'same as lamp': - 1, round: 0, ...Object.fromEntries( [ 3, 4, 5, 6, 7, 8, 9, 10, 11, 12 ].map( n => [ `${ n }`, n ] ) ) };

// Editor layout: one folder per area (Design, Mount, Light sources, Room, Render), each with
// its everyday controls up front and a closed "Fine tuning" folder for the rest. `sync()`
// hides what doesn't apply to the current lamp and greys out settings of features that are
// switched off, so every visible, enabled control has an effect.
export function buildGui( state, cb ) {

	const gui = new GUI( { title: 'Lucitela · lampshade studio', width: 320 } );
	const refresh = () => gui.controllersRecursive().forEach( c => c.updateDisplay() );
	const change = () => {

		sync();
		cb.onChange();

	};

	const fine = folder => folder.addFolder( 'Fine tuning' ).close();

	// ---- Design ----
	const fd = gui.addFolder( 'Design' );
	fd.add( state, 'look', Object.keys( LOOKS ) ).name( 'design preset' ).onChange( name => {

		applyLook( LOOKS[ name ] );
		rebuildBulbFolders();
		rebuildTierFolders();
		if ( state.ribs.enabled ) fribs.open();
		if ( state.weave.enabled ) fweave.open();
		refresh();
		sync();
		cb.onStructureChange();

	} );
	const kind = {
		get type() {

			return state.ph.enabled ? LAYERED : SINGLE;

		},
		set type( v ) {

			state.ph.enabled = v === LAYERED;

		},
	};
	fd.add( kind, 'type', [ SINGLE, LAYERED ] ).name( 'lamp type' ).onChange( change );

	// Single shade: shape
	const fShape = fd.addFolder( 'Shape' );
	fShape.add( state.shade, 'form', Object.keys( FORM_PRESETS ) ).name( 'profile preset' ).onChange( name => {

		Object.assign( state.shade, FORM_PRESETS[ name ] );
		refresh();
		change();

	} );
	fShape.add( state.shade, 'height', 0.1, 0.7, 0.005 ).name( 'height (m)' ).onChange( change );
	fShape.add( state.shade, 'topRadius', 0.03, 0.4, 0.005 ).name( 'top radius (m)' ).onChange( change );
	fShape.add( state.shade, 'bottomRadius', 0.03, 0.4, 0.005 ).name( 'bottom radius (m)' ).onChange( change );
	fShape.add( state.shade, 'bulge', - 0.1, 0.25, 0.005 ).name( 'bulge (m)' ).onChange( change );
	fShape.add( state.shade, 'sides', 0, 12, 1 ).name( 'facets (0 = round)' ).onChange( change );
	const fShapeFine = fine( fShape );
	fShapeFine.add( state.shade, 'curve', 0.2, 4, 0.01 ).name( 'profile curve' ).onChange( change );
	fShapeFine.add( state.shade, 'pleats', 0, 80, 1 ).onChange( change );
	const cPleatDepth = fShapeFine.add( state.shade, 'pleatDepth', 0, 0.15, 0.002 ).name( 'pleat depth' ).onChange( change );
	fShapeFine.add( state.shade, 'thickness', 0.3, 8, 0.1 ).name( 'wall thickness (mm)' ).onChange( change );

	// Layered reflectors: shape. Same vocabulary as the single shade; each tier can be
	// fine-tuned like a shade of its own.
	const fTiers = fd.addFolder( 'Shape' );
	fTiers.add( state.ph, 'tiers', 1, 5, 1 ).name( 'tiers' ).onChange( () => {

		rebuildTierFolders();
		change();

	} );
	fTiers.add( state.ph, 'diameter', 0.15, 0.8, 0.005 ).name( 'diameter (m)' ).onChange( change );
	const cTaper = fTiers.add( state.ph, 'taper', 0.4, 1, 0.01 ).name( 'diameter ratio per tier' ).onChange( change );
	fTiers.add( state.ph, 'depth', 0.02, 0.25, 0.001 ).name( 'tier depth (m)' ).onChange( change );
	fTiers.add( state.ph, 'curvature', 0.6, 4, 0.01 ).name( 'profile curve (1 = cone)' ).onChange( change );
	const cSpacing = fTiers.add( state.ph, 'spacing', 0, 0.15, 0.001 ).name( 'tier spacing (m)' ).onChange( change );
	fTiers.add( state.ph, 'sides', 0, 12, 1 ).name( 'facets (0 = round)' ).onChange( change );
	const fTiersFine = fine( fTiers );
	const cOpening = fTiersFine.add( state.ph, 'opening', 0.2, 0.8, 0.01 ).name( 'inner opening ratio' ).onChange( change );
	fTiersFine.add( state.ph, 'thickness', 0.5, 5, 0.1 ).name( 'wall thickness (mm)' ).onChange( change );

	// Single shade: material
	const fMat = fd.addFolder( 'Material' );
	fMat.add( state.shade, 'skin' ).name( 'shade skin (fabric / glass)' ).onChange( change );
	const matCtrls = [
		fMat.add( state.material, 'preset', Object.keys( MATERIAL_PRESETS ) ).name( 'material' ).onChange( name => {

			Object.assign( state.material, MATERIAL_PRESETS[ name ] );
			refresh();
			change();

		} ),
		fMat.addColor( state.material, 'color' ).name( 'colour' ).onChange( change ),
		fMat.add( state.material, 'translucency', 0, 1, 0.01 ).onChange( change ),
	];
	const fMatFine = fine( fMat );
	matCtrls.push(
		fMatFine.add( state.material, 'absorption', 0, 1, 0.01 ).name( 'density / absorption' ).onChange( change ),
		fMatFine.add( state.material, 'roughness', 0, 1, 0.01 ).name( 'roughness (diffusion)' ).onChange( change ),
		fMatFine.add( state.material, 'metalness', 0, 1, 0.01 ).name( 'metalness (reflectivity)' ).onChange( change ),
		fMatFine.add( state.material, 'ior', 1, 2, 0.01 ).name( 'IOR' ).onChange( change ),
		fMatFine.add( state.material, 'weave', 0, 2, 0.01 ).name( 'fabric weave' ).onChange( change ),
	);
	const cThreads = fMatFine.add( state.material, 'weaveScale', 10, 150, 1 ).name( 'threads / 10 cm' ).onChange( change );

	const fLining = fMat.addFolder( 'Inner lining' ).close();
	const cLining = fLining.add( state.lining, 'enabled' ).name( 'opaque lining' ).onChange( change );
	const liningCtrls = [
		fLining.addColor( state.lining, 'color' ).name( 'colour' ).onChange( change ),
		fLining.add( state.lining, 'metalness', 0, 1, 0.01 ).onChange( change ),
		fLining.add( state.lining, 'roughness', 0, 1, 0.01 ).onChange( change ),
	];

	const fPerf = fMat.addFolder( 'Perforation' ).close();
	const cPattern = fPerf.add( state.perforation, 'pattern', [ 'none', 'dots', 'diamonds', 'stars', 'slots', 'spiral' ] ).onChange( change );
	const perfCtrls = [
		fPerf.add( state.perforation, 'columns', 4, 80, 1 ).onChange( change ),
		fPerf.add( state.perforation, 'rows', 1, 30, 1 ).onChange( change ),
		fPerf.add( state.perforation, 'holeSize', 0.05, 0.95, 0.01 ).name( 'hole size' ).onChange( change ),
		fPerf.add( state.perforation, 'stagger' ).onChange( change ),
		fPerf.add( state.perforation, 'margin', 0, 0.3, 0.01 ).name( 'solid margin' ).onChange( change ),
	];

	// Layered reflectors: material
	const finishControls = ( folder, target, fineFolder = folder ) => {

		folder.add( target, 'preset', Object.keys( PH_FINISHES ) ).name( 'material' ).onChange( name => {

			Object.assign( target, PH_FINISHES[ name ] );
			refresh();
			change();

		} );
		folder.addColor( target, 'color' ).name( 'colour' ).onChange( change );
		fineFolder.add( target, 'roughness', 0, 1, 0.01 ).onChange( change );
		fineFolder.add( target, 'metalness', 0, 1, 0.01 ).onChange( change );
		fineFolder.add( target, 'translucency', 0, 1, 0.01 ).onChange( change );

	};

	const fFinish = fd.addFolder( 'Material' );
	fFinish.add( state.ph, 'finish', Object.keys( PH_FINISHES ) ).name( 'material · all tiers' ).onChange( name => {

		state.ph.list.forEach( t => Object.assign( t, PH_FINISHES[ name ], { preset: name } ) );
		refresh();
		change();

	} );
	const cWhite = fFinish.add( state.ph, 'whiteUndersides' ).name( 'matte white undersides' ).onChange( change );

	// Glare shield (the dish under the bulb) and the reflector cone above it get their own
	// folder so they're one click away; each part's switch heads its own controls.
	const fGlare = fd.addFolder( 'Glare shield & cone' ).close();
	const partControls = ( target, title, label, rows ) => {

		fGlare.add( target, 'enabled' ).name( title ).onChange( change );
		const ctrls = rows.map( ( [ key, min, max, step, name ] ) => fGlare.add( target, key, min, max, step ).name( name ).onChange( change ) );
		ctrls.push(
			fGlare.add( target, 'preset', Object.keys( PH_FINISHES ) ).name( `${ label } material` ).onChange( name => {

				Object.assign( target, PH_FINISHES[ name ] );
				refresh();
				change();

			} ),
			fGlare.addColor( target, 'color' ).name( `${ label } colour` ).onChange( change ),
		);
		return ctrls;

	};

	const shieldCtrls = partControls( state.ph.shield, 'bottom glare shield', 'shield', [
		[ 'diameter', 0.04, 0.3, 0.005, 'shield diameter (m)' ],
		[ 'depth', 0, 0.08, 0.001, 'dish depth (m)' ],
		[ 'offset', 0, 0.12, 0.001, 'distance below bulb (m)' ],
	] );
	const coneCtrls = partControls( state.ph.cone, 'inner reflector cone', 'cone', [
		[ 'diameter', 0.05, 0.3, 0.005, 'cone diameter (m)' ],
		[ 'height', 0.01, 0.12, 0.001, 'cone height (m)' ],
	] );
	const fGlareFine = fine( fGlare );
	for ( const [ target, title, ctrls ] of [ [ state.ph.shield, 'Glare shield', shieldCtrls ], [ state.ph.cone, 'Reflector cone', coneCtrls ] ] ) {

		const f = fGlareFine.addFolder( title );
		ctrls.push(
			f.add( target, 'roughness', 0, 1, 0.01 ).onChange( change ),
			f.add( target, 'metalness', 0, 1, 0.01 ).onChange( change ),
			f.add( target, 'translucency', 0, 1, 0.01 ).onChange( change ),
		);

	}

	// Per-tier overrides live in the shape's fine tuning: each tier like its own shade.
	let tierFolders = [];
	function rebuildTierFolders() {

		tierFolders.forEach( f => f.destroy() );
		tierFolders = [];
		for ( let i = 0; i < tierCount( state.ph ); i ++ ) {

			const t = state.ph.list[ i ];
			const f = fTiersFine.addFolder( `Tier ${ i + 1 }${ i === 0 ? ' (top)' : '' }` ).close();
			f.add( t, 'diameter', 0.5, 1.5, 0.01 ).name( 'diameter ×' ).onChange( change );
			f.add( t, 'depth', 0.3, 2, 0.01 ).name( 'depth ×' ).onChange( change );
			f.add( t, 'curvature', 0.3, 2.5, 0.01 ).name( 'profile curve ×' ).onChange( change );
			f.add( t, 'sides', TIER_FACETS ).name( 'facets' ).onChange( change );
			if ( i > 0 ) f.add( t, 'offset', - 0.03, 0.1, 0.001 ).name( 'extra drop (m)' ).onChange( change );
			finishControls( f, t );
			tierFolders.push( f );

		}

	}

	rebuildTierFolders();

	// Stick structures: work on a single shade (skin or bare frame) and on PH tiers.
	const stickMaterial = ( folder, target ) => folder.add( target, 'preset', Object.keys( STICK_MATERIALS ) ).name( 'material' ).onChange( name => {

		Object.assign( target, STICK_MATERIALS[ name ] );
		refresh();
		change();

	} );
	const stickFinish = ( folder, target ) => [
		folder.addColor( target, 'color' ).name( 'colour' ).onChange( change ),
		folder.add( target, 'roughness', 0, 1, 0.01 ).onChange( change ),
		folder.add( target, 'metalness', 0, 1, 0.01 ).onChange( change ),
		folder.add( target, 'translucency', 0, 1, 0.01 ).onChange( change ),
	];

	const fribs = fd.addFolder( 'Ribs & rings' ).close();
	fribs.add( state.ribs, 'enabled' ).name( 'ribs' ).onChange( change );
	const ribCtrls = [
		fribs.add( state.ribs, 'count', 0, 64, 1 ).name( 'meridional ribs' ).onChange( change ),
		fribs.add( state.ribs, 'rings', 0, 30, 1 ).onChange( change ),
		stickMaterial( fribs, state.ribs ),
	];
	const fribsFine = fine( fribs );
	ribCtrls.push(
		fribsFine.add( state.ribs, 'twist', - 360, 360, 1 ).name( 'twist (°)' ).onChange( change ),
		fribsFine.add( state.ribs, 'width', 0.5, 20, 0.1 ).name( 'rib width (mm)' ).onChange( change ),
		fribsFine.add( state.ribs, 'depth', 0.5, 20, 0.1 ).name( 'rib thickness (mm)' ).onChange( change ),
		fribsFine.add( state.ribs, 'ringWidth', 0.5, 20, 0.1 ).name( 'ring width (mm)' ).onChange( change ),
		fribsFine.add( state.ribs, 'rims' ).name( 'edge rims' ).onChange( change ),
	);
	const cPlacement = fribsFine.add( state.ribs, 'placement', [ 'inside', 'outside' ] ).name( 'against skin' ).onChange( change );
	ribCtrls.push( ...stickFinish( fribsFine, state.ribs ) );

	const fweave = fd.addFolder( 'Basket weave' ).close();
	fweave.add( state.weave, 'enabled' ).name( 'weave' ).onChange( change );
	const openness = { get value() {

		return `${ Math.round( weaveOpenness( mainSurface(), state.weave ) * 100 ) } %`;

	} };
	const weaveCtrls = [
		fweave.add( state.weave, 'strands', 2, 48, 2 ).name( 'strands per direction' ).onChange( change ),
		fweave.add( state.weave, 'angle', 10, 75, 1 ).name( 'strand angle (°)' ).onChange( change ),
		stickMaterial( fweave, state.weave ),
	];
	const cOpenness = fweave.add( openness, 'value' ).name( 'openness' ).disable().listen();
	const fweaveFine = fine( fweave );
	weaveCtrls.push(
		fweaveFine.add( state.weave, 'width', 1, 40, 0.5 ).name( 'strand width (mm)' ).onChange( change ),
		fweaveFine.add( state.weave, 'thickness', 0.5, 8, 0.1 ).name( 'strand thickness (mm)' ).onChange( change ),
		fweaveFine.add( state.weave, 'crossing', 0, 10, 0.1 ).name( 'over/under depth (mm)' ).onChange( change ),
		fweaveFine.add( state.weave, 'rims' ).name( 'binding rims' ).onChange( change ),
		...stickFinish( fweaveFine, state.weave ),
	);

	// ---- Mount ----
	const fmt = gui.addFolder( 'Mount' ).close();
	fmt.add( state.mount, 'type', [ 'floor', 'pendant' ] ).name( 'mount type' ).onChange( change );
	const cFloorHeight = fmt.add( state.shade, 'mount', 0.6, 1.6, 0.01 ).name( 'lamp height (m)' ).onChange( change );
	const pendantCtrls = [
		fmt.add( state.mount, 'drop', 0.15, 1.9, 0.01 ).name( 'drop from ceiling (m)' ).onChange( change ),
		fmt.add( state.mount, 'suspension', [ 'cord', 'rod' ] ).onChange( change ),
	];
	const fmtFine = fine( fmt );
	pendantCtrls.push(
		fmtFine.add( state.mount, 'canopy', 0.05, 0.3, 0.005 ).name( 'canopy diameter (m)' ).onChange( change ),
	);
	const cCord = fmtFine.addColor( state.mount, 'cordColor' ).name( 'cord colour' ).onChange( change );

	// ---- Light sources ----
	const fb = gui.addFolder( 'Light sources' ).close();
	fb.add( state.bulbs, 'count', 1, MAX_BULBS, 1 ).name( 'bulbs' ).onChange( () => {

		rebuildBulbFolders();
		change();

	} );
	const swatch = document.createElement( 'div' );
	swatch.className = 'kelvin-swatch';
	const kelvinCtrl = fb.add( state.bulbs, 'kelvin', 1800, 6500, 50 ).name( 'colour temp (K)' ).onChange( v => {

		state.bulbs.list.forEach( b => ( b.kelvin = v ) );
		refresh();
		updateSwatch();
		change();

	} );
	kelvinCtrl.domElement.appendChild( swatch );
	fb.add( state.bulbs, 'lumens', 50, 2500, 10 ).name( 'lumens per bulb' ).onChange( v => {

		state.bulbs.list.forEach( b => ( b.lumens = v ) );
		refresh();
		change();

	} );
	const fbFine = fine( fb );
	fbFine.add( state.bulbs, 'height', 0, 1, 0.01 ).name( 'height in lamp' ).onChange( change );
	fbFine.add( state.bulbs, 'size', 0.005, 0.06, 0.001 ).name( 'bulb radius (m)' ).onChange( change );
	const multiBulbCtrls = [
		fbFine.add( state.bulbs, 'ringRadius', 0, 0.25, 0.005 ).name( 'ring radius (m)' ).onChange( change ),
		fbFine.add( state.bulbs, 'stagger', 0, 0.2, 0.005 ).name( 'vertical stagger (m)' ).onChange( change ),
	];

	let bulbFolders = [];
	function rebuildBulbFolders() {

		bulbFolders.forEach( f => f.destroy() );
		bulbFolders = [];
		for ( let i = 0; i < state.bulbs.count; i ++ ) {

			const f = fbFine.addFolder( `Bulb ${ i + 1 }` ).close();
			const b = state.bulbs.list[ i ];
			f.add( b, 'on' ).onChange( change );
			f.add( b, 'kelvin', 1800, 6500, 50 ).name( 'colour temp (K)' ).onChange( change );
			f.add( b, 'lumens', 0, 2500, 10 ).onChange( change );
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

	// ---- Room ----
	const fo = gui.addFolder( 'Room' ).close();
	fo.addColor( state.room, 'wallColor' ).name( 'wall colour' ).onChange( change );
	fo.addColor( state.room, 'floorTone' ).name( 'floor wood tone' ).onChange( change );
	const foFine = fine( fo );
	foFine.add( state.room, 'windowNits', 0, 40, 0.1 ).name( 'dusk window (nits)' ).onChange( change );
	foFine.add( state.room, 'windowKelvin', 4000, 15000, 100 ).name( 'window colour temp (K)' ).onChange( change );

	// ---- Render ----
	const fr = gui.addFolder( 'Render' ).close();
	fr.add( state.render, 'mode', [ 'Preview', 'Path traced' ] ).name( 'mode' ).onChange( () => {

		sync();
		cb.onModeChange();

	} );
	fr.add( state.render, 'exposure', 0.05, 4, 0.01 ).onChange( change );
	fr.add( { snapshot: cb.onSnapshot }, 'snapshot' ).name( 'save image (PNG)' );
	const frFine = fine( fr );
	frFine.add( state.render, 'toneMapping', [ 'AgX', 'Neutral', 'ACES' ] ).name( 'tone mapping' ).onChange( change );
	frFine.add( state.render, 'whiteBalance', 2000, 6500, 50 ).name( 'white balance (K)' ).onChange( change );
	const ptCtrls = [
		frFine.add( state.render, 'bounces', 1, 12, 1 ).name( 'light bounces' ).onChange( change ),
		frFine.add( state.render, 'renderScale', 0.25, 1, 0.05 ).name( 'path trace resolution' ).onChange( change ),
		frFine.add( state.render, 'maxSamples', 50, 5000, 50 ).name( 'max samples' ),
	];

	// ---- Save & load ----
	const fs = gui.addFolder( 'Save & load' ).close();
	const input = document.createElement( 'input' );
	input.type = 'file';
	input.accept = 'application/json';
	input.onchange = () => input.files[ 0 ] && cb.onImport( input.files[ 0 ] );
	fs.add( { export: cb.onExport }, 'export' ).name( 'export design (JSON)' );
	fs.add( { import: () => input.click() }, 'import' ).name( 'import design' );
	fs.add( { reset: cb.onReset }, 'reset' ).name( 'reset to default' );

	function mainSurface() {

		if ( ! state.ph.enabled ) return shadeSurface( state.shade );
		const layout = phLayout( state.ph, state.bulbs, state.mount.type !== 'pendant' );
		return tierSurface( layout.tiers[ 0 ], state.ph.thickness / 1000 );

	}

	function applyLook( look ) {

		Object.assign( state.shade, FORM_PRESETS[ look.form ], { form: look.form } );
		Object.assign( state.material, MATERIAL_PRESETS[ look.material ], { preset: look.material } );
		Object.assign( state.lining, look.lining );
		Object.assign( state.perforation, look.perforation );
		Object.assign( state.ribs, defaultRibs(), look.ribs );
		Object.assign( state.weave, defaultWeave(), look.weave );
		state.shade.skin = look.skin ?? true;
		const ph = defaultPH();
		Object.assign( state.ph, ph, look.ph, {
			shield: Object.assign( state.ph.shield, ph.shield, look.ph?.shield ),
			cone: Object.assign( state.ph.cone, ph.cone, look.ph?.cone ),
			list: state.ph.list,
		} );
		( look.ph?.list ?? ph.list ).forEach( ( t, i ) => Object.assign( state.ph.list[ i ], t ) );
		if ( look.mount ) Object.assign( state.mount, look.mount );
		const { kelvin, lumens, ...rest } = look.bulbs;
		Object.assign( state.bulbs, rest, { kelvin, lumens } );
		state.bulbs.list.forEach( b => Object.assign( b, { kelvin, lumens, on: true } ) );

	}

	// Shows what applies to the current lamp and greys out settings of switched-off features.
	function sync() {

		const ph = state.ph.enabled;
		const skin = state.shade.skin !== false;
		const pendant = state.mount.type === 'pendant';
		const multiTier = tierCount( state.ph ) > 1;

		fShape.show( ! ph );
		fMat.show( ! ph );
		fTiers.show( ph );
		fFinish.show( ph );

		cPleatDepth.enable( state.shade.pleats > 0 );
		matCtrls.forEach( c => c.enable( skin ) );
		cThreads.enable( skin && state.material.weave > 0 );
		fLining.show( skin );
		fPerf.show( skin );
		liningCtrls.forEach( c => c.enable( state.lining.enabled ) );
		cLining.enable( skin );
		perfCtrls.forEach( c => c.enable( cPattern.getValue() !== 'none' ) );

		cTaper.enable( multiTier );
		cSpacing.enable( multiTier );
		cOpening.enable( multiTier );
		const opaque = [ ...state.ph.list.slice( 0, tierCount( state.ph ) ), state.ph.shield ].some( t => t.translucency === 0 );
		cWhite.enable( opaque );
		fGlare.show( ph );
		shieldCtrls.forEach( c => c.enable( state.ph.shield.enabled ) );
		coneCtrls.forEach( c => c.enable( state.ph.cone.enabled ) );

		ribCtrls.forEach( c => c.enable( state.ribs.enabled ) );
		// Without a skin (bare frame) there is nothing for ribs to sit inside or outside of.
		cPlacement.enable( state.ribs.enabled && ( ph || skin ) );
		weaveCtrls.forEach( c => c.enable( state.weave.enabled ) );
		cOpenness.show( state.weave.enabled );

		cFloorHeight.show( ! pendant );
		pendantCtrls.forEach( c => c.show( pendant ) );
		cCord.show( pendant );
		cCord.name( state.mount.suspension === 'rod' ? 'canopy colour' : 'cord & canopy colour' );

		multiBulbCtrls.forEach( c => c.enable( state.bulbs.count > 1 ) );
		ptCtrls.forEach( c => c.enable( state.render.mode === 'Path traced' ) );

	}

	sync();
	fd.open();
	gui.sync = sync;
	return gui;

}
