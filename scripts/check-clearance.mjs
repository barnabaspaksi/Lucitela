// Structure clearance check: node scripts/check-clearance.mjs
// Builds ribs, rings, weaves and spider rods over a sweep of shade profiles (every preset,
// negative to positive bulge, pleats, facets, twist) and PH tiers (facets, per-tier
// overrides), and reports any vertex that pierces the skin: structures inside must stay
// behind the wall's inner face, structures outside in front of its outer face.
import { buildRibsGeometry, buildWeaveGeometry, buildTubesGeometry, shadeSurface, spiderPath } from '../src/structure.js';
import { phLayout, tierSurface } from '../src/ph.js';
import { FORM_PRESETS, defaultPH, LOOKS } from '../src/presets.js';
import { Vector3 } from 'three';

// Signed distance from (r, y) to a surface's outer face in the meridian at θ
// (positive = on the side its outward normal points to).
function signedDistance( surf, theta, r, y, samples = 400 ) {

	const p = new Vector3();
	const curve = [];
	for ( let i = 0; i <= samples; i ++ ) {

		surf.point( i / samples, theta, p );
		curve.push( [ Math.hypot( p.x, p.z ), p.y ] );

	}

	let best = Infinity, sign = 1;
	for ( let i = 0; i < samples; i ++ ) {

		const [ r0, y0 ] = curve[ i ], [ r1, y1 ] = curve[ i + 1 ];
		const dr = r1 - r0, dy = y1 - y0, l2 = dr * dr + dy * dy || 1e-12;
		const u = Math.min( 1, Math.max( 0, ( ( r - r0 ) * dr + ( y - y0 ) * dy ) / l2 ) );
		const cr = r0 + u * dr, cy = y0 + u * dy;
		const d = Math.hypot( r - cr, y - cy );
		if ( d < best ) {

			best = d;
			// Outward normal of a curve running bottom → top (or rim → inner edge): (dy, −dr).
			sign = ( r - cr ) * dy - ( y - cy ) * dr >= 0 ? 1 : - 1;

		}

	}

	return sign * best;

}

// Vertices of `geometry` that pierce `surfaces`: for each vertex the nearest surface decides.
function piercing( geometry, surfaces, placement, stride = 2 ) {

	const pos = geometry.attributes.position;
	let bad = 0, worst = 0;
	for ( let i = 0; i < pos.count; i += stride ) {

		const x = pos.getX( i ), y = pos.getY( i ), z = pos.getZ( i );
		const theta = Math.atan2( z, x ), r = Math.hypot( x, z );
		let sd = Infinity;
		for ( const surf of surfaces ) {

			const d = signedDistance( surf, theta, r, y );
			if ( Math.abs( d ) < Math.abs( sd ) ) sd = d;

		}

		// Ends of meridional ribs and rims sit at the skin's open edges: only judge points that
		// face the wall (within its span), not ones past an edge.
		const thick = surfaces[ 0 ].thickness;
		const v = placement === 'outside' ? - sd : sd + thick;
		if ( Math.abs( sd ) < 0.05 && v > 1e-5 && withinSpan( surfaces, theta, r, y ) ) {

			bad ++;
			worst = Math.max( worst, v );

		}

	}

	return { bad, worst: +( worst * 1000 ).toFixed( 2 ) };

}

// Whether the point lies between the two edges of the nearest surface along its meridian.
function withinSpan( surfaces, theta, r, y ) {

	const p = new Vector3();
	for ( const surf of surfaces ) {

		const ends = [ 0.002, 0.998 ].map( t => {

			surf.point( t, theta, p );
			return [ Math.hypot( p.x, p.z ), p.y ];

		} );
		const [ [ r0, y0 ], [ r1, y1 ] ] = ends;
		const dr = r1 - r0, dy = y1 - y0;
		const u = ( ( r - r0 ) * dr + ( y - y0 ) * dy ) / ( dr * dr + dy * dy );
		if ( u > 0 && u < 1 ) return true;

	}

	return false;

}

const ribs = placement => ( { count: 16, width: 3, depth: 3, twist: 0, rings: 6, ringWidth: 2.5, rims: false, placement } );
const weave = { strands: 16, angle: 45, width: 12, thickness: 2.2, crossing: 2.6, rims: false };
const failures = [];
const report = ( name, res ) => {

	const line = `${ res.bad ? 'FAIL' : 'PASS' } ${ name.padEnd( 44 ) } ${ res.bad } vertices, worst ${ res.worst } mm`;
	if ( res.bad ) failures.push( line );
	console.log( line );

};

const shapes = {
	...FORM_PRESETS,
	'Faceted pleats': { ...FORM_PRESETS.Hexagon, pleats: 24, pleatDepth: 0.04, curve: 1.7 },
	'Concave tulip': { ...FORM_PRESETS.Tulip, curve: 0.6 },
};
for ( const [ form, preset ] of Object.entries( shapes ) ) {

	for ( const bulge of [ - 0.1, - 0.05, 0, 0.1 ] ) {

		const shade = { ...preset, bulge, thickness: 1.5, skin: true };
		const surfaces = [ shadeSurface( shade ) ];
		const name = `${ form } bulge ${ bulge }`;
		report( `${ name } ribs inside`, piercing( buildRibsGeometry( surfaces, ribs( 'inside' ), true ), surfaces, 'inside' ) );
		report( `${ name } ribs outside`, piercing( buildRibsGeometry( surfaces, { ...ribs( 'outside' ), twist: 140 }, true ), surfaces, 'outside' ) );
		report( `${ name } weave`, piercing( buildWeaveGeometry( surfaces, weave, true ), surfaces, 'outside', 3 ) );
		// Floor lamps hold the hub below the bulb, pendants above it.
		for ( const [ mount, dy ] of [ [ 'floor', - 0.07 ], [ 'pendant', 0.07 ] ] ) {

			const hubY = shade.height * 0.45 + dy;
			const rods = buildTubesGeometry( [ 0.3, 2.4, 4.4 ].map( a => ( { points: spiderPath( shade, hubY, a, 0.0035 ), side: new Vector3( - Math.sin( a ), 0, Math.cos( a ) ) } ) ), 0.0035 );
			report( `${ name } spider (${ mount })`, piercing( rods, surfaces, 'inside' ) );

		}

	}

}

// PH tiers: presets plus facets and per-tier overrides.
const phCases = {
	'PH 5 classic': LOOKS[ 'PH 5 classic' ].ph,
	'PH copper 4-tier': LOOKS[ 'PH copper 4-tier' ].ph,
	'PH faceted, overrides': { ...defaultPH(), tiers: 4, sides: 6, list: defaultPH().list.map( ( t, i ) => ( { ...t, diameter: [ 1, 1.15, 0.9, 1.1, 1 ][ i ], sides: i === 2 ? 0 : - 1, curvature: i === 1 ? 1.5 : 1, offset: i === 3 ? 0.02 : 0 } ) ) },
};
for ( const curve of [ 'spiral', 'power' ] ) {

	for ( const [ name, ph ] of Object.entries( phCases ) ) {

		const layout = phLayout( { ...defaultPH(), ...ph, curve, progression: 1, legacyTaper: false }, { height: 0.42, size: 0.03 }, false );
		const surfaces = layout.tiers.map( t => tierSurface( t, ( ph.thickness ?? 1.2 ) / 1000 ) );
		const label = `${ name } ${ curve }`;
		report( `${ label } ribs under tiers`, piercing( buildRibsGeometry( surfaces, ribs( 'inside' ), true ), surfaces, 'inside' ) );
		report( `${ label } ribs on tiers`, piercing( buildRibsGeometry( surfaces, ribs( 'outside' ), true ), surfaces, 'outside' ) );
		report( `${ label } weave`, piercing( buildWeaveGeometry( surfaces, weave, true ), surfaces, 'outside', 3 ) );

	}

}

console.log( failures.length ? `\n${ failures.length } failing` : '\nall clear' );
if ( failures.length ) process.exit( 1 );
