import { BufferGeometry, Float32BufferAttribute, Vector3 } from 'three';
import { shadeRadius, shadeMeanRadius } from './shade.js';

// Radius of the actual shade surface, including flat facets between polygon corners.
export function surfaceRadius( p, t, theta ) {

	let r = shadeRadius( p, t, theta );
	if ( p.sides >= 3 ) {

		const seg = Math.PI * 2 / p.sides;
		const local = ( ( theta % seg ) + seg ) % seg;
		r *= Math.cos( Math.PI / p.sides ) / Math.cos( local - Math.PI / p.sides );

	}

	return r;

}

const _a = new Vector3(), _b = new Vector3(), _pt = new Vector3(), _pq = new Vector3(), _n = new Vector3();

// Point on the skin, offset along the true surface normal so a structure keeps its
// clearance from the skin wherever the profile turns towards horizontal.
function surfacePoint( p, t, theta, offset, target = new Vector3() ) {

	const r = surfaceRadius( p, t, theta );
	target.set( Math.cos( theta ) * r, t * p.height, Math.sin( theta ) * r );
	if ( offset ) target.addScaledVector( surfaceNormal( p, t, theta, _n ), offset );
	return target;

}

function surfaceNormal( p, t, theta, target = new Vector3() ) {

	const e = 1e-4;
	surfacePoint( p, Math.min( t + e, 1 ), theta, 0, _a );
	surfacePoint( p, Math.max( t - e, 0 ), theta, 0, _b );
	_pt.subVectors( _a, _b );
	surfacePoint( p, t, theta + e, 0, _a );
	surfacePoint( p, t, theta - e, 0, _b );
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

function ringSamples( p, t, offset ) {

	const n = p.sides >= 3 ? p.sides * 24 : Math.max( 160, p.pleats * 8 );
	const out = [];
	for ( let i = 0; i < n; i ++ ) {

		const theta = ( i / n ) * Math.PI * 2;
		out.push( { point: surfacePoint( p, t, theta, offset ), normal: surfaceNormal( p, t, theta ) } );

	}

	return out;

}

// Radial offset of a structure relative to the outer skin surface.
function structureOffset( shade, placement, depth, skin ) {

	const gap = 0.0005;
	if ( ! skin ) return 0;
	if ( placement === 'inside' ) return - shade.thickness / 1000 - depth / 2 - gap;
	return depth / 2 + gap;

}

export function ribsOffset( shade, ribs, skin ) {

	return structureOffset( shade, ribs.placement, ribs.depth / 1000, skin );

}

export function ringPositions( ribs ) {

	const t = [];
	for ( let k = 1; k <= ribs.rings; k ++ ) t.push( k / ( ribs.rings + 1 ) );
	if ( ribs.rims ) t.push( 0, 1 );
	return t;

}

// Meridional ribs following the profile (optionally twisted into spirals) plus rings.
export function buildRibsGeometry( shade, ribs, skin ) {

	const builder = new TubeBuilder( 8 );
	const hw = ribs.width / 2000, hd = ribs.depth / 2000;
	const offset = ribsOffset( shade, ribs, skin );
	const steps = 96;
	const twist = ribs.twist * Math.PI / 180;
	for ( let k = 0; k < ribs.count; k ++ ) {

		const theta0 = ( k / ribs.count ) * Math.PI * 2;
		const samples = [];
		for ( let i = 0; i <= steps; i ++ ) {

			const t = i / steps, theta = theta0 + twist * t;
			samples.push( { point: surfacePoint( shade, t, theta, offset ), normal: surfaceNormal( shade, t, theta ) } );

		}

		builder.add( samples, hw, hd );

	}

	const rhw = ribs.ringWidth / 2000;
	for ( const t of ringPositions( ribs ) ) builder.add( ringSamples( shade, t, offset ), rhw, Math.min( hd, rhw ), true );
	return builder.build();

}

// Helix pitch (radians of θ per unit t) for a strand angle measured from vertical.
function weavePitch( shade, weave ) {

	return shade.height * Math.tan( weave.angle * Math.PI / 180 ) / shadeMeanRadius( shade );

}

export function weaveStrandCount( weave ) {

	return Math.max( 2, Math.round( weave.strands / 2 ) * 2 );

}

// Share of the surface left open between strands, at the shade's mean radius.
export function weaveOpenness( shade, weave ) {

	const N = weaveStrandCount( weave );
	const spacing = ( 2 * Math.PI * shadeMeanRadius( shade ) / N ) * Math.cos( weave.angle * Math.PI / 180 );
	const cover = Math.min( 1, weave.width / 1000 / spacing );
	return ( 1 - cover ) * ( 1 - cover );

}

// Plain (over/under) basket weave of two opposing helical strand families.
// In strand coordinates α = Nθ/2π − NPt/2π (constant along "+" strands) and
// β = Nθ/2π + NPt/2π (constant along "−" strands), strand i of "+" crosses strand j
// of "−" at (α, β) = (i, j). Offsetting "+" by A·cos(π(β + i)) and "−" by −A·cos(π(α + j))
// puts them on opposite sides at every crossing, alternating over/under (N even).
export function buildWeaveGeometry( shade, weave, skin ) {

	const builder = new TubeBuilder( 8 );
	const N = weaveStrandCount( weave );
	const P = weavePitch( shade, weave );
	const hw = weave.width / 2000, hd = weave.thickness / 2000;
	const A = weave.crossing / 2000;
	const base = structureOffset( shade, 'outside', weave.thickness / 1000 + weave.crossing / 1000, skin );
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
				samples.push( { point: surfacePoint( shade, t, theta, base + h ), normal: surfaceNormal( shade, t, theta ) } );

			}

			builder.add( samples, hw, hd );

		}

	}

	if ( weave.rims ) {

		const rimDepth = weave.thickness / 1000 + weave.crossing / 1000;
		for ( const t of [ 0, 1 ] ) builder.add( ringSamples( shade, t, base ), hw * 0.9, rimDepth / 2 + 0.0005, true );

	}

	return builder.build();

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
