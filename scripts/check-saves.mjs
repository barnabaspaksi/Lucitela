// Saved-design compatibility check: node scripts/check-saves.mjs [url]
// Loads hand-made v1–v4 saves and a v5 round trip through localStorage and checks that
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
v5.version = 5; v5.look = 'Pattypan'; v5.shade.form = 'Pattypan'; v5.shade.lobes = 12; v5.shade.lobeDepth = 0.18;
v5.orbs.enabled = true; v5.orbs.count = 7; v5.orbs.stretch = 1.4; v5.orbs.preset = 'Frosted black';

const saucerPendant = structuredClone( current );
saucerPendant.version = 4; saucerPendant.look = 'Saucer pendant'; saucerPendant.shade.form = 'Saucer';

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
ok( 'v3 round-trips mount', JSON.stringify( s.mount ) === JSON.stringify( v3.mount ) );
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

s = await load( v5 );
ok( 'v5 round-trips pattypan bumps and constellation', s.shade.lobes === 12 && s.shade.lobeDepth === 0.18 && s.orbs.enabled && s.orbs.count === 7 && s.orbs.stretch === 1.4 && s.orbs.preset === 'Frosted black' );
ok( 'v5 constellation builds orb geometry', await page.evaluate( () => window.lucitela.lamp.orbGroup.visible ) );

s = await load( saucerPendant );
ok( 'saved Saucer pendant remaps to Nelson saucer', s.look === 'Nelson saucer' && s.shade.form === 'Saucer' );

await page.evaluate( () => localStorage.clear() );
console.log( checks.join( '\n' ) );
console.log( errors.length ? 'ERRORS:\n' + errors.join( '\n' ) : 'no page errors' );
await browser.close();
if ( errors.length || checks.some( c => c.startsWith( 'FAIL' ) ) ) process.exit( 1 );
