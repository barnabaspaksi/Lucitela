// Saved-design compatibility check: node scripts/check-saves.mjs [url]
// Loads hand-made v1–v7 saves and a v8 round trip through localStorage and checks that
// old values survive and newer settings get their defaults.
import { chromium } from 'playwright';

const url = process.argv[ 2 ] || 'http://localhost:5173/';
const browser = await chromium.launch( {
	executablePath: process.env.CHROME || undefined,
	args: [ '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist' ],
} );
const page = await browser.newPage( { viewport: { width: 800, height: 600 } } );
const errors = [];
page.on( 'pageerror', e => errors.push( e.message ) );
await page.goto( url );
await page.waitForFunction( () => window.lucitela );
const current = await page.evaluate( () => JSON.parse( JSON.stringify( window.lucitela.state ) ) );

const v1 = structuredClone( current );
for ( const k of [ 'ribs', 'weave', 'ph', 'mount', 'orbs' ] ) delete v1[ k ];
delete v1.render.toneMapping; delete v1.shade.skin; delete v1.shade.lobes; delete v1.shade.lobeDepth; v1.version = 1;
v1.shade.height = 0.41; v1.material.color = '#123456'; v1.bulbs.list = [ { kelvin: 2200, lumens: 640, on: true } ];

const v2 = structuredClone( current );
delete v2.ph; delete v2.mount; delete v2.orbs; delete v2.shade.lobes; delete v2.shade.lobeDepth; v2.version = 2;
v2.ribs.enabled = true; v2.ribs.count = 30; v2.shade.mount = 1.1;

// v3: PH tiers and mount, but no lamp-wide facets and no per-tier shape overrides.
const v3 = structuredClone( current );
v3.version = 3; delete v3.ph.sides; delete v3.orbs; delete v3.shade.lobes; delete v3.shade.lobeDepth;
v3.ph.list.forEach( t => [ 'diameter', 'depth', 'curvature', 'sides', 'offset' ].forEach( k => delete t[ k ] ) );
v3.ph.enabled = true; v3.ph.tiers = 4; v3.ph.list[ 2 ].color = '#abcdef'; v3.ph.shield.diameter = 0.17; v3.ph.cone.enabled = false;
v3.mount = { type: 'pendant', drop: 0.66, suspension: 'rod', canopy: 0.2, cordColor: '#ff0000' };

const v4 = structuredClone( current );
v4.version = 4; delete v4.orbs; delete v4.shade.lobes; delete v4.shade.lobeDepth;
v4.ph.enabled = true; v4.ph.sides = 6; v4.ph.list[ 1 ].diameter = 1.2; v4.ph.list[ 1 ].offset = 0.02; v4.ph.list[ 2 ].sides = 0;
v4.ph.list[ 0 ].curvature = 1.4; v4.ribs.enabled = true; v4.weave.enabled = true;

const v5 = structuredClone( current );
v5.version = 5; v5.look = 'Frosted constellation'; v5.orbs.enabled = true;
v5.orbs.branches = 3; v5.orbs.levels = 2; v5.orbs.count = 7; v5.orbs.stretch = 1.4; v5.orbs.preset = 'Frosted black'; v5.orbs.color = '#141312';

const v5patty = structuredClone( current );
v5patty.version = 5; v5patty.look = 'Pattypan'; v5patty.shade.form = 'Pattypan'; v5patty.shade.lobes = 12; v5patty.shade.lobeDepth = 0.18;

const v6 = structuredClone( current );
v6.version = 6; v6.orbs.enabled = true; v6.orbs.branches = 5; v6.orbs.levels = 1; v6.orbs.count = 5; v6.orbs.stretch = 1.2;
delete v6.mount.arms; delete v6.mount.armList;

const v7 = structuredClone( current );
v7.version = 7; v7.mount.arms = 3; v7.mount.armList[ 1 ].angle = 44; v7.mount.armList[ 1 ].bulge = 0.2;
delete v7.ph.curve; delete v7.ph.progression; delete v7.ph.legacyTaper;
v7.ph.enabled = true; v7.ph.taper = 0.64; v7.look = 'PH 5 classic';

const v8 = structuredClone( current );
v8.version = 8; v8.ph.enabled = true; v8.ph.curve = 'spiral'; v8.ph.progression = 0.8; v8.ph.legacyTaper = false;

const saucerPendant = structuredClone( current );
saucerPendant.version = 4; saucerPendant.look = 'Saucer pendant'; saucerPendant.shade.form = 'Saucer';

const blackLook = structuredClone( current );
blackLook.version = 5; blackLook.look = 'Black orb constellation'; blackLook.orbs.enabled = true;
blackLook.orbs.preset = 'Frosted black'; blackLook.orbs.color = '#141312';

async function load( saved ) {

	await page.evaluate( s => localStorage.setItem( 'lucitela.design.v1', JSON.stringify( s ) ), saved );
	await page.reload();
	await page.waitForFunction( () => window.lucitela );
	await page.waitForTimeout( 500 );
	return page.evaluate( () => JSON.parse( JSON.stringify( window.lucitela.state ) ) );

}

const checks = [];
const ok = ( name, cond ) => checks.push( `${ cond ? 'PASS' : 'FAIL' } ${ name }` );

let s = await load( v1 );
ok( 'v1 keeps shade height / material colour', s.shade.height === 0.41 && s.material.color === '#123456' );
ok( 'v1 keeps bulb 1 settings, list padded', s.bulbs.list[ 0 ].lumens === 640 && s.bulbs.list.length === 6 );
ok( 'v1 gets ribs/weave off, skin on, tone mapping', ! s.ribs.enabled && ! s.weave.enabled && s.shade.skin === true && s.render.toneMapping === 'Neutral' );
ok( 'v1 gets PH off, floor mount', ! s.ph.enabled && s.ph.list.length === 5 && s.mount.type === 'floor' );

s = await load( v2 );
ok( 'v2 keeps ribs and floor height', s.ribs.enabled && s.ribs.count === 30 && s.shade.mount === 1.1 );
ok( 'v2 gets PH off, floor mount, shield/cone defaults', ! s.ph.enabled && s.mount.type === 'floor' && s.ph.shield.diameter === 0.13 && s.ph.cone.enabled );

s = await load( v3 );
ok( 'v3 round-trips PH tiers, per-tier finish, shield, cone', s.ph.enabled && s.ph.tiers === 4 && s.ph.list[ 2 ].color === '#abcdef' && s.ph.shield.diameter === 0.17 && ! s.ph.cone.enabled );
ok( 'v3 round-trips mount', s.mount.type === v3.mount.type && s.mount.drop === v3.mount.drop && s.mount.suspension === v3.mount.suspension && s.mount.canopy === v3.mount.canopy && s.mount.cordColor === v3.mount.cordColor );
ok( 'v3 mount without arms loads as a single arm', s.mount.arms === 1 );
ok( 'v3 gets round tiers without shape overrides', s.ph.sides === 0 && s.ph.list.every( t => t.diameter === 1 && t.depth === 1 && t.curvature === 1 && t.sides === - 1 && t.offset === 0 ) );
ok( 'v3 is upgraded to the current version', s.version === current.version );
const exported = await page.evaluate( () => JSON.stringify( window.lucitela.state ) );
ok( 'export after reload equals the imported design', JSON.stringify( JSON.parse( exported ) ) === JSON.stringify( s ) );

s = await load( v4 );
ok( 'v4 round-trips facets and per-tier overrides', s.ph.sides === 6 && s.ph.list[ 1 ].diameter === 1.2 && s.ph.list[ 1 ].offset === 0.02 && s.ph.list[ 2 ].sides === 0 && s.ph.list[ 0 ].curvature === 1.4 );
ok( 'v4 keeps ribs and weave on a PH lamp', s.ribs.enabled && s.weave.enabled && s.ph.enabled );
ok( 'v4 gets pattypan lobes off and constellation off', s.shade.lobes === 0 && s.shade.lobeDepth === 0 && ! s.orbs.enabled );
ok( 'v4 PH lamp builds rib and weave geometry', await page.evaluate( () => {

	const { lamp } = window.lucitela;
	return lamp.ribsMesh.visible && lamp.weaveMesh.visible && lamp.ribsMesh.geometry.attributes.position.count > 0 && lamp.weaveMesh.geometry.attributes.position.count > 0;

} ) );

const partial = structuredClone( v3 );
delete partial.ph.shield.depth; delete partial.ph.list;
s = await load( partial );
ok( 'partial nested sections fill in defaults', s.ph.shield.depth === 0.03 && s.ph.shield.diameter === 0.17 && s.ph.list.length === 5 );

s = await load( v5patty );
ok( 'v5 round-trips pattypan bumps', s.shade.lobes === 12 && s.shade.lobeDepth === 0.18 && s.shade.form === 'Pattypan' );

s = await load( v5 );
ok( 'v5 constellation keeps stretch and remaps black orbs to dark frost', s.orbs.enabled && s.orbs.stretch === 1.4 && s.orbs.color === '#3a3834' && s.orbs.preset === 'Frosted' );
ok( 'v5 constellation count matches every branch end', s.orbs.branches === 3 && s.orbs.levels === 2 && s.orbs.count === 6 );
ok( 'v5 constellation builds orb geometry', await page.evaluate( () => window.lucitela.lamp.orbGroup.visible ) );
ok( 'v5 constellation lights one orb per tip', await page.evaluate( async () => {

	const { constellationLayout } = await import( '/src/orbs.js' );
	const layout = constellationLayout( window.lucitela.state.orbs );
	return layout.tips.length === layout.orbs.length && layout.orbs.length === window.lucitela.state.orbs.count;

} ) );

s = await load( v6 );
ok( 'v6 round-trips a single-level constellation', s.orbs.enabled && s.orbs.branches === 5 && s.orbs.levels === 1 && s.orbs.count === 5 && s.orbs.stretch === 1.2 );
ok( 'v6 mount without arms loads as a single arm', s.mount.arms === 1 );

s = await load( v7 );
ok( 'v7 round-trips three arms with angle and bulge', s.mount.arms === 3 && s.mount.armList[ 1 ].angle === 44 && s.mount.armList[ 1 ].bulge === 0.2 );
ok( 'v7 PH keeps the power curve and geometric taper', s.ph.curve === 'power' && s.ph.legacyTaper === true && s.ph.taper === 0.64 );

s = await load( v8 );
ok( 'v8 round-trips spiral curve and tier progression', s.ph.curve === 'spiral' && s.ph.progression === 0.8 && s.ph.legacyTaper === false );

s = await load( saucerPendant );
ok( 'saved Saucer pendant remaps to Nelson saucer', s.look === 'Nelson saucer' && s.shade.form === 'Saucer' );

s = await load( blackLook );
ok( 'saved Black orb constellation loads as dark frosted', s.look === 'Frosted constellation' && s.orbs.color === '#3a3834' && s.orbs.preset === 'Frosted' );

await page.evaluate( () => localStorage.clear() );
console.log( checks.join( '\n' ) );
console.log( errors.length ? 'ERRORS:\n' + errors.join( '\n' ) : 'no page errors' );
await browser.close();
if ( errors.length || checks.some( c => c.startsWith( 'FAIL' ) ) ) process.exit( 1 );
