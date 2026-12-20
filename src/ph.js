import { BufferGeometry, Float32BufferAttribute } from 'three';

// PH-style layered reflector lamps: concentric, downward-curving tiers that hide the bulb
// from normal viewing angles and send its light out via their (usually white) undersides.

export const MAX_TIERS = 5;
const CLEARANCE = 0.012;
const TOP_HOLE = 0.022;
const SHIELD_HOLE = 0.013;

export function tierCount( ph ) {

	return Math.min( MAX_TIERS, Math.max( 1, Math.round( ph.tiers ) ) );

}

// Tier profile: from the inner edge (s = 0, top) out to the rim (s = 1, bottom).
// y drops as s^curvature, so curvature > 1 gives the PH dome that steepens towards the rim.
function tierY( tier, r ) {

	const s = Math.min( Math.max( ( r - tier.rIn ) / ( tier.rRim - tier.rIn ), 0 ), 1 );
	return tier.yTop - tier.depth * Math.pow( s, tier.curvature );

}

export function tierProfile( tier, steps = 48 ) {

	const out = [];
	for ( let i = 0; i <= steps; i ++ ) {

		// Denser sampling near the rim, where the profile bends most.
		const s = 1 - Math.pow( 1 - i / steps, 1.6 );
		const r = tier.rIn + ( tier.rRim - tier.rIn ) * s;
		out.push( { r, y: tierY( tier, r ) } );

	}

	return out;

}

// Tier stack, glare shield, reflector cone and bulb height in body-local coordinates,
// shifted so the lowest point sits at y = 0. Floor lamps need a hole in the shield bowl
// for the stand's pole; pendants get a closed bowl.
export function phLayout( ph, bulbs, pole = false ) {

	const n = tierCount( ph );
	const R0 = ph.diameter / 2;
	const thick = ph.thickness / 1000;
	const tiers = [];
	for ( let i = 0; i < n; i ++ ) {

		const rRim = R0 * Math.pow( ph.taper, i );
		const rIn = i === 0 ? Math.min( TOP_HOLE, rRim * 0.5 ) : Math.max( SHIELD_HOLE + 0.01, rRim * ph.opening );
		const depth = ph.depth * Math.pow( rRim / R0, 0.7 );
		const tier = { rIn, rRim, depth, curvature: ph.curvature, yTop: 0 };
		if ( i === 0 ) {

			tier.yTop = 0;

		} else {

			// Rims step down by `spacing`; then push the tier lower if it would touch the one above.
			const above = tiers[ i - 1 ];
			tier.yTop = above.yTop - above.depth - ph.spacing + depth;
			let shift = 0;
			const r1 = Math.min( above.rRim, rRim );
			for ( let k = 0; k <= 24; k ++ ) {

				const r = rIn + ( r1 - rIn ) * k / 24;
				if ( r < above.rIn ) continue;
				const gap = ( tierY( above, r ) - thick ) - ( tierY( tier, r ) + thick );
				shift = Math.max( shift, CLEARANCE - gap );

			}

			tier.yTop -= shift;

		}

		tier.yRim = tier.yTop - depth;
		tiers.push( tier );

	}

	const top = tiers[ 0 ].yTop, bottom = tiers[ n - 1 ].yRim;
	const bulbY = bottom + ( top - bottom ) * bulbs.height;

	let shield = null;
	if ( ph.shield.enabled ) {

		const rRim = ph.shield.diameter / 2;
		const yRim = bulbY - bulbs.size - ph.shield.offset;
		shield = { rIn: pole ? SHIELD_HOLE : 0, rRim, yRim, depth: ph.shield.depth };

	}

	let cone = null;
	if ( ph.cone.enabled ) {

		const rTop = TOP_HOLE * 0.9;
		cone = { rIn: rTop, rRim: Math.max( rTop + 0.01, ph.cone.diameter / 2 ), yTop: top - thick, depth: ph.cone.height, curvature: 1 };
		cone.yRim = cone.yTop - cone.depth;

	}

	let min = bottom;
	if ( shield ) min = Math.min( min, shield.yRim - shield.depth - thick );
	const shift = - min;
	for ( const t of tiers ) {

		t.yTop += shift;
		t.yRim += shift;

	}

	if ( shield ) shield.yRim += shift;
	if ( cone ) {

		cone.yTop += shift;
		cone.yRim += shift;

	}

	return { tiers, shield, cone, bulbY: bulbY + shift, top: top + shift, height: top + shift };

}

export function shieldProfile( shield, steps = 24 ) {

	// Shallow bowl, concave towards the bulb: from the centre hole out to the rim.
	const out = [];
	for ( let i = 0; i <= steps; i ++ ) {

		const s = i / steps;
		const r = shield.rIn + ( shield.rRim - shield.rIn ) * s;
		out.push( { r, y: shield.yRim - shield.depth * ( 1 - s * s ) } );

	}

	return out;

}

// Revolves a profile [{ r, y }] into a shell of the given thickness, offset along the
// profile normal. Material group 0 is the side the profile normal points to (a tier's top,
// a bowl's inside) plus both edge bands; group 1 is the opposite face.
export function revolveShell( profile, thickness, segments = 128 ) {

	const m = profile.length;
	const nrm = [], tan = [];
	for ( let i = 0; i < m; i ++ ) {

		const a = profile[ Math.max( i - 1, 0 ) ], b = profile[ Math.min( i + 1, m - 1 ) ];
		const dr = b.r - a.r, dy = b.y - a.y, l = Math.hypot( dr, dy );
		tan.push( [ dr / l, dy / l ] );
		nrm.push( [ - dy / l, dr / l ] );

	}

	const sideA = profile.map( p => [ p.r, p.y ] );
	const sideB = profile.map( ( p, i ) => [ p.r - thickness * nrm[ i ][ 0 ], p.y - thickness * nrm[ i ][ 1 ] ] );

	const pos = [], nor = [], uv = [], idx = [];
	const row = segments + 1;
	// Grid of revolved rings. With rings ordered along `dir`, (a, c, b) faces along
	// rotate(dir, +90°); `flip` faces the other way.
	const grid = ( rings, normals, flip ) => {

		const start = pos.length / 3;
		rings.forEach( ( [ r, y ], i ) => {

			const [ nr, ny ] = normals[ i ];
			for ( let j = 0; j <= segments; j ++ ) {

				const th = ( j / segments ) * Math.PI * 2, c = Math.cos( th ), s = Math.sin( th );
				pos.push( c * r, y, s * r );
				nor.push( c * nr, ny, s * nr );
				uv.push( j / segments, i / ( rings.length - 1 ) );

			}

		} );
		for ( let i = 0; i < rings.length - 1; i ++ ) {

			for ( let j = 0; j < segments; j ++ ) {

				const a = start + i * row + j, b = a + row, c = a + 1, d = b + 1;
				if ( flip ) idx.push( a, b, c, c, b, d );
				else idx.push( a, c, b, c, d, b );

			}

		}

	};

	grid( sideA, nrm, false );
	const neg = v => [ - v[ 0 ], - v[ 1 ] ];
	// Edge bands run from side A to side B, i.e. along −normal; (a, c, b) then faces +tangent.
	grid( [ sideA[ 0 ], sideB[ 0 ] ], [ neg( tan[ 0 ] ), neg( tan[ 0 ] ) ], true );
	grid( [ sideA[ m - 1 ], sideB[ m - 1 ] ], [ tan[ m - 1 ], tan[ m - 1 ] ], false );
	const groupA = idx.length;
	grid( sideB, nrm.map( neg ), true );

	const g = new BufferGeometry();
	g.setAttribute( 'position', new Float32BufferAttribute( pos, 3 ) );
	g.setAttribute( 'normal', new Float32BufferAttribute( nor, 3 ) );
	g.setAttribute( 'uv', new Float32BufferAttribute( uv, 2 ) );
	g.setIndex( idx );
	g.addGroup( 0, groupA, 0 );
	g.addGroup( groupA, idx.length - groupA, 1 );
	return g;

}

// Share of the bulb's sphere of directions that hits a tier, shield or cone
// (preview light-budget estimate; tiers are treated as non-overlapping bands).
export function phCoverage( layout, bulbPos = { r: 0, y: layout.bulbY } ) {

	const elev = ( r, y ) => Math.atan2( y - bulbPos.y, r );
	const bands = [];
	const band = ( a0, a1 ) => bands.push( [ Math.min( a0, a1 ), Math.max( a0, a1 ) ] );
	for ( const t of layout.tiers ) band( elev( t.rIn, t.yTop ), elev( t.rRim, t.yRim ) );
	if ( layout.shield ) band( - Math.PI / 2, elev( layout.shield.rRim, layout.shield.yRim ) );
	if ( layout.cone ) band( elev( layout.cone.rIn, layout.cone.yTop ), elev( layout.cone.rRim, layout.cone.yRim ) );
	// The top tier closes the top.
	band( elev( layout.tiers[ 0 ].rIn, layout.tiers[ 0 ].yTop ), Math.PI / 2 );
	bands.sort( ( a, b ) => a[ 0 ] - b[ 0 ] );
	let covered = 0, lo = - Infinity, hi = - Infinity;
	const solid = ( a, b ) => ( Math.sin( b ) - Math.sin( a ) ) / 2;
	for ( const [ a, b ] of bands ) {

		if ( a > hi ) {

			if ( hi > lo ) covered += solid( lo, hi );
			lo = a; hi = b;

		} else hi = Math.max( hi, b );

	}

	if ( hi > lo ) covered += solid( lo, hi );
	return Math.min( 1, covered );

}
