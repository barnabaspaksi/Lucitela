import { BufferGeometry, Float32BufferAttribute, Vector3 } from 'three';

// PH-style layered reflector lamps: concentric, downward-curving tiers that hide the bulb
// from normal viewing angles and send its light out via their (usually white) undersides.

export const MAX_TIERS = 5;
const CLEARANCE = 0.012;
const TOP_HOLE = 0.022;
const SHIELD_HOLE = 0.013;

export function tierCount( ph ) {

	return Math.min( MAX_TIERS, Math.max( 1, Math.round( ph.tiers ) ) );

}

// Facet count of tier i: its own override, or the lamp-wide setting (0 = round).
export function tierSides( ph, i ) {

	const own = ph.list[ i ]?.sides ?? - 1;
	return own >= 0 ? own : ph.sides ?? 0;

}

// Radius multiplier of a polygonal outline with corners at θ = k·2π/sides (1 when round).
export function facetFactor( sides, theta ) {

	if ( sides < 3 ) return 1;
	const seg = Math.PI * 2 / sides;
	const local = ( ( theta % seg ) + seg ) % seg;
	return Math.cos( Math.PI / sides ) / Math.cos( local - Math.PI / sides );

}

// Tier profile: from the inner edge (s = 0, top) out to the rim (s = 1, bottom).
// Power law: y drops as s^curvature, so curvature > 1 gives a dome that steepens towards the rim.
// Logarithmic spiral: the meridian is a log spiral centred on the bulb, so every ray from the
// bulb meets the shade at the same angle of incidence.
export function tierY( tier, r ) {

	const rr = Math.min( Math.max( r, tier.rIn ), tier.rRim );
	if ( tier.curve === 'spiral' && tier.spiral ) return spiralY( tier, rr );
	const s = ( rr - tier.rIn ) / ( tier.rRim - tier.rIn );
	return tier.yTop - tier.depth * Math.pow( s, tier.curvature );

}

function polar( r, y, bulbY ) {

	const dy = y - bulbY;
	return { rho: Math.hypot( r, dy ), phi: Math.atan2( dy, Math.max( r, 1e-6 ) ) };

}

// Fit the unique log spiral through the tier's inner edge and rim, centred on the bulb.
export function fitSpiral( tier, bulbY ) {

	const inner = polar( tier.rIn, tier.yTop, bulbY );
	const rim = polar( tier.rRim, tier.yRim, bulbY );
	const dPhi = rim.phi - inner.phi;
	const k = Math.abs( dPhi ) < 1e-5 ? 0 : Math.log( Math.max( rim.rho, 1e-6 ) / Math.max( inner.rho, 1e-6 ) ) / dPhi;
	tier.curve = 'spiral';
	tier.spiral = { bulbY, rho0: inner.rho, phi0: inner.phi, phi1: rim.phi, k };
	return tier;

}

function spiralRadius( spiral, phi ) {

	return spiral.rho0 * Math.exp( spiral.k * ( phi - spiral.phi0 ) ) * Math.cos( phi );

}

function spiralY( tier, r ) {

	const sp = tier.spiral;
	let lo = Math.min( sp.phi0, sp.phi1 ), hi = Math.max( sp.phi0, sp.phi1 );
	const rLo = spiralRadius( sp, lo ), rHi = spiralRadius( sp, hi );
	const increasing = rHi >= rLo;
	for ( let i = 0; i < 28; i ++ ) {

		const mid = ( lo + hi ) / 2;
		const rm = spiralRadius( sp, mid );
		if ( ( rm < r ) === increasing ) lo = mid;
		else hi = mid;

	}

	const phi = ( lo + hi ) / 2;
	const rho = sp.rho0 * Math.exp( sp.k * ( phi - sp.phi0 ) );
	return sp.bulbY + rho * Math.sin( phi );

}

// Diameter scale of tier i. New lamps use the PH series: 3 shades are 3:2:1, and 4–5 shades
// continue as 4:3:2:1 and 5:4:3:2:1. `progression` 0 keeps every tier at the top diameter;
// 1 is that series. Older saves set legacyTaper and keep the previous geometric ratio.
export function tierScale( ph, i, n = tierCount( ph ) ) {

	if ( ph.legacyTaper ) return Math.pow( ph.taper ?? 0.66, i );
	const series = ( n - i ) / n;
	const p = Math.min( 1, Math.max( 0, ph.progression ?? 1 ) );
	return 1 - p * ( 1 - series );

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
function placeTiers( ph, bulbY = null ) {

	const n = tierCount( ph );
	const R0 = ph.diameter / 2;
	const thick = ph.thickness / 1000;
	const spiral = bulbY != null;
	const tiers = [];
	for ( let i = 0; i < n; i ++ ) {

		// Per-tier overrides scale what the lamp-wide settings give this tier.
		const own = ph.list[ i ] ?? {};
		const rRim = Math.max( 0.03, R0 * tierScale( ph, i, n ) * ( own.diameter ?? 1 ) );
		const rIn = i === 0 ? Math.min( TOP_HOLE, rRim * 0.5 ) : Math.max( SHIELD_HOLE + 0.01, rRim * ph.opening );
		const depth = ph.depth * Math.pow( rRim / R0, 0.7 ) * ( own.depth ?? 1 );
		const sides = tierSides( ph, i );
		const tier = { rIn, rRim, depth, curvature: ph.curvature * ( own.curvature ?? 1 ), sides, yTop: 0, curve: spiral ? 'spiral' : 'power' };
		if ( i === 0 ) {

			tier.yTop = 0;

		} else {

			// Rims step down by `spacing`; then push the tier lower if it would touch the one above.
			// A faceted tier above dips lowest mid-facet, where its outline is pulled in.
			const above = tiers[ i - 1 ];
			tier.yTop = above.yTop - above.depth - ph.spacing - ( own.offset ?? 0 ) + depth;
			tier.yRim = tier.yTop - depth;
			if ( spiral ) fitSpiral( tier, bulbY );
			let shift = 0;
			const inset = facetFactor( above.sides, Math.PI / Math.max( above.sides, 1 ) );
			const r1 = Math.min( above.rRim * inset, rRim );
			for ( let k = 0; k <= 24; k ++ ) {

				const r = rIn + ( r1 - rIn ) * k / 24;
				if ( r < above.rIn * inset ) continue;
				const gap = ( tierY( above, r / inset ) - thick ) - ( tierY( tier, r ) + thick );
				shift = Math.max( shift, CLEARANCE - gap );

			}

			tier.yTop -= shift;

		}

		tier.yRim = tier.yTop - depth;
		if ( spiral ) fitSpiral( tier, bulbY );
		tiers.push( tier );

	}

	return tiers;

}

export function phLayout( ph, bulbs, pole = false ) {

	const n = tierCount( ph );
	const thick = ph.thickness / 1000;
	const spiral = ph.curve === 'spiral';
	let tiers = placeTiers( ph );
	if ( spiral ) {

		// The spiral is centred on the bulb, and clearance depends on the curve, so refit
		// until the stack and the bulb height settle.
		for ( let iter = 0; iter < 5; iter ++ ) {

			const top = tiers[ 0 ].yTop, bottom = tiers[ n - 1 ].yRim;
			tiers = placeTiers( ph, bottom + ( top - bottom ) * bulbs.height );

		}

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
		if ( t.spiral ) t.spiral.bulbY += shift;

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
// a bowl's inside) plus both edge bands; group 1 is the opposite face. With `sides` >= 3
// the outline is a polygon: each facet is its own strip so the facets shade flat.
export function revolveShell( profile, thickness, segments = 128, sides = 0 ) {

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

	// Columns around the axis, grouped into strips that are triangulated separately.
	// Each column has its angle, radius factor, and the direction and radial scale its
	// normals use (a facet's normal points at its centre; radial scaling by k turns a
	// meridian normal (nr, ny) into (nr, ny·k)).
	const strips = [];
	if ( sides >= 3 ) {

		const seg = Math.PI * 2 / sides, k = Math.max( 1, Math.ceil( segments / sides ) ), cosA = Math.cos( Math.PI / sides );
		for ( let f = 0; f < sides; f ++ ) {

			const mid = ( f + 0.5 ) * seg;
			strips.push( Array.from( { length: k + 1 }, ( _, j ) => {

				const th = ( f + j / k ) * seg;
				return { th, factor: facetFactor( sides, th ), dir: mid, scale: cosA, u: th / ( Math.PI * 2 ) };

			} ) );

		}

	} else {

		strips.push( Array.from( { length: segments + 1 }, ( _, j ) => {

			const th = ( j / segments ) * Math.PI * 2;
			return { th, factor: 1, dir: th, scale: 1, u: j / segments };

		} ) );

	}

	const columns = strips.flat();
	const row = columns.length;
	const pos = [], nor = [], uv = [], idx = [];
	// Grid of revolved rings. With rings ordered along `dir`, (a, c, b) faces along
	// rotate(dir, +90°); `flip` faces the other way.
	const grid = ( rings, normals, flip ) => {

		const start = pos.length / 3;
		rings.forEach( ( [ r, y ], i ) => {

			const [ nr, ny ] = normals[ i ];
			for ( const col of columns ) {

				const rr = r * col.factor;
				const sy = ny * col.scale, l = Math.hypot( nr, sy ) || 1;
				pos.push( Math.cos( col.th ) * rr, y, Math.sin( col.th ) * rr );
				nor.push( Math.cos( col.dir ) * nr / l, sy / l, Math.sin( col.dir ) * nr / l );
				uv.push( col.u, i / ( rings.length - 1 ) );

			}

		} );
		for ( let i = 0; i < rings.length - 1; i ++ ) {

			let c0 = 0;
			for ( const strip of strips ) {

				for ( let j = 0; j < strip.length - 1; j ++ ) {

					const a = start + i * row + c0 + j, b = a + row, c = a + 1, d = b + 1;
					if ( flip ) idx.push( a, b, c, c, b, d );
					else idx.push( a, c, b, c, d, b );

				}

				c0 += strip.length;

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

// A tier's top face as a surface for ribs and weaves: t runs from the rim (0) up to the
// inner edge (1), matching a shade's bottom-to-top t; the outward normal is the top side.
export function tierSurface( tier, thickness ) {

	const span = tier.rRim - tier.rIn;
	let length = 0;
	const prof = tierProfile( tier, 32 );
	for ( let i = 1; i < prof.length; i ++ ) length += Math.hypot( prof[ i ].r - prof[ i - 1 ].r, prof[ i ].y - prof[ i - 1 ].y );
	return {
		thickness,
		length,
		meanRadius: ( tier.rRim + tier.rIn ) / 2,
		ringSegments: tier.sides >= 3 ? tier.sides * 24 : 160,
		point( t, theta, target = new Vector3() ) {

			const r = tier.rRim - span * t;
			const rr = r * facetFactor( tier.sides, theta );
			return target.set( Math.cos( theta ) * rr, tierY( tier, r ), Math.sin( theta ) * rr );

		},
	};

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

// Live glare readout. Coverage comes from phCoverage. Eye level is a band of rays leaving
// the bulb from 25° below the horizontal to 10° above it, the directions that reach a
// standing or seated viewer beside the lamp.
export function phGlare( layout ) {

	const coverage = phCoverage( layout );
	const elev = ( r, y ) => Math.atan2( y - layout.bulbY, r );
	const bands = [];
	const band = ( a0, a1 ) => bands.push( [ Math.min( a0, a1 ), Math.max( a0, a1 ) ] );
	for ( const t of layout.tiers ) band( elev( t.rIn, t.yTop ), elev( t.rRim, t.yRim ) );
	if ( layout.shield ) band( - Math.PI / 2, elev( layout.shield.rRim, layout.shield.yRim ) );
	if ( layout.cone ) band( elev( layout.cone.rIn, layout.cone.yTop ), elev( layout.cone.rRim, layout.cone.yRim ) );
	band( elev( layout.tiers[ 0 ].rIn, layout.tiers[ 0 ].yTop ), Math.PI / 2 );
	const covered = a => bands.some( ( [ lo, hi ] ) => a >= lo - 1e-4 && a <= hi + 1e-4 );
	let shielded = true;
	for ( let deg = - 25; deg <= 10; deg += 1 ) {

		if ( ! covered( deg * Math.PI / 180 ) ) shielded = false;

	}

	const pct = Math.round( coverage * 100 );
	return {
		coverage, shielded,
		text: shielded ? `shielded · ${ pct }% covered` : `bulb visible · ${ pct }% covered`,
	};

}
