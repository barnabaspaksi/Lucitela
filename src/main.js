import {
	WebGLRenderer, Scene, PerspectiveCamera, Color, NeutralToneMapping, AgXToneMapping, ACESFilmicToneMapping, PCFSoftShadowMap, SRGBColorSpace, AmbientLight,
	CubeCamera, WebGLCubeRenderTarget, PMREMGenerator, HalfFloatType,
} from 'three';
import { lightColor } from './kelvin.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js';
import { WebGLPathTracer } from 'three-gpu-pathtracer';
import { createRoom, ROOM } from './room.js';
import { createLamp, MAX_BULBS } from './lamp.js';
import { defaultState, phTier, LOOKS } from './presets.js';
import { normalizeOrbs } from './orbs.js';
import { normalizeMountArms } from './arms.js';
import { MAX_TIERS } from './ph.js';

import { buildGui } from './ui.js';
import './style.css';

const STORAGE_KEY = 'lucitela.design.v1';

const renderer = new WebGLRenderer( { antialias: true, preserveDrawingBuffer: true } );
renderer.setPixelRatio( Math.min( window.devicePixelRatio, 2 ) );
renderer.setSize( window.innerWidth, window.innerHeight );
renderer.toneMapping = NeutralToneMapping;
const TONE_MAPPINGS = { AgX: AgXToneMapping, Neutral: NeutralToneMapping, ACES: ACESFilmicToneMapping };
renderer.outputColorSpace = SRGBColorSpace;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = PCFSoftShadowMap;
document.getElementById( 'app' ).appendChild( renderer.domElement );
RectAreaLightUniformsLib.init();

const scene = new Scene();
scene.background = new Color( 0 );

const camera = new PerspectiveCamera( 50, window.innerWidth / window.innerHeight, 0.05, 50 );
camera.position.set( 0.55, 1.4, 0.75 );

const LAMP_POS = [ - 1.2, 0, - 1.05 ];
const controls = new OrbitControls( camera, renderer.domElement );
controls.target.set( LAMP_POS[ 0 ] + 0.1, 0.95, LAMP_POS[ 2 ] );
controls.enableDamping = true;
controls.maxDistance = 4;
controls.minDistance = 0.4;
controls.maxPolarAngle = Math.PI * 0.92;
controls.update();

const room = createRoom();
const lamp = createLamp();
lamp.group.position.set( ...LAMP_POS );
const ambient = new AmbientLight( '#fff', 0 );
scene.add( room.group, lamp.group, ambient );

const pathTracer = new WebGLPathTracer( renderer );
pathTracer.filterGlossyFactor = 0.5;
pathTracer.transmissiveBounces = 12;
pathTracer.minSamples = 1;
pathTracer.renderDelay = 0;
pathTracer.fadeDuration = 250;
pathTracer.dynamicLowRes = true;
pathTracer.lowResScale = 0.35;
pathTracer.tiles.set( 2, 2 );

// Preview reflection probe: without an environment, metals (lamp hardware, brass and
// copper tiers or shades) reflect nothing but the point lights' highlights and render
// near-black. A cube capture of the lit room, taken next to the lamp with the lamp's own
// meshes hidden, gives them something to reflect.
const probeTarget = new WebGLCubeRenderTarget( 128, { type: HalfFloatType } );
const probeCamera = new CubeCamera( 0.05, 20, probeTarget );
const pmrem = new PMREMGenerator( renderer );
let probeEnv = null, probeDirtyAt = 0, probeAt = { center: null, radius: 0.2 };

function updateProbe() {

	const hidden = [];
	lamp.group.traverse( o => {

		if ( o.isMesh && o.visible ) {

			o.visible = false;
			hidden.push( o );

		}

	} );
	// Keep the shadow maps from the last frame, which still include the lamp's occluders.
	renderer.shadowMap.autoUpdate = false;
	const c = probeAt.center ?? lamp.group.position;
	probeCamera.position.set( LAMP_POS[ 0 ] + 0.45 + probeAt.radius * 0.7, LAMP_POS[ 1 ] + c.y, LAMP_POS[ 2 ] + 0.45 + probeAt.radius * 0.7 );
	probeCamera.update( renderer, scene );
	renderer.shadowMap.autoUpdate = true;
	hidden.forEach( o => ( o.visible = true ) );
	const next = pmrem.fromCubemap( probeTarget.texture );
	lamp.setEnvironment( next.texture );
	probeEnv?.dispose();
	probeEnv = next;

}

// ---- state ----

function loadState() {

	const base = defaultState();
	let savedPH = null, savedVersion = base.version;
	try {

		const saved = JSON.parse( localStorage.getItem( STORAGE_KEY ) );
		if ( saved ) {

			savedPH = saved.ph ?? null;
			savedVersion = saved.version ?? 1;
			merge( base, { ...saved, version: base.version } );

		}

	} catch { /* ignore corrupt storage */ }

	const params = new URLSearchParams( location.search );
	if ( params.get( 'mode' ) ) base.render.mode = params.get( 'mode' );
	normalizeBulbs( base );
	normalizeTiers( base );
	normalizePHCurve( base.ph, savedPH, savedVersion );
	normalizeOrbs( base.orbs );
	normalizeMountArms( base.mount );
	if ( base.look === 'Saucer pendant' ) base.look = 'Nelson saucer';
	if ( base.look === 'Black orb constellation' ) base.look = 'Frosted constellation';
	if ( ! LOOKS[ base.look ] ) base.look = defaultState().look;
	return base;

}

// Saved designs only override what they contain, at any depth, so designs saved before a
// section or setting existed (v1: no ribs/weave, v2: no PH tiers or mount) keep its defaults.
function merge( target, saved ) {

	for ( const k of Object.keys( target ) ) {

		const t = target[ k ], v = saved?.[ k ];
		if ( v === undefined || v === null ) continue;
		if ( t && typeof t === 'object' && ! Array.isArray( t ) && typeof v === 'object' ) merge( t, v );
		else if ( typeof t === typeof v || t === null ) target[ k ] = v;

	}

}

// Saves before version 8 used the power-law curve and a geometric taper. Keep that look
// unless the file already stores the newer curve and progression.
function normalizePHCurve( ph, savedPH, savedVersion ) {

	if ( savedVersion >= 8 && savedPH?.curve ) {

		ph.curve = savedPH.curve === 'power' ? 'power' : 'spiral';
		ph.legacyTaper = !! savedPH.legacyTaper;
		if ( savedPH.progression != null ) ph.progression = savedPH.progression;
		return;

	}

	if ( savedPH ) {

		ph.curve = 'power';
		ph.legacyTaper = true;

	}

}

function normalizeTiers( s ) {

	const list = s.ph.list;
	for ( let i = 0; i < MAX_TIERS; i ++ ) list[ i ] = Object.assign( phTier( 'Matte white' ), list[ i ] );
	list.length = MAX_TIERS;

}

function normalizeBulbs( s ) {

	const list = s.bulbs.list;
	for ( let i = 0; i < MAX_BULBS; i ++ ) {

		list[ i ] = Object.assign( { kelvin: s.bulbs.kelvin, lumens: s.bulbs.lumens, on: true }, list[ i ] );

	}

	list.length = MAX_BULBS;

}

const state = loadState();

// ---- updates ----

let ptSceneDirty = true;
let ptMaterialsDirty = false;
let ptLightsDirty = false;
let saveTimer = 0;

function applyState() {

	scene.environment = null;
	renderer.toneMappingExposure = state.render.exposure;
	renderer.toneMapping = TONE_MAPPINGS[ state.render.toneMapping ] ?? NeutralToneMapping;
	room.update( state.room, state.render.whiteBalance );
	room.pane.visible = state.render.mode === 'Preview';
	const changes = lamp.update( state, state.render.mode );
	probeAt = changes;
	probeDirtyAt = performance.now();
	// Preview-only stand-in for inter-reflection: split-flux estimate of the room's
	// average indirect irradiance, E = Φ·ρ / (A·(1−ρ)), for the flux that escapes the shade.
	const flux = state.orbs.enabled
		? state.orbs.count * state.bulbs.lumens
		: state.bulbs.list.slice( 0, state.bulbs.count ).reduce( ( a, b ) => a + ( b.on ? b.lumens : 0 ), 0 )
			* ( state.orbs.enabled ? 1 : ( state.mount.arms || 1 ) );
	const { width: W, depth: D, height: H } = ROOM;
	const area = 2 * ( W * D + W * H + D * H ), rho = 0.55;
	ambient.intensity = flux * rho / ( area * ( 1 - rho ) ) * changes.escape;
	lightColor( state.bulbs.kelvin, state.render.whiteBalance, ambient.color );
	ambient.visible = state.render.mode === 'Preview';
	pathTracer.bounces = state.render.bounces;
	pathTracer.renderScale = state.render.renderScale;
	if ( changes.geometry ) ptSceneDirty = true;
	ptMaterialsDirty = true;
	ptLightsDirty = true;

	clearTimeout( saveTimer );
	saveTimer = setTimeout( () => localStorage.setItem( STORAGE_KEY, JSON.stringify( state ) ), 300 );

}

let lastMode = null;
function syncPathTracer() {

	const mode = state.render.mode;
	if ( mode !== lastMode ) {

		// visibility of preview helpers changed: rebuild the path tracing scene
		ptSceneDirty = true;
		lastMode = mode;

	}

	if ( mode !== 'Path traced' ) return;

	if ( ptSceneDirty ) {

		pathTracer.setScene( scene, camera );
		ptSceneDirty = ptMaterialsDirty = ptLightsDirty = false;

	} else {

		if ( ptMaterialsDirty ) pathTracer.updateMaterials();
		if ( ptLightsDirty ) {

			scene.updateMatrixWorld( true );
			pathTracer.updateLights();

		}
		ptMaterialsDirty = ptLightsDirty = false;

	}

}

const ui = buildGui( state, {
	onChange: () => applyState(),
	onStructureChange: () => {

		ptSceneDirty = true;
		applyState();

	},
	onModeChange: () => {

		applyState();
		ptSceneDirty = true;
		updateHud();

	},
	onReset: () => {

		localStorage.removeItem( STORAGE_KEY );
		location.reload();

	},
	onSnapshot: () => {

		const a = document.createElement( 'a' );
		a.download = `lucitela-${ Date.now() }.png`;
		a.href = renderer.domElement.toDataURL( 'image/png' );
		a.click();

	},
	onExport: () => {

		const blob = new Blob( [ JSON.stringify( state, null, 2 ) ], { type: 'application/json' } );
		const a = document.createElement( 'a' );
		a.download = 'lucitela-design.json';
		a.href = URL.createObjectURL( blob );
		a.click();

	},
	onImport: async file => {

		const data = JSON.parse( await file.text() );
		localStorage.setItem( STORAGE_KEY, JSON.stringify( data ) );
		location.reload();

	},
} );

window.addEventListener( 'keydown', e => {

	if ( e.key === 'h' && ! ( e.target instanceof HTMLInputElement ) ) {

		ui.show( ui._hidden );
		document.getElementById( 'hud' ).hidden = ui._hidden;

	}

} );

controls.addEventListener( 'change', () => {

	if ( state.render.mode === 'Path traced' ) pathTracer.updateCamera();

} );

window.addEventListener( 'resize', () => {

	camera.aspect = window.innerWidth / window.innerHeight;
	camera.updateProjectionMatrix();
	renderer.setSize( window.innerWidth, window.innerHeight );
	if ( state.render.mode === 'Path traced' ) pathTracer.updateCamera();

} );

// ---- HUD ----

const hud = document.getElementById( 'hud-status' );
function updateHud() {

	if ( state.render.mode === 'Preview' ) {

		hud.textContent = 'Realtime preview · approximate light transport';

	} else {

		const samples = Math.floor( pathTracer.samples );
		const done = samples >= state.render.maxSamples;
		hud.textContent = pathTracer.isCompiling
			? 'Path tracer · compiling shaders…'
			: `Path traced · ${ samples } samples${ done ? ' · converged' : '' }`;

	}

}

// ---- loop ----

applyState();

function frame() {

	controls.update();
	syncPathTracer();
	if ( state.render.mode === 'Path traced' ) {

		pathTracer.pausePathTracing = pathTracer.samples >= state.render.maxSamples;
		pathTracer.renderSample();

	} else {

		renderer.render( scene, camera );
		if ( probeDirtyAt && performance.now() - probeDirtyAt > 120 ) {

			probeDirtyAt = 0;
			updateProbe();

		}

	}

	updateHud();
	requestAnimationFrame( frame );

}

frame();

// Exposed for automated checks and console tinkering.
window.lucitela = { state, ui, pathTracer, renderer, scene, camera, controls, applyState, ROOM, lamp };
