import { BufferGeometry, Float32BufferAttribute, Vector3 } from 'three';
import { shadeSurfaceRadius as surfaceRadius, shadeMeanRadius, profileNormal } from './shade.js';

export { surfaceRadius };

// A surface the structures are swept over: point( t, θ ) on its outer face, with t from the
// bottom (or a tier's rim) at 0 to the top at 1, plus the wall thickness, the meridian
// length, the mean radius and how finely to sample a ring.
function pleatSection( shade ) {

	const smooth = { ...shade, pleatDepth: 0, lobeDepth: 0 };
	return {
		height: shade.height,
		radius: ( t, theta ) => surfaceRadius( shade, t, theta ),
		smoothRadius: ( t, theta ) => surfaceRadius( smooth, t, theta ),
	};

}

export function shadeSurface( shade ) {

	const pleated = ( shade.pleats > 0 && shade.pleatDepth > 0 ) || ( shade.lobes > 0 && shade.lobeDepth > 0 );
	const waves = Math.max( shade.pleats || 0, shade.lobes || 0 );
	return {
		thickness: shade.thickness / 1000,
		length: shade.height,
		meanRadius: shadeMeanRadius( shade ),
		ringSegments: shade.sides >= 3 ? shade.sides * 24 : Math.max( 160, waves * 8 ),
		point( t, theta, target = new Vector3() ) {

			const r = surfaceRadius( shade, t, theta );
			return target.set( Math.cos( theta ) * r, t * shade.height, Math.sin( theta ) * r );

		},
		// Pleats make the cross-section concave in places (see clearSection); structures are
		// placed from the unpleated surface and then pushed clear of the pleats.
		section: pleated ? pleatSection( shade ) : null,
		smooth: pleated ? shadeSurface( { ...shade, pleatDepth: 0, lobeDepth: 0 } ) : null,
	};

}

const _a = new Vector3(), _b = new Vector3(), _pt = new Vector3(), _pq = new Vector3(), _n = new Vector3();
const _c = new Vector3(), _d = new Vector3();

// Point on the skin, offset along the true surface normal so a structure keeps its
// clearance from the skin wherever the profile turns towards horizontal. A structure
// `reach` wide either side of its centre line also clears whatever the skin does under
// its footprint (pleat grooves, facet corners, a waisted profile).
function surfacePoint( surf, t, theta, offset, target = new Vector3(), reach = 0 ) {

	surf.point( t, theta, target );
	if ( ! offset ) return target;
	surfaceNormal( surf, t, theta, _n );
	const side = Math.sign( offset );
	const extra = reach > 0 ? footprintRise( surf, t, theta, target, _n, reach, side ) : 0;
	return target.addScaledVector( _n, offset + side * extra );

}

// Furthest the skin within `reach` of a point rises above its tangent plane on `side`
// (+1 outside, −1 inside); a flat structure resting on that side must clear it.
function footprintRise( surf, t, theta, base, n, reach, side ) {

	const dTheta = reach / Math.max( Math.hypot( base.x, base.z ), 1e-3 ), dt = reach / surf.length;
	let worst = 0;
	for ( const f of [ 0.25, 0.5, 0.75, 1 ] ) {

		for ( const [ a, b ] of [
			[ dt, 0 ], [ - dt, 0 ], [ 0, dTheta ], [ 0, - dTheta ],
			[ dt, dTheta ], [ dt, - dTheta ], [ - dt, dTheta ], [ - dt, - dTheta ],
		] ) {

			surf.point( Math.min( Math.max( t + a * f, 0 ), 1 ), theta + b * f, _c );
			worst = Math.max( worst, _d.subVectors( _c, base ).dot( n ) * side );

		}

	}

	return worst;

}

// Where a structure's centre line goes: `offset` from the skin along its normal, `reach`
// wide either side. Pleated skins start from the unpleated surface (offsetting along a
// pleat's normal folds over in its grooves) and are then pushed clear of every pleat.
function structurePoint( surf, t, theta, offset, reach ) {

	if ( ! offset ) return surfacePoint( surf, t, theta, 0 );
	let p;
	if ( ! surf.section ) p = surfacePoint( surf, t, theta, offset, new Vector3(), reach );
	else {

		p = surfacePoint( surf.smooth, t, theta, offset, new Vector3(), reach );
		// clearSection works in the horizontal plane; where the profile slopes, a horizontal
		// gap g is only g·nr away from the skin, nr being the normal's horizontal part.
		const n = surfaceNormal( surf.smooth, t, theta );
		clearSection( surf.section, p, offset / Math.max( Math.hypot( n.x, n.z ), 0.25 ), reach, n );

	}

	return snapClearance( surf, p, offset, t, theta );

}

// Signed distance from p to the skin's meridian at p's own angle (positive = outside).
function meridianDistance( surf, p ) {

	const theta = Math.atan2( p.z, p.x ), r = Math.hypot( p.x, p.z );
	const samples = 96;
	let best = Infinity, sign = 1;
	surf.point( 0, theta, _a );
	for ( let i = 1; i <= samples; i ++ ) {

		surf.point( i / samples, theta, _b );
		const r0 = Math.hypot( _a.x, _a.z ), y0 = _a.y;
		const r1 = Math.hypot( _b.x, _b.z ), y1 = _b.y;
		const dr = r1 - r0, dy = y1 - y0, l2 = dr * dr + dy * dy || 1e-12;
		const u = Math.min( 1, Math.max( 0, ( ( r - r0 ) * dr + ( p.y - y0 ) * dy ) / l2 ) );
		const cr = r0 + u * dr, cy = y0 + u * dy;
		const d = Math.hypot( r - cr, p.y - cy );
		if ( d < best ) {

			best = d;
			sign = ( r - cr ) * dy - ( p.y - cy ) * dr >= 0 ? 1 : - 1;

		}

		_a.copy( _b );

	}

	return sign * best;

}

// Push a centre-line point along the skin normal until it sits a full |offset| away.
// Horizontal clearances and finite samples can otherwise leave it a fraction of a
// millimetre short, which is enough for the tube wall to poke through.
function snapClearance( surf, p, offset, t, theta ) {

	const n = structureNormal( surf, t, theta );
	for ( let i = 0; i < 6; i ++ ) {

		const sd = meridianDistance( surf, p );
		// Extra 0.4 mm so tube vertices that sit beside the centre line still clear a
		// neighbouring pleat ridge or facet corner.
		const need = Math.abs( offset ) + 0.0004;
		const short = offset > 0 ? need - sd : sd + need;
		if ( short <= 1e-6 ) break;
		p.addScaledVector( n, Math.sign( offset ) * short );

	}

	return p;

}

// Normal used to orient a structure's cross-section (smooth across pleats).
function structureNormal( surf, t, theta ) {

	return surfaceNormal( surf.smooth ?? surf, t, theta );

}

function surfaceNormal( surf, t, theta, target = new Vector3() ) {

	const e = 1e-4;
	surf.point( Math.min( t + e, 1 ), theta, _a );
	surf.point( Math.max( t - e, 0 ), theta, _b );
	_pt.subVectors( _a, _b );
	surf.point( t, theta + e, _a );
	surf.point( t, theta - e, _b );
	_pq.subVectors( _a, _b );
	return target.crossVectors( _pt, _pq ).normalize();

}

// Accumulates swept tubes with an elliptical cross-section into one geometry.
class TubeBuilder {

	constructor( segments = 8 ) {

		this.segments = segments;
		this.pos = [];
		this.nrm = [];
		this.skin = [];
		this.idx = [];

	}

	// samples: [{ point, normal }] where normal is the outward surface normal.
	// halfWidth lies along the surface (perpendicular to the curve), halfDepth along the normal.
	add( samples, halfWidth, halfDepth, closed = false ) {

		const { pos, nrm, skin, idx, segments } = this;
		const n = samples.length;
		const start = pos.length / 3;
		const T = new Vector3(), B = new Vector3(), N = new Vector3(), v = new Vector3(), vn = new Vector3();

		const frames = [];
		for ( let i = 0; i < n; i ++ ) {

			const prev = samples[ closed ? ( i - 1 + n ) % n : Math.max( i - 1, 0 ) ].point;
			const next = samples[ closed ? ( i + 1 ) % n : Math.min( i + 1, n - 1 ) ].point;
			T.subVectors( next, prev ).normalize();
			B.crossVectors( samples[ i ].normal, T ).normalize();
			N.crossVectors( T, B ).normalize();
			frames.push( [ T.clone(), B.clone(), N.clone() ] );
			const c = samples[ i ].point;
			for ( let s = 0; s < segments; s ++ ) {

				const phi = ( s / segments ) * Math.PI * 2;
				const cs = Math.cos( phi ), sn = Math.sin( phi );
				v.copy( c ).addScaledVector( B, cs * halfWidth ).addScaledVector( N, sn * halfDepth );
				vn.copy( B ).multiplyScalar( cs / halfWidth ).addScaledVector( N, sn / halfDepth ).normalize();
				pos.push( v.x, v.y, v.z );
				nrm.push( vn.x, vn.y, vn.z );
				skin.push( samples[ i ].normal.x, samples[ i ].normal.y, samples[ i ].normal.z );

			}

		}

		const rings = closed ? n : n - 1;
		for ( let i = 0; i < rings; i ++ ) {

			const a0 = start + i * segments, b0 = start + ( ( i + 1 ) % n ) * segments;
			for ( let s = 0; s < segments; s ++ ) {

				const s1 = ( s + 1 ) % segments;
				idx.push( a0 + s, a0 + s1, b0 + s, a0 + s1, b0 + s1, b0 + s );

			}

		}

		if ( ! closed ) {

			for ( const [ i, sign ] of [ [ 0, - 1 ], [ n - 1, 1 ] ] ) {

				const [ t ] = frames[ i ];
				const c = samples[ i ].point;
				const sn = samples[ i ].normal;
				const center = pos.length / 3;
				pos.push( c.x, c.y, c.z );
				nrm.push( t.x * sign, t.y * sign, t.z * sign );
				skin.push( sn.x, sn.y, sn.z );
				const capStart = pos.length / 3;
				for ( let s = 0; s < segments; s ++ ) {

					const o = ( start + i * segments + s ) * 3;
					pos.push( pos[ o ], pos[ o + 1 ], pos[ o + 2 ] );
					nrm.push( t.x * sign, t.y * sign, t.z * sign );
					skin.push( sn.x, sn.y, sn.z );

				}

				for ( let s = 0; s < segments; s ++ ) {

					const s1 = ( s + 1 ) % segments;
					if ( sign > 0 ) idx.push( center, capStart + s, capStart + s1 );
					else idx.push( center, capStart + s1, capStart + s );

				}

			}

		}

	}

	build() {

		const g = new BufferGeometry();
		g.setAttribute( 'position', new Float32BufferAttribute( this.pos, 3 ) );
		g.setAttribute( 'normal', new Float32BufferAttribute( this.nrm, 3 ) );
		// Outward normal of the skin the structure sits on (used by the preview rib overlay).
		g.setAttribute( 'skinNormal', new Float32BufferAttribute( this.skin, 3 ) );
		g.setIndex( this.idx );
		return g;

	}

}

function ringSamples( surf, t, offset, reach ) {

	const n = surf.ringSegments;
	const out = [];
	for ( let i = 0; i < n; i ++ ) {

		const theta = ( i / n ) * Math.PI * 2;
		out.push( { point: structurePoint( surf, t, theta, offset, reach ), normal: structureNormal( surf, t, theta ) } );

	}

	return out;

}

// Keeps a structure point at least |offset| from the skin's cross-sections, on the side
// `offset` points to, by moving it along its ray. The structure is a flat band `reach` wide
// either side, facing `normal` (default: the ray). A skin point that lies e beside the band's
// centre and a along its normal bounds the band at a ± √(d² − e'²), e' = max(0, e − reach).
// The band also spans `reach` up and down, where it follows the unpleated surface's radius.
function clearSection( section, p, offset, reach = 0, normal = null ) {

	const d = Math.abs( offset );
	const t = Math.min( Math.max( p.y / section.height, 0 ), 1 );
	const theta = Math.atan2( p.z, p.x );
	let rho = Math.hypot( p.x, p.z );
	const R0 = Math.max( section.radius( t, theta ) * 0.5, 1e-3 );
	const window = Math.min( Math.PI / 2, Math.asin( Math.min( 1, ( d + reach ) / R0 ) ) );
	const steps = 64;
	const dt = reach / section.height;
	const levels = reach > 0 ? [ - 1, - 0.5, 0, 0.5, 1 ] : [ 0 ];
	const s0 = section.smoothRadius?.( t, theta ) ?? 0;
	// Horizontal frame: ray u, band normal nb, band direction tb.
	const ux = Math.cos( theta ), uz = Math.sin( theta );
	let nx = normal ? normal.x : ux, nz = normal ? normal.z : uz;
	const nl = Math.hypot( nx, nz );
	if ( nl < 1e-6 ) {

		nx = ux; nz = uz;

	} else {

		nx /= nl; nz /= nl;

	}

	const un = Math.max( ux * nx + uz * nz, 0.3 );
	const rho0 = rho;
	for ( const f of levels ) {

		const tt = Math.min( Math.max( t + f * dt, 0 ), 1 );
		const shift = f ? section.smoothRadius( tt, theta ) - s0 : 0;
		for ( let k = - steps; k <= steps; k ++ ) {

			const delta = window * k / steps;
			const R = section.radius( tt, theta + delta );
			const qx = Math.cos( theta + delta ) * R - shift * ux, qz = Math.sin( theta + delta ) * R - shift * uz;
			const e = Math.max( 0, Math.abs( ( qx - rho0 * ux ) * - nz + ( qz - rho0 * uz ) * nx ) - reach );
			if ( e >= d ) continue;
			const h = Math.sqrt( d * d - e * e ), a = qx * nx + qz * nz;
			rho = offset < 0 ? Math.min( rho, ( a - h ) / un ) : Math.max( rho, ( a + h ) / un );

		}

	}

	rho = Math.max( rho, 0 );
	p.set( Math.cos( theta ) * rho, p.y, Math.sin( theta ) * rho );

}

// Offset of a structure's centre from the outer skin surface, along its normal.
function structureOffset( surf, placement, depth, skin ) {

	const gap = 0.0005;
	if ( ! skin ) return 0;
	if ( placement === 'inside' ) return - surf.thickness - depth / 2 - gap;
	return depth / 2 + gap;

}

export function ringPositions( ribs ) {

	const t = [];
	for ( let k = 1; k <= ribs.rings; k ++ ) t.push( k / ( ribs.rings + 1 ) );
	if ( ribs.rims ) t.push( 0, 1 );
	return t;

}

// Meridional ribs following the profile (optionally twisted into spirals) plus rings, on
// every surface (the shade, or each PH tier).
export function buildRibsGeometry( surfaces, ribs, skin ) {

	const builder = new TubeBuilder( 8 );
	const hw = ribs.width / 2000, hd = ribs.depth / 2000;
	const steps = 96;
	const twist = ribs.twist * Math.PI / 180;
	const rhw = ribs.ringWidth / 2000;
	for ( const surf of surfaces ) {

		const offset = structureOffset( surf, ribs.placement, ribs.depth / 1000, skin );
		for ( let k = 0; k < ribs.count; k ++ ) {

			const theta0 = ( k / ribs.count ) * Math.PI * 2;
			const samples = [];
			for ( let i = 0; i <= steps; i ++ ) {

				const t = i / steps, theta = theta0 + twist * t;
				samples.push( { point: structurePoint( surf, t, theta, offset, hw ), normal: structureNormal( surf, t, theta ) } );

			}

			builder.add( samples, hw, hd );

		}

		for ( const t of ringPositions( ribs ) ) builder.add( ringSamples( surf, t, offset, rhw ), rhw, Math.min( hd, rhw ), true );

	}

	return builder.build();

}

// Centre line of a spider rod from the hub (on the axis at shade-local height hubY) to the
// top rim at angle θ. Where a straight rod would cut through a narrower part of the shade
// (a waist from negative bulge, pleat grooves, facets) it bends to follow the inner wall.
export function spiderPath( shade, hubY, theta, rodRadius, steps = 48 ) {

	const H = shade.height, thick = shade.thickness / 1000;
	const clearance = thick + rodRadius + 0.002;
	const limit = y => {

		const t = y / H;
		if ( t < 0 || t > 1 ) return Infinity;
		const nr = Math.max( profileNormal( shade, t, theta )[ 0 ], 0.25 );
		return surfaceRadius( shade, t, theta ) - clearance / nr;

	};

	const section = ( shade.pleats > 0 && shade.pleatDepth > 0 ) || ( shade.lobes > 0 && shade.lobeDepth > 0 ) ? pleatSection( shade ) : null;
	const topY = H - 0.006;
	const end = Math.max( 0, limit( topY ) );
	const out = [];
	for ( let i = 0; i <= steps; i ++ ) {

		const u = i / steps, y = hubY + ( topY - hubY ) * u;
		const r = Math.max( 0, Math.min( end * u, limit( y ) ) );
		const p = new Vector3( Math.cos( theta ) * r, y, Math.sin( theta ) * r );
		// The rod's own width also meets the neighbouring pleat ridges.
		if ( section && y >= 0 && y <= H ) {

			const nr = Math.max( profileNormal( shade, y / H, theta )[ 0 ], 0.25 );
			clearSection( section, p, - clearance / nr );

		}

		if ( y >= 0 && y <= H ) snapClearance( shadeSurface( shade ), p, - clearance, y / H, theta );
		out.push( p );

	}

	return out;

}

// Round tubes along centre lines (spider rods). `side` is any direction perpendicular to
// each path, used to orient the tube's cross-section.
export function buildTubesGeometry( paths, radius ) {

	const builder = new TubeBuilder( 10 );
	for ( const { points, side } of paths ) builder.add( points.map( point => ( { point, normal: side } ) ), radius, radius );
	return builder.build();

}

// Helix pitch (radians of θ per unit t) for a strand angle measured from the meridian.
function weavePitch( surf, weave ) {

	return surf.length * Math.tan( weave.angle * Math.PI / 180 ) / surf.meanRadius;

}

export function weaveStrandCount( weave ) {

	return Math.max( 2, Math.round( weave.strands / 2 ) * 2 );

}

// Strands per direction on a surface: `weave.strands` is set for the first (largest)
// surface; smaller PH tiers get proportionally fewer so the strand spacing stays even.
function strandsOn( surf, first, weave ) {

	const N = weaveStrandCount( weave );
	return surf === first ? N : Math.max( 2, Math.round( N * surf.meanRadius / first.meanRadius / 2 ) * 2 );

}

// Share of the surface left open between strands, at the surface's mean radius.
export function weaveOpenness( surf, weave ) {

	const N = weaveStrandCount( weave );
	const spacing = ( 2 * Math.PI * surf.meanRadius / N ) * Math.cos( weave.angle * Math.PI / 180 );
	const cover = Math.min( 1, weave.width / 1000 / spacing );
	return ( 1 - cover ) * ( 1 - cover );

}

// Plain (over/under) basket weave of two opposing helical strand families.
// In strand coordinates α = Nθ/2π − NPt/2π (constant along "+" strands) and
// β = Nθ/2π + NPt/2π (constant along "−" strands), strand i of "+" crosses strand j
// of "−" at (α, β) = (i, j). Offsetting "+" by A·cos(π(β + i)) and "−" by −A·cos(π(α + j))
// puts them on opposite sides at every crossing, alternating over/under (N even).
export function buildWeaveGeometry( surfaces, weave, skin ) {

	const builder = new TubeBuilder( 8 );
	const hw = weave.width / 2000, hd = weave.thickness / 2000;
	const A = weave.crossing / 2000;
	for ( const surf of surfaces ) weaveSurface( builder, surf, strandsOn( surf, surfaces[ 0 ], weave ), weave, skin, hw, hd, A );
	return builder.build();

}

function weaveSurface( builder, surf, N, weave, skin, hw, hd, A ) {

	const P = weavePitch( surf, weave );
	const base = structureOffset( surf, 'outside', weave.thickness / 1000 + weave.crossing / 1000, skin );
	const crossingsPerStrand = N * P / Math.PI;
	const steps = Math.min( 900, Math.max( 64, Math.ceil( crossingsPerStrand * 14 ) ) );

	for ( const dir of [ 1, - 1 ] ) {

		for ( let i = 0; i < N; i ++ ) {

			const theta0 = ( i / N ) * Math.PI * 2;
			const samples = [];
			for ( let s = 0; s <= steps; s ++ ) {

				const t = s / steps;
				const theta = theta0 + dir * P * t;
				// "+" strands track β, "−" strands track α.
				const coord = ( N * theta + dir * N * P * t ) / ( 2 * Math.PI );
				const h = dir * A * Math.cos( Math.PI * ( coord + i ) );
				samples.push( { point: structurePoint( surf, t, theta, base + h, hw ), normal: structureNormal( surf, t, theta ) } );

			}

			builder.add( samples, hw, hd );

		}

	}

	if ( weave.rims ) {

		const rimDepth = weave.thickness / 1000 + weave.crossing / 1000;
		for ( const t of [ 0, 1 ] ) builder.add( ringSamples( surf, t, base, hw * 0.9 ), hw * 0.9, rimDepth / 2 + 0.0005, true );

	}

}

// Preview-only luminance mask for the glowing skin: structure inside the skin shadows it.
export function drawStructureShadowMask( shade, ribs, canvas ) {

	const W = 1024, H = 512;
	canvas.width = W; canvas.height = H;
	const ctx = canvas.getContext( '2d' );
	ctx.fillStyle = '#fff';
	ctx.fillRect( 0, 0, W, H );
	// Rib shadows on a backlit skin are near-umbra, so they stay legible even where the
	// glow itself clips to white.
	ctx.filter = 'blur(1px)';
	ctx.fillStyle = 'rgba(0,0,0,0.97)';
	ctx.strokeStyle = 'rgba(0,0,0,0.97)';
	const circ = 2 * Math.PI * shadeMeanRadius( shade );
	const ribPx = Math.max( 3, ( ribs.width / 1000 / circ ) * W * 1.6 );
	ctx.lineWidth = ribPx;
	const twist = ribs.twist / 360;
	for ( let k = 0; k < ribs.count; k ++ ) {

		const u0 = k / ribs.count;
		for ( const wrap of [ - 1, 0, 1 ] ) {

			ctx.beginPath();
			ctx.moveTo( ( u0 + wrap ) * W, H );
			ctx.lineTo( ( u0 + twist + wrap ) * W, 0 );
			ctx.stroke();

		}

	}

	const ringPx = Math.max( 3, ( ribs.ringWidth / 1000 / shade.height ) * H * 1.6 );
	for ( const t of ringPositions( ribs ) ) ctx.fillRect( 0, ( 1 - t ) * H - ringPx / 2, W, ringPx );
	ctx.filter = 'none';

}
