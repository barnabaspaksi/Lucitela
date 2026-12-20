import {
	BufferGeometry, Float32BufferAttribute, CanvasTexture, RepeatWrapping,
	ClampToEdgeWrapping, NoColorSpace, LinearFilter, LinearMipmapLinearFilter,
} from 'three';

// Shade radius (metres) at normalised height t ∈ [0, 1] (bottom → top) and angle θ.
export function shadeRadius( p, t, theta ) {

	let r = p.bottomRadius + ( p.topRadius - p.bottomRadius ) * Math.pow( t, p.curve );
	r += p.bulge * Math.sin( Math.PI * t );
	if ( p.pleats > 0 && p.pleatDepth > 0 ) {

		r *= 1 + p.pleatDepth * Math.cos( p.pleats * theta );

	}

	// Pattypan lobes: equal bumps around the shade, strongest at mid-height and fading
	// out at the openings so the top and bottom rims stay circular.
	if ( p.lobes > 0 && p.lobeDepth > 0 ) {

		r *= 1 + p.lobeDepth * Math.sin( Math.PI * t ) * Math.cos( p.lobes * theta );

	}

	return Math.max( r, 0.01 );

}

// Radius of the actual shade surface, including flat facets between polygon corners.
export function shadeSurfaceRadius( p, t, theta ) {

	let r = shadeRadius( p, t, theta );
	if ( p.sides >= 3 ) {

		const seg = Math.PI * 2 / p.sides;
		const local = ( ( theta % seg ) + seg ) % seg;
		r *= Math.cos( Math.PI / p.sides ) / Math.cos( local - Math.PI / p.sides );

	}

	return r;

}

// Outward unit normal of the profile curve in the (radial, up) plane at height t.
export function profileNormal( p, t, theta ) {

	const e = 1e-3;
	const t0 = Math.max( t - e, 0 ), t1 = Math.min( t + e, 1 );
	const dr = shadeRadius( p, t1, theta ) - shadeRadius( p, t0, theta );
	const dy = ( t1 - t0 ) * p.height;
	const l = Math.hypot( dy, dr );
	return [ dy / l, - dr / l ];

}

export function shadeMeanRadius( p ) {

	let sum = 0;
	for ( let i = 0; i <= 8; i ++ ) sum += shadeRadius( { ...p, pleatDepth: 0, lobeDepth: 0 }, i / 8, 0 );
	return sum / 9;

}

// Shade as a closed shell with real wall thickness, so the path tracer sees a volume
// (entry + exit interfaces, volumetric attenuation). Outer wall and rims use material
// group 0, the inner wall group 1 (optional lining). Both walls share UVs (u = angle,
// v = height) so an alpha-mapped perforation cuts clean holes through the whole wall.
export function buildShadeGeometry( p ) {

	const faceted = p.sides >= 3;
	const pleated = ( p.pleats > 0 && p.pleatDepth > 0 ) || ( p.lobes > 0 && p.lobeDepth > 0 );
	const waves = Math.max( p.pleats || 0, p.lobes || 0 );
	// Unpleated facets are flat between corners. Pleats and pattypan lobes ride on those
	// faces, so the mesh needs samples around the polygon as well.
	const ns = faceted
		? ( pleated ? Math.max( p.sides * 24, waves * 8 ) : p.sides )
		: Math.max( 128, waves * 12 );
	const nt = Math.max( 48, Math.round( 48 * ( p.bulge !== 0 || p.curve !== 1 || ( p.lobes > 0 && p.lobeDepth > 0 ) ? 1.5 : 1 ) ) );
	const thick = p.thickness / 1000;

	const pos = [], uv = [], idx = [];
	const groups = [];

	// The inner wall is inset along the profile normal, not radially: on near-horizontal
	// parts of the profile (saucer and globe tops) a radial inset collapses the wall to a
	// sliver and lets anything placed against the inside poke through the skin.
	const ring = ( t, inset ) => {

		const out = [];
		for ( let j = 0; j <= ns; j ++ ) {

			const theta = ( j / ns ) * Math.PI * 2;
			const [ nr, ny ] = inset ? profileNormal( p, t, theta ) : [ 1, 0 ];
			const r = shadeSurfaceRadius( p, t, theta ) - inset * nr;
			out.push( [ Math.cos( theta ) * r, t * p.height - inset * ny, Math.sin( theta ) * r ] );

		}

		return out;

	};

	const addWall = ( inset, flip ) => {

		const start = pos.length / 3;
		for ( let i = 0; i <= nt; i ++ ) {

			const t = i / nt;
			const verts = ring( t, inset );
			for ( let j = 0; j <= ns; j ++ ) {

				pos.push( ...verts[ j ] );
				uv.push( j / ns, t );

			}

		}

		const first = idx.length;
		const row = ns + 1;
		for ( let i = 0; i < nt; i ++ ) {

			for ( let j = 0; j < ns; j ++ ) {

				const a = start + i * row + j, b = a + 1, c = a + row, d = c + 1;
				if ( flip ) idx.push( a, b, c, b, d, c );
				else idx.push( a, c, b, b, c, d );

			}

		}

		return [ first, idx.length - first ];

	};

	const addRim = ( t, flip ) => {

		const start = pos.length / 3;
		const outer = ring( t, 0 ), inner = ring( t, thick );
		for ( let j = 0; j <= ns; j ++ ) {

			pos.push( ...outer[ j ] ); uv.push( j / ns, t );
			pos.push( ...inner[ j ] ); uv.push( j / ns, t );

		}

		for ( let j = 0; j < ns; j ++ ) {

			const a = start + j * 2, b = a + 1, c = a + 2, d = a + 3;
			if ( flip ) idx.push( a, b, c, b, d, c );
			else idx.push( a, c, b, b, c, d );

		}

	};

	const outer = addWall( 0, false );
	const rimStart = idx.length;
	addRim( 1, true );
	addRim( 0, false );
	const rimCount = idx.length - rimStart;
	const inner = addWall( thick, true );

	let geometry = new BufferGeometry();
	geometry.setAttribute( 'position', new Float32BufferAttribute( pos, 3 ) );
	geometry.setAttribute( 'uv', new Float32BufferAttribute( uv, 2 ) );
	geometry.setIndex( idx );
	groups.push( [ outer[ 0 ], outer[ 1 ] + rimCount, 0 ] );
	groups.push( [ inner[ 0 ], inner[ 1 ], 1 ] );
	for ( const [ s, c, m ] of groups ) geometry.addGroup( s, c, m );

	if ( faceted ) {

		geometry = geometry.toNonIndexed();
		geometry.computeVertexNormals();

	} else {

		geometry.computeVertexNormals();
		weldSeamNormals( geometry, nt, ns );

	}

	return geometry;

}

// The wall grids duplicate the column at θ = 0 / 2π; average those normals to hide the seam.
function weldSeamNormals( geometry, nt, ns ) {

	const n = geometry.attributes.normal;
	const row = ns + 1;
	const wallVerts = ( nt + 1 ) * row;
	const rimVerts = ( ns + 1 ) * 2 * 2;
	for ( const start of [ 0, wallVerts + rimVerts ] ) {

		for ( let i = 0; i <= nt; i ++ ) {

			const a = start + i * row, b = a + ns;
			const x = n.getX( a ) + n.getX( b ), y = n.getY( a ) + n.getY( b ), z = n.getZ( a ) + n.getZ( b );
			const l = Math.hypot( x, y, z ) || 1;
			n.setXYZ( a, x / l, y / l, z / l );
			n.setXYZ( b, x / l, y / l, z / l );

		}

	}

}

// Tileable woven-fabric normal map (over/under plain weave).
let weaveTexture = null;
export function getWeaveNormalMap() {

	if ( weaveTexture ) return weaveTexture;

	const size = 256, cells = 8, p = size / cells;
	const h = new Float32Array( size * size );
	for ( let y = 0; y < size; y ++ ) {

		for ( let x = 0; x < size; x ++ ) {

			const i = Math.floor( x / p ), j = Math.floor( y / p );
			const fx = ( x % p ) / p, fy = ( y % p ) / p;
			const warpOver = ( i + j ) % 2 === 0;
			const warp = Math.sin( Math.PI * fx ) * ( warpOver ? 1 : 0.35 ) + ( warpOver ? 0.25 * Math.sin( Math.PI * fy ) : 0 );
			const weft = Math.sin( Math.PI * fy ) * ( warpOver ? 0.35 : 1 ) + ( warpOver ? 0 : 0.25 * Math.sin( Math.PI * fx ) );
			h[ y * size + x ] = Math.max( warp, weft );

		}

	}

	const canvas = document.createElement( 'canvas' );
	canvas.width = canvas.height = size;
	const ctx = canvas.getContext( '2d' );
	const img = ctx.createImageData( size, size );
	const at = ( x, y ) => h[ ( ( y + size ) % size ) * size + ( ( x + size ) % size ) ];
	for ( let y = 0; y < size; y ++ ) {

		for ( let x = 0; x < size; x ++ ) {

			const dx = ( at( x + 1, y ) - at( x - 1, y ) ) * 2;
			const dy = ( at( x, y + 1 ) - at( x, y - 1 ) ) * 2;
			const l = Math.hypot( dx, dy, 1 );
			const o = ( y * size + x ) * 4;
			img.data[ o ] = ( - dx / l * 0.5 + 0.5 ) * 255;
			img.data[ o + 1 ] = ( dy / l * 0.5 + 0.5 ) * 255;
			img.data[ o + 2 ] = ( 1 / l * 0.5 + 0.5 ) * 255;
			img.data[ o + 3 ] = 255;

		}

	}

	ctx.putImageData( img, 0, 0 );
	weaveTexture = new CanvasTexture( canvas );
	weaveTexture.wrapS = weaveTexture.wrapT = RepeatWrapping;
	weaveTexture.colorSpace = NoColorSpace;
	weaveTexture.minFilter = LinearMipmapLinearFilter;
	return weaveTexture;

}

// Perforation alpha map in (u = around, v = up) space. Hole sizes are corrected for the
// shade's circumference/height aspect so holes stay round in world space.
export function drawPerforation( p, canvas ) {

	const W = 2048, H = 1024;
	canvas.width = W; canvas.height = H;
	const ctx = canvas.getContext( '2d' );
	ctx.fillStyle = '#fff';
	ctx.fillRect( 0, 0, W, H );
	if ( p.pattern === 'none' ) return false;

	const circ = 2 * Math.PI * shadeMeanRadius( p );
	const cols = Math.max( 1, Math.round( p.columns ) ), rows = Math.max( 1, Math.round( p.rows ) );
	const v0 = p.margin, v1 = 1 - p.margin;
	const cellW = circ / cols, cellH = ( p.height * ( v1 - v0 ) ) / rows;
	const rWorld = 0.5 * p.holeSize * Math.min( cellW, cellH );
	const sx = ( rWorld / circ ) * W, sy = ( rWorld / p.height ) * H;

	ctx.fillStyle = '#000';
	for ( let r = 0; r < rows; r ++ ) {

		const v = v0 + ( v1 - v0 ) * ( r + 0.5 ) / rows;
		const offset = p.stagger && r % 2 ? 0.5 : 0;
		for ( let c = 0; c < cols; c ++ ) {

			let u = ( c + 0.5 + offset ) / cols;
			if ( p.pattern === 'spiral' ) u += r / ( rows * cols ) * 3;
			const cx = ( u % 1 ) * W, cy = ( 1 - v ) * H;
			for ( const wrap of [ - W, 0, W ] ) drawHole( ctx, p.pattern, cx + wrap, cy, sx, sy );

		}

	}

	return true;

}

function drawHole( ctx, pattern, x, y, sx, sy ) {

	ctx.beginPath();
	switch ( pattern ) {

		case 'diamonds':
			ctx.moveTo( x, y - sy ); ctx.lineTo( x + sx, y ); ctx.lineTo( x, y + sy ); ctx.lineTo( x - sx, y );
			break;
		case 'stars':
			for ( let k = 0; k < 10; k ++ ) {

				const a = - Math.PI / 2 + k * Math.PI / 5, f = k % 2 ? 0.45 : 1;
				ctx.lineTo( x + Math.cos( a ) * sx * f, y + Math.sin( a ) * sy * f );

			}

			break;
		case 'slots':
			ctx.ellipse( x, y, sx * 0.35, sy * 1.6, 0, 0, Math.PI * 2 );
			break;
		default:
			ctx.ellipse( x, y, sx, sy, 0, 0, Math.PI * 2 );

	}

	ctx.closePath();
	ctx.fill();

}

export function makePerforationTexture( canvas ) {

	const tex = new CanvasTexture( canvas );
	tex.wrapS = RepeatWrapping;
	tex.wrapT = ClampToEdgeWrapping;
	tex.colorSpace = NoColorSpace;
	tex.minFilter = LinearFilter;
	tex.generateMipmaps = false;
	return tex;

}
