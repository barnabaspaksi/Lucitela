import GUI from 'lil-gui';
import { FORM_PRESETS, MATERIAL_PRESETS, LOOKS, STICK_MATERIALS, PH_FINISHES, defaultRibs, defaultWeave, defaultPH } from './presets.js';
import { defaultOrbs, normalizeOrbs, MIN_ARMS, MAX_ARMS } from './orbs.js';
import { tierCount, phLayout, tierSurface, phGlare } from './ph.js';
import { weaveOpenness, shadeSurface } from './structure.js';
import { MAX_BULBS } from './lamp.js';
import { MAX_MOUNT_ARMS, normalizeMountArms } from './arms.js';
import { kelvinToLinearRGB } from './kelvin.js';

const SINGLE = 'Single shade';
const LAYERED = 'Layered reflectors (PH)';
const CONSTELLATION = 'Orb constellation';
const TIER_FACETS = { 'same as lamp': - 1, round: 0, ...Object.fromEntries( [ 3, 4, 5, 6, 7, 8, 9, 10, 11, 12 ].map( n => [ `${ n }`, n ] ) ) };

// Editor layout: a horizontal bar for the everyday choices, a General panel for the
// settings that shape the lamp, and a separate Fine tuning panel for the rest.
// `sync()` hides what doesn't apply to the current lamp and greys out settings of
// features that are switched off, so every visible, enabled control has an effect.
export function buildGui( state, cb ) {

	const bar = new GUI( { title: 'Lucitela', width: 920 } );
	const general = new GUI( { title: 'General', width: 300 } );
	const fineGui = new GUI( { title: 'Fine tuning', width: 300 } );
	bar.domElement.classList.add( 'panel-bar' );
	general.domElement.classList.add( 'panel-general' );
	fineGui.domElement.classList.add( 'panel-fine' );

	const panels = [ bar, general, fineGui ];
	const refresh = () => panels.forEach( p => p.controllersRecursive().forEach( c => c.updateDisplay() ) );
	const change = () => {

		sync();
		cb.onChange();

	};

	// ---- Horizontal bar: preset, lamp type, mount, render ----
	bar.add( state, 'look', Object.keys( LOOKS ) ).name( 'design preset' ).onChange( name => {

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

			return state.orbs.enabled ? CONSTELLATION : state.ph.enabled ? LAYERED : SINGLE;

		},
		set type( v ) {

			state.orbs.enabled = v === CONSTELLATION;
			state.ph.enabled = v === LAYERED;
			if ( v === CONSTELLATION ) state.mount.type = 'pendant';

		},
	};
	bar.add( kind, 'type', [ SINGLE, LAYERED, CONSTELLATION ] ).name( 'lamp type' ).onChange( change );
	bar.add( state.mount, 'type', [ 'floor', 'pendant' ] ).name( 'mount' ).onChange( change );
	bar.add( state.render, 'mode', [ 'Preview', 'Path traced' ] ).name( 'render' ).onChange( () => {

		sync();
		cb.onModeChange();

	} );

	// ---- General: single shade shape ----
	const fShape = general.addFolder( 'Shape' );
	fShape.add( state.shade, 'form', Object.keys( FORM_PRESETS ) ).name( 'profile preset' ).onChange( name => {

		Object.assign( state.shade, FORM_PRESETS[ name ] );
		refresh();
		change();

	} );
	fShape.add( state.shade, 'height', 0.1, 0.7, 0.005 ).name( 'height (m)' ).onChange( change );
	fShape.add( state.shade, 'topRadius', 0.03, 0.4, 0.005 ).name( 'top opening (m)' ).onChange( change );
	fShape.add( state.shade, 'bottomRadius', 0.03, 0.4, 0.005 ).name( 'bottom opening (m)' ).onChange( change );
	fShape.add( state.shade, 'bulge', - 0.1, 0.25, 0.005 ).name( 'slope / bulge (m)' ).onChange( change );
	fShape.add( state.shade, 'lobes', 0, 16, 1 ).name( 'pattypan bumps' ).onChange( change );
	const cLobeDepth = fShape.add( state.shade, 'lobeDepth', 0, 0.28, 0.005 ).name( 'bump size' ).onChange( change );
	fShape.add( state.shade, 'sides', 0, 12, 1 ).name( 'facets (0 = round)' ).onChange( change );

	const fShapeFine = fineGui.addFolder( 'Shape' );
	fShapeFine.add( state.shade, 'curve', 0.2, 4, 0.01 ).name( 'profile curve' ).onChange( change );
	fShapeFine.add( state.shade, 'pleats', 0, 80, 1 ).onChange( change );
	const cPleatDepth = fShapeFine.add( state.shade, 'pleatDepth', 0, 0.15, 0.002 ).name( 'pleat depth' ).onChange( change );
	fShapeFine.add( state.shade, 'thickness', 0.3, 8, 0.1 ).name( 'wall thickness (mm)' ).onChange( change );

	// ---- General: PH shape ----
	const fTiers = general.addFolder( 'Shape' );
	fTiers.add( state.ph, 'tiers', 1, 5, 1 ).name( 'tiers' ).onChange( () => {

		rebuildTierFolders();
		change();

	} );
	fTiers.add( state.ph, 'diameter', 0.15, 0.8, 0.005 ).name( 'diameter (m)' ).onChange( change );
	const cTaper = fTiers.add( state.ph, 'taper', 0.4, 1, 0.01 ).name( 'diameter ratio per tier' ).onChange( change );
	const cProgression = fTiers.add( state.ph, 'progression', 0, 1, 0.01 ).name( 'tier progression' ).onChange( () => {

		state.ph.legacyTaper = false;
		change();

	} );
	fTiers.add( state.ph, 'depth', 0.02, 0.25, 0.001 ).name( 'tier depth (m)' ).onChange( change );
	const cCurveMode = fTiers.add( state.ph, 'curve', [ 'spiral', 'power' ] ).name( 'curve' ).onChange( change );
	const cCurvature = fTiers.add( state.ph, 'curvature', 0.6, 4, 0.01 ).name( 'profile curve (1 = cone)' ).onChange( change );
	const cSpacing = fTiers.add( state.ph, 'spacing', 0, 0.15, 0.001 ).name( 'tier spacing (m)' ).onChange( change );
	fTiers.add( state.ph, 'sides', 0, 12, 1 ).name( 'facets (0 = round)' ).onChange( change );
	const glareReadout = { value: '' };
	const cGlareReadout = fTiers.add( glareReadout, 'value' ).name( 'glare' ).disable().listen();

	const fTiersFine = fineGui.addFolder( 'Shape' );
	const cOpening = fTiersFine.add( state.ph, 'opening', 0.2, 0.8, 0.01 ).name( 'inner opening ratio' ).onChange( change );
	fTiersFine.add( state.ph, 'thickness', 0.5, 5, 0.1 ).name( 'wall thickness (mm)' ).onChange( change );

	// ---- General: constellation ----
	const fOrbs = general.addFolder( 'Constellation' );
	const syncOrbs = () => {

		normalizeOrbs( state.orbs );
		refresh();
		change();

	};
	fOrbs.add( state.orbs, 'branches', MIN_ARMS, MAX_ARMS, 1 ).name( 'arms' ).onChange( syncOrbs );
	const split = {
		get value() {

			return state.orbs.levels >= 2 ? 'forked' : 'single';

		},
		set value( v ) {

			state.orbs.levels = v === 'forked' ? 2 : 1;

		},
	};
	fOrbs.add( split, 'value', [ 'single', 'forked' ] ).name( 'each arm' ).onChange( syncOrbs );
	const orbCount = { get value() {

		return `${ state.orbs.count } · one per branch end`;

	} };
	fOrbs.add( orbCount, 'value' ).name( 'orbs' ).disable().listen();
	fOrbs.add( state.orbs, 'size', 0.03, 0.12, 0.002 ).name( 'orb radius (m)' ).onChange( change );
	fOrbs.add( state.orbs, 'stretch', 0.7, 1.8, 0.01 ).name( 'ellipsoid stretch' ).onChange( change );
	fOrbs.addColor( state.orbs, 'color' ).name( 'orb colour' ).onChange( change );

	const fOrbsFine = fineGui.addFolder( 'Constellation' );
	fOrbsFine.add( state.orbs, 'spread', 12, 70, 1 ).name( 'branch spread (°)' ).onChange( change );
	fOrbsFine.add( state.orbs, 'length', 0.08, 0.4, 0.005 ).name( 'arm length (m)' ).onChange( change );
	fOrbsFine.add( state.orbs, 'roughness', 0, 1, 0.01 ).name( 'orb roughness' ).onChange( change );
	fOrbsFine.add( state.orbs, 'metalness', 0, 1, 0.01 ).name( 'orb metalness' ).onChange( change );
	fOrbsFine.add( state.orbs, 'translucency', 0, 1, 0.01 ).name( 'orb translucency' ).onChange( change );

	// ---- General: single shade material ----
	const fMat = general.addFolder( 'Material' );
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
	const fMatFine = fineGui.addFolder( 'Material' );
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
		fLining.add( state.lining, 'metalness', 0, 1 ).onChange( change ),
		fLining.add( state.lining, 'roughness', 0, 1 ).onChange( change ),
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

	const fFinish = general.addFolder( 'Material' );
	fFinish.add( state.ph, 'finish', Object.keys( PH_FINISHES ) ).name( 'material · all tiers' ).onChange( name => {

		state.ph.list.forEach( t => Object.assign( t, PH_FINISHES[ name ], { preset: name } ) );
		refresh();
		change();

	} );
	const cWhite = fFinish.add( state.ph, 'whiteUndersides' ).name( 'matte white undersides' ).onChange( change );

	const fGlare = general.addFolder( 'Glare shield & cone' ).close();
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
	const fGlareFine = fineGui.addFolder( 'Glare shield & cone' );
	for ( const [ target, title, ctrls ] of [ [ state.ph.shield, 'Glare shield', shieldCtrls ], [ state.ph.cone, 'Reflector cone', coneCtrls ] ] ) {

		const f = fGlareFine.addFolder( title );
		ctrls.push(
			f.add( target, 'roughness', 0, 1, 0.01 ).onChange( change ),
			f.add( target, 'metalness', 0, 1, 0.01 ).onChange( change ),
			f.add( target, 'translucency', 0, 1, 0.01 ).onChange( change ),
		);

	}

	let tierFolders = [];
	let tierCurveCtrls = [];
	function rebuildTierFolders() {

		tierFolders.forEach( f => f.destroy() );
		tierFolders = [];
		tierCurveCtrls = [];
		for ( let i = 0; i < tierCount( state.ph ); i ++ ) {

			const t = state.ph.list[ i ];
			const f = fTiersFine.addFolder( `Tier ${ i + 1 }${ i === 0 ? ' (top)' : '' }` ).close();
			f.add( t, 'diameter', 0.5, 1.5, 0.01 ).name( 'diameter ×' ).onChange( change );
			f.add( t, 'depth', 0.3, 2, 0.01 ).name( 'depth ×' ).onChange( change );
			tierCurveCtrls.push( f.add( t, 'curvature', 0.3, 2.5, 0.01 ).name( 'profile curve ×' ).onChange( change ) );
			f.add( t, 'sides', TIER_FACETS ).name( 'facets' ).onChange( change );
			if ( i > 0 ) f.add( t, 'offset', - 0.03, 0.1, 0.001 ).name( 'extra drop (m)' ).onChange( change );
			finishControls( f, t );
			tierFolders.push( f );

		}

	}

	rebuildTierFolders();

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

	const fribs = general.addFolder( 'Ribs & rings' ).close();
	fribs.add( state.ribs, 'enabled' ).name( 'ribs' ).onChange( change );
	const ribCtrls = [
		fribs.add( state.ribs, 'count', 0, 64, 1 ).name( 'meridional ribs' ).onChange( change ),
		fribs.add( state.ribs, 'rings', 0, 30, 1 ).onChange( change ),
		stickMaterial( fribs, state.ribs ),
	];
	const fribsFine = fineGui.addFolder( 'Ribs & rings' );
	ribCtrls.push(
		fribsFine.add( state.ribs, 'twist', - 360, 360, 1 ).name( 'twist (°)' ).onChange( change ),
		fribsFine.add( state.ribs, 'width', 0.5, 20, 0.1 ).name( 'rib width (mm)' ).onChange( change ),
		fribsFine.add( state.ribs, 'depth', 0.5, 20, 0.1 ).name( 'rib thickness (mm)' ).onChange( change ),
		fribsFine.add( state.ribs, 'ringWidth', 0.5, 20, 0.1 ).name( 'ring width (mm)' ).onChange( change ),
		fribsFine.add( state.ribs, 'rims' ).name( 'edge rims' ).onChange( change ),
	);
	const cPlacement = fribsFine.add( state.ribs, 'placement', [ 'inside', 'outside' ] ).name( 'against skin' ).onChange( change );
	ribCtrls.push( ...stickFinish( fribsFine, state.ribs ) );

	const fweave = general.addFolder( 'Basket weave' ).close();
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
	const fweaveFine = fineGui.addFolder( 'Basket weave' );
	weaveCtrls.push(
		fweaveFine.add( state.weave, 'width', 1, 40, 0.5 ).name( 'strand width (mm)' ).onChange( change ),
		fweaveFine.add( state.weave, 'thickness', 0.5, 8, 0.1 ).name( 'strand thickness (mm)' ).onChange( change ),
		fweaveFine.add( state.weave, 'crossing', 0, 10, 0.1 ).name( 'over/under depth (mm)' ).onChange( change ),
		fweaveFine.add( state.weave, 'rims' ).name( 'binding rims' ).onChange( change ),
		...stickFinish( fweaveFine, state.weave ),
	);

	const fmt = general.addFolder( 'Mount' );
	const cArms = fmt.add( state.mount, 'arms', 1, MAX_MOUNT_ARMS, 1 ).name( 'arms' ).onChange( () => {

		normalizeMountArms( state.mount );
		rebuildArmFolders();
		change();

	} );
	const cFloorHeight = fmt.add( state.shade, 'mount', 0.6, 1.6, 0.01 ).name( 'lamp height (m)' ).onChange( change );
	const pendantCtrls = [
		fmt.add( state.mount, 'drop', 0.15, 1.9, 0.01 ).name( 'drop from ceiling (m)' ).onChange( change ),
		fmt.add( state.mount, 'suspension', [ 'cord', 'rod' ] ).onChange( change ),
	];
	const fmtFine = fineGui.addFolder( 'Mount' );
	pendantCtrls.push(
		fmtFine.add( state.mount, 'canopy', 0.05, 0.3, 0.005 ).name( 'canopy diameter (m)' ).onChange( change ),
	);
	const cCord = fmtFine.addColor( state.mount, 'cordColor' ).name( 'cord colour' ).onChange( change );

	let armFolders = [];
	function rebuildArmFolders() {

		armFolders.forEach( f => f.destroy() );
		armFolders = [];
		if ( state.mount.arms < 2 ) return;
		for ( let i = 0; i < state.mount.arms; i ++ ) {

			const arm = state.mount.armList[ i ];
			const f = fmt.addFolder( `Arm ${ i + 1 }` );
			f.add( arm, 'angle', 8, 70, 1 ).name( 'angle (°)' ).onChange( change );
			f.add( arm, 'bulge', 0, 0.35, 0.005 ).name( 'bulge (m)' ).onChange( change );
			armFolders.push( f );

		}

	}

	rebuildArmFolders();

	const fb = general.addFolder( 'Light sources' );
	const cBulbCount = fb.add( state.bulbs, 'count', 1, MAX_BULBS, 1 ).name( 'bulbs' ).onChange( () => {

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
	const fbFine = fineGui.addFolder( 'Light sources' );
	const cBulbHeight = fbFine.add( state.bulbs, 'height', 0, 1, 0.01 ).name( 'height in lamp' ).onChange( change );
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

	const fo = general.addFolder( 'Room' ).close();
	fo.addColor( state.room, 'wallColor' ).name( 'wall colour' ).onChange( change );
	fo.addColor( state.room, 'floorTone' ).name( 'floor wood tone' ).onChange( change );
	const foFine = fineGui.addFolder( 'Room' );
	foFine.add( state.room, 'windowNits', 0, 40, 0.1 ).name( 'dusk window (nits)' ).onChange( change );
	foFine.add( state.room, 'windowKelvin', 4000, 15000, 100 ).name( 'window colour temp (K)' ).onChange( change );

	const fr = general.addFolder( 'Render' );
	fr.add( state.render, 'exposure', 0.05, 4, 0.01 ).onChange( change );
	fr.add( { snapshot: cb.onSnapshot }, 'snapshot' ).name( 'save image (PNG)' );
	const frFine = fineGui.addFolder( 'Render' );
	frFine.add( state.render, 'toneMapping', [ 'AgX', 'Neutral', 'ACES' ] ).name( 'tone mapping' ).onChange( change );
	frFine.add( state.render, 'whiteBalance', 2000, 6500, 50 ).name( 'white balance (K)' ).onChange( change );
	const ptCtrls = [
		frFine.add( state.render, 'bounces', 1, 12, 1 ).name( 'light bounces' ).onChange( change ),
		frFine.add( state.render, 'renderScale', 0.25, 1, 0.05 ).name( 'path trace resolution' ).onChange( change ),
		frFine.add( state.render, 'maxSamples', 50, 5000, 50 ).name( 'max samples' ),
	];

	const fs = general.addFolder( 'Save & load' ).close();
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
		state.ph.legacyTaper = false;
		Object.assign( state.ph, ph, look.ph, {
			shield: Object.assign( state.ph.shield, ph.shield, look.ph?.shield ),
			cone: Object.assign( state.ph.cone, ph.cone, look.ph?.cone ),
			list: state.ph.list,
		} );
		( look.ph?.list ?? ph.list ).forEach( ( t, i ) => Object.assign( state.ph.list[ i ], t ) );
		const orbs = defaultOrbs();
		Object.assign( state.orbs, orbs, look.orbs );
		normalizeOrbs( state.orbs );
		if ( look.mount ) Object.assign( state.mount, look.mount );
		const { kelvin, lumens, ...rest } = look.bulbs;
		Object.assign( state.bulbs, rest, { kelvin, lumens } );
		state.bulbs.list.forEach( b => Object.assign( b, { kelvin, lumens, on: true } ) );

	}

	function sync() {

		const orbs = state.orbs.enabled;
		const ph = state.ph.enabled && ! orbs;
		const skin = state.shade.skin !== false;
		const pendant = state.mount.type === 'pendant' || orbs;
		const multiTier = tierCount( state.ph ) > 1;

		fShape.show( ! ph && ! orbs );
		fShapeFine.show( ! ph && ! orbs );
		fMat.show( ! ph && ! orbs );
		fMatFine.show( ! ph && ! orbs );
		fTiers.show( ph );
		fTiersFine.show( ph );
		fFinish.show( ph );
		fOrbs.show( orbs );
		fOrbsFine.show( orbs );
		fribs.show( ! orbs );
		fribsFine.show( ! orbs );
		fweave.show( ! orbs );
		fweaveFine.show( ! orbs );

		cLobeDepth.enable( state.shade.lobes > 0 );
		cPleatDepth.enable( state.shade.pleats > 0 );
		matCtrls.forEach( c => c.enable( skin ) );
		cThreads.enable( skin && state.material.weave > 0 );
		fLining.show( skin );
		fPerf.show( skin );
		liningCtrls.forEach( c => c.enable( state.lining.enabled ) );
		cLining.enable( skin );
		perfCtrls.forEach( c => c.enable( cPattern.getValue() !== 'none' ) );

		cTaper.show( !! state.ph.legacyTaper );
		cTaper.enable( multiTier );
		cProgression.show( ! state.ph.legacyTaper );
		cProgression.enable( multiTier );
		cCurveMode.show( true );
		cCurvature.enable( state.ph.curve !== 'spiral' );
		tierCurveCtrls.forEach( c => c.enable( state.ph.curve !== 'spiral' ) );
		cSpacing.enable( multiTier );
		cOpening.enable( multiTier );
		if ( ph ) {

			const glare = phGlare( phLayout( state.ph, state.bulbs, state.mount.type !== 'pendant' ) );
			glareReadout.value = glare.text;
			cGlareReadout.updateDisplay();

		}
		const opaque = [ ...state.ph.list.slice( 0, tierCount( state.ph ) ), state.ph.shield ].some( t => t.translucency === 0 );
		cWhite.enable( opaque );
		fGlare.show( ph );
		fGlareFine.show( ph );
		shieldCtrls.forEach( c => c.enable( state.ph.shield.enabled ) );
		coneCtrls.forEach( c => c.enable( state.ph.cone.enabled ) );

		ribCtrls.forEach( c => c.enable( state.ribs.enabled ) );
		cPlacement.enable( state.ribs.enabled && ( ph || skin ) );
		weaveCtrls.forEach( c => c.enable( state.weave.enabled ) );
		cOpenness.show( state.weave.enabled );

		cArms.show( ! orbs );
		armFolders.forEach( f => f.show( ! orbs && state.mount.arms > 1 ) );
		cFloorHeight.show( ! pendant );
		pendantCtrls.forEach( c => c.show( pendant ) );
		cCord.show( pendant );
		cCord.name( state.mount.suspension === 'rod' ? 'canopy colour' : 'cord & canopy colour' );

		cBulbCount.show( ! orbs );
		cBulbHeight.show( ! orbs );
		multiBulbCtrls.forEach( c => {

			c.show( ! orbs );
			c.enable( state.bulbs.count > 1 );

		} );
		bulbFolders.forEach( f => f.show( ! orbs ) );
		ptCtrls.forEach( c => c.enable( state.render.mode === 'Path traced' ) );
		fineGui.syncNav?.();

	}

	sync();
	fShape.open();
	fOrbs.open();
	decorateFinePanel( fineGui );
	sync();

	const gui = {
		controllersRecursive: () => panels.flatMap( p => p.controllersRecursive() ),
		hide() {

			panels.forEach( p => p.hide() );

		},
		show() {

			panels.forEach( p => p.show() );

		},
		get _hidden() {

			return bar._hidden;

		},
		sync,
	};
	return gui;

}

const svgIcon = d => `<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="${ d }" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

const FINE_ICONS = {
	Shape: svgIcon( 'M8 2.2 13.2 5.2v5.6L8 13.8 2.8 10.8V5.2Z' ),
	Constellation: svgIcon( 'M8 2.4v3.2M8 10.4v3.2M2.4 8h3.2M10.4 8h3.2M4.2 4.2l2.2 2.2M9.6 9.6l2.2 2.2M11.8 4.2 9.6 6.4M6.4 9.6 4.2 11.8' ),
	Material: svgIcon( 'M8 2.6a5.4 5.4 0 1 0 0 10.8A5.4 5.4 0 0 0 8 2.6Zm0 0c1.8 1.6 1.8 9.2 0 10.8M2.8 8h10.4' ),
	'Glare shield & cone': svgIcon( 'M3 5.2h10L8 13.2Z' ),
	'Ribs & rings': svgIcon( 'M4 3.2v9.6M8 3.2v9.6M12 3.2v9.6M3.2 6.2h9.6M3.2 9.8h9.6' ),
	'Basket weave': svgIcon( 'M3 3h4v4H3Zm6 0h4v4H9ZM3 9h4v4H3Zm6 0h4v4H9Z' ),
	Mount: svgIcon( 'M8 2.4v8.2M4.2 13.4h7.6M5.4 10.6h5.2' ),
	'Light sources': svgIcon( 'M8 2.6v1.6M8 11.8v1.6M2.6 8h1.6M11.8 8h1.6M4.2 4.2l1.1 1.1M10.7 10.7l1.1 1.1M11.8 4.2l-1.1 1.1M5.3 10.7 4.2 11.8M8 5.4a2.6 2.6 0 1 0 0 5.2A2.6 2.6 0 0 0 8 5.4Z' ),
	Room: svgIcon( 'M2.8 13.2V6.4L8 2.8l5.2 3.6v6.8H2.8Zm3.4 0V9.2h3.6v4' ),
	Render: svgIcon( 'M8 3.2a4.8 4.8 0 1 0 0 9.6 4.8 4.8 0 0 0 0-9.6Zm0 0v9.6' ),
};

// Icon strip and folder titles so the fine-tuning panel can be scanned and jumped
// without reading every heading. Hidden folders hide their icon too.
function decorateFinePanel( fineGui ) {

	const root = fineGui.domElement;
	const nav = document.createElement( 'div' );
	nav.className = 'fine-nav';
	const title = root.querySelector( '.lil-title' );
	title.after( nav );

	const folders = () => fineGui.folders.filter( f => FINE_ICONS[ f._title ] );
	const buttons = new Map();

	for ( const folder of folders() ) {

		const icon = FINE_ICONS[ folder._title ];
		const btn = document.createElement( 'button' );
		btn.type = 'button';
		btn.className = 'fine-nav-btn';
		btn.title = folder._title;
		btn.setAttribute( 'aria-label', folder._title );
		btn.innerHTML = icon;
		btn.addEventListener( 'click', () => {

			folder.open();
			folder.domElement.scrollIntoView( { block: 'nearest' } );

		} );
		nav.appendChild( btn );
		buttons.set( folder, btn );

	}

	const refreshNav = () => {

		for ( const [ folder, btn ] of buttons ) btn.hidden = folder._hidden;

	};

	fineGui.syncNav = refreshNav;
	refreshNav();

}
