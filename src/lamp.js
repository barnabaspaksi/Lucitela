import {
	Group, Mesh, CylinderGeometry, SphereGeometry, MeshPhysicalMaterial, MeshStandardMaterial,
	PointLight, Color, DoubleSide, Vector3, Quaternion,
} from 'three';
import { buildShadeGeometry, shadeRadius, getWeaveNormalMap, drawPerforation, makePerforationTexture } from './shade.js';
import { lightColor } from './kelvin.js';
import { PhysicalSpotLight } from 'three-gpu-pathtracer';
import { buildRibsGeometry, buildWeaveGeometry, drawStructureShadowMask } from './structure.js';
import { CanvasTexture, NoColorSpace, BufferGeometry, MeshBasicMaterial, GreaterDepth } from 'three';

export const MAX_BULBS = 6;
const _c = new Color();

export function createLamp() {

	const group = new Group();

	const metal = new MeshStandardMaterial( { color: '#2d2823', metalness: 1, roughness: 0.38 } );
	const socketMat = new MeshStandardMaterial( { color: '#d8d2c6', roughness: 0.5 } );

	const base = new Mesh( new CylinderGeometry( 0.15, 0.165, 0.028, 64 ), metal );
	base.position.y = 0.014;
	const pole = new Mesh( new CylinderGeometry( 0.011, 0.011, 1, 24 ), metal );
	const hub = new Mesh( new SphereGeometry( 0.018, 24, 12 ), metal );
	group.add( base, pole, hub );

	const rods = new Group();
	group.add( rods );
	const rodGeo = new CylinderGeometry( 0.0035, 0.0035, 1, 8 );

	// Shade: group 0 = outer wall + rims, group 1 = inner wall (lining).
	const outerMat = new MeshPhysicalMaterial( { side: DoubleSide } );
	const innerMat = new MeshPhysicalMaterial( { side: DoubleSide } );
	const shade = new Mesh( buildShadeGeometry( { height: 0.3, topRadius: 0.2, bottomRadius: 0.2, curve: 1, bulge: 0, pleats: 0, pleatDepth: 0, sides: 0, thickness: 1.5 } ), [ outerMat, innerMat ] );
	group.add( shade );

	// Stick structures: ribs/rings and basket weave, each one merged mesh with its own material.
	// Double-sided so path-traced occlusion doesn't depend on face orientation.
	const ribsMat = new MeshPhysicalMaterial( { side: DoubleSide } );
	const weaveMat = new MeshPhysicalMaterial( { side: DoubleSide } );
	const ribsMesh = new Mesh( new BufferGeometry(), ribsMat );
	const weaveMesh = new Mesh( new BufferGeometry(), weaveMat );
	// Preview-only: rib silhouettes seen through the glowing skin (drawn only where the ribs
	// are behind other surfaces). The path tracer gets the real occlusion instead.
	const ribsGhost = new Mesh( ribsMesh.geometry, new MeshBasicMaterial( {
		color: '#1a140e', transparent: true, opacity: 0.5, depthFunc: GreaterDepth, depthWrite: false,
	} ) );
	ribsGhost.renderOrder = 10;
	group.add( ribsMesh, weaveMesh, ribsGhost );
	const maskCanvas = document.createElement( 'canvas' );
	const maskTexture = new CanvasTexture( maskCanvas );
	maskTexture.colorSpace = NoColorSpace;

	const perfCanvas = document.createElement( 'canvas' );
	const perfTexture = makePerforationTexture( perfCanvas );

	// Each bulb: a point light (sampled directly by the path tracer, shadowed in preview),
	// a glass envelope that glows, a socket, and a preview-only light approximating what
	// diffuses through the shade body (rasterized shadows treat the shade as opaque).
	const bulbs = [];
	const bulbGeo = new SphereGeometry( 1, 32, 16 );
	const socketGeo = new CylinderGeometry( 0.014, 0.016, 0.045, 24 );
	for ( let i = 0; i < MAX_BULBS; i ++ ) {

		const light = new PointLight( '#fff', 1, 0, 2 );
		light.castShadow = true;
		light.shadow.mapSize.set( 1024, 1024 );
		light.shadow.camera.near = 0.02;
		light.shadow.camera.far = 12;
		light.shadow.bias = - 0.0008;
		light.shadow.radius = 3;
		const glass = new Mesh( bulbGeo, new MeshPhysicalMaterial( {
			color: '#fff', roughness: 0.25, transmission: 1, ior: 1.5, emissive: '#fff', emissiveIntensity: 1,
		} ) );
		glass.castShadow = false;
		const socket = new Mesh( socketGeo, socketMat );
		const arm = new Mesh( rodGeo, metal );
		const diffuse = new PointLight( '#fff', 0, 0, 2 );
		// Path tracer emitter: two hemispherical disc lights (up + down) with the bulb's
		// radius form an isotropic source with physically soft shadows.
		const hemis = [ 1, - 1 ].map( dir => {

			// The cone must not exceed 90°: the path tracer offsets the emitting disc by
			// radius / tan(angle). A small penumbra keeps smoothstep's edges distinct.
			const spot = new PhysicalSpotLight( '#fff', 1, 0, Math.PI / 2, 0.02, 2 );
			spot.userData.dir = dir;
			group.add( spot, spot.target );
			return spot;

		} );
		group.add( light, glass, socket, arm, diffuse );
		bulbs.push( { light, glass, socket, arm, diffuse, hemis } );

	}

	group.traverse( o => {

		if ( o.isMesh ) {

			o.castShadow = ! bulbs.some( b => b.glass === o );
			o.receiveShadow = true;

		}

	} );

	ribsGhost.castShadow = ribsGhost.receiveShadow = false;

	const _d = new Vector3(), _q = new Quaternion(), _up = new Vector3( 0, 1, 0 );
	function placeRod( mesh, from, to ) {

		_d.subVectors( to, from );
		const len = _d.length();
		mesh.position.copy( from ).addScaledVector( _d, 0.5 );
		mesh.quaternion.copy( _q.setFromUnitVectors( _up, _d.normalize() ) );
		mesh.scale.set( 1, len, 1 );
		mesh.visible = len > 1e-3;

	}

	let lastGeomKey = '', lastPerfKey = '', lastRibsKey = '', lastWeaveKey = '', lastMaskKey = '';

	function applyStickMaterial( mat, m ) {

		mat.color.set( m.color );
		mat.roughness = m.roughness;
		mat.metalness = m.metalness;
		mat.transmission = m.translucency;
		mat.ior = 1.5;
		mat.thickness = m.translucency > 0 ? 0.002 : 0;
		mat.attenuationColor.set( m.color );
		mat.attenuationDistance = m.translucency > 0 ? 0.004 : Infinity;

	}

	// Returns which path tracer resources need refreshing.
	function update( state, mode ) {

		const s = state.shade, m = state.material, ln = state.lining, pf = state.perforation, bs = state.bulbs;
		const changes = { geometry: false, materials: true, lights: true };
		const thick = s.thickness / 1000;

		const geomKey = JSON.stringify( s );
		if ( geomKey !== lastGeomKey ) {

			shade.geometry.dispose();
			shade.geometry = buildShadeGeometry( s );
			lastGeomKey = geomKey;
			changes.geometry = true;

		}

		shade.position.y = s.mount;
		const skin = s.skin !== false;
		if ( shade.visible !== skin ) {

			shade.visible = skin;
			changes.geometry = true;

		}

		// Ribs and weave
		const rb = state.ribs, wv = state.weave;
		const ribsKey = rb.enabled ? JSON.stringify( [ s, rb.count, rb.width, rb.depth, rb.twist, rb.rings, rb.ringWidth, rb.rims, rb.placement ] ) : 'off';
		if ( ribsKey !== lastRibsKey ) {

			ribsMesh.geometry.dispose();
			ribsMesh.geometry = rb.enabled ? buildRibsGeometry( s, rb, skin ) : new BufferGeometry();
			ribsMesh.visible = rb.enabled;
			ribsGhost.geometry = ribsMesh.geometry;
			lastRibsKey = ribsKey;
			changes.geometry = true;

		}

		const weaveKey = wv.enabled ? JSON.stringify( [ s, wv.strands, wv.angle, wv.width, wv.thickness, wv.crossing, wv.rims ] ) : 'off';
		if ( weaveKey !== lastWeaveKey ) {

			weaveMesh.geometry.dispose();
			weaveMesh.geometry = wv.enabled ? buildWeaveGeometry( s, wv, skin ) : new BufferGeometry();
			weaveMesh.visible = wv.enabled;
			lastWeaveKey = weaveKey;
			changes.geometry = true;

		}

		ribsMesh.position.y = weaveMesh.position.y = s.mount;
		applyStickMaterial( ribsMat, rb );
		applyStickMaterial( weaveMat, wv );

		// Perforation
		const perfKey = JSON.stringify( [ pf, s.height, s.topRadius, s.bottomRadius, s.bulge, s.curve ] );
		if ( perfKey !== lastPerfKey ) {

			const any = drawPerforation( { ...s, ...pf }, perfCanvas );
			perfTexture.needsUpdate = true;
			for ( const mat of [ outerMat, innerMat ] ) {

				mat.alphaMap = any ? perfTexture : null;
				mat.alphaTest = any ? 0.5 : 0;
				mat.needsUpdate = true;

			}

			lastPerfKey = perfKey;

		}

		// Outer material
		outerMat.color.set( m.color );
		outerMat.roughness = m.roughness;
		outerMat.metalness = m.metalness;
		outerMat.transmission = m.translucency;
		outerMat.ior = m.ior;
		outerMat.thickness = thick;
		outerMat.attenuationColor.set( m.color );
		outerMat.attenuationDistance = m.absorption > 0 ? thick / ( m.absorption * 3 ) : Infinity;
		const nmap = m.weave > 0 ? getWeaveNormalMap() : null;
		if ( outerMat.normalMap !== nmap ) {

			outerMat.normalMap = nmap;
			innerMat.normalMap = nmap;
			outerMat.needsUpdate = innerMat.needsUpdate = true;

		}

		if ( nmap ) {

			const circ = 2 * Math.PI * ( s.topRadius + s.bottomRadius ) / 2;
			// weaveScale = threads per 10 cm; the normal map tile holds 8 threads.
			nmap.repeat.set( circ * m.weaveScale / 0.8, s.height * m.weaveScale / 0.8 );
			outerMat.normalScale.setScalar( m.weave );
			innerMat.normalScale.setScalar( m.weave );

		}

		// Inner wall: same material, or an opaque lining.
		if ( ln.enabled ) {

			innerMat.color.set( ln.color );
			innerMat.metalness = ln.metalness;
			innerMat.roughness = ln.roughness;
			innerMat.transmission = 0;
			innerMat.thickness = 0;
			innerMat.attenuationDistance = Infinity;

		} else {

			innerMat.color.copy( outerMat.color );
			innerMat.metalness = outerMat.metalness;
			innerMat.roughness = outerMat.roughness;
			innerMat.transmission = outerMat.transmission;
			innerMat.ior = outerMat.ior;
			innerMat.thickness = outerMat.thickness;
			innerMat.attenuationColor.copy( outerMat.attenuationColor );
			innerMat.attenuationDistance = outerMat.attenuationDistance;

		}

		// Bulbs
		const n = bs.count;
		const bulbCenterY = s.mount + s.height * bs.height;
		const hubY = bulbCenterY - bs.size - 0.04;
		let totalCd = 0;
		const avgColor = new Color( 0, 0, 0 );
		for ( let i = 0; i < MAX_BULBS; i ++ ) {

			const b = bulbs[ i ];
			const cfg = bs.list[ i ];
			const active = i < n && cfg && cfg.on;
			const present = i < n;
			b.glass.visible = b.socket.visible = present;
			b.arm.visible = present && n > 1;
			b.light.visible = active && mode === 'Preview';
			b.diffuse.visible = active && mode === 'Preview';
			b.hemis.forEach( h => ( h.visible = active && mode !== 'Preview' ) );
			if ( ! present ) continue;

			const y = bulbCenterY + ( n > 1 ? ( i % 2 ? bs.stagger : - bs.stagger ) / 2 : 0 );
			const t = ( y - s.mount ) / s.height;
			const innerR = shadeRadius( { ...s, pleatDepth: 0 }, Math.min( Math.max( t, 0 ), 1 ), 0 ) - thick;
			const ring = n > 1 ? Math.max( 0, Math.min( bs.ringRadius, innerR - bs.size - 0.02 ) ) : 0;
			const phi = ( i / n ) * Math.PI * 2 + Math.PI / 4;
			const pos = new Vector3( Math.cos( phi ) * ring, y, Math.sin( phi ) * ring );

			for ( const h of b.hemis ) {

				h.position.copy( pos );
				h.target.position.set( pos.x, pos.y + h.userData.dir, pos.z );
				h.radius = bs.size * 0.9;

			}

			b.light.position.copy( pos );
			b.diffuse.position.copy( pos );
			b.glass.position.copy( pos );
			b.glass.scale.setScalar( bs.size );
			b.socket.position.set( pos.x, pos.y - bs.size - 0.018, pos.z );
			placeRod( b.arm, new Vector3( 0, hubY, 0 ), new Vector3( pos.x, pos.y - bs.size - 0.04, pos.z ) );

			const color = lightColor( cfg.kelvin, state.render.whiteBalance, _c );
			const candela = cfg.lumens / ( 4 * Math.PI );
			b.light.color.copy( color );
			b.light.intensity = active ? candela : 0;
			for ( const h of b.hemis ) {

				h.color.copy( color );
				h.intensity = active ? candela : 0;

			}
			b.glass.material.emissive.copy( color );
			// Visible envelope radiance (nits) of a frosted bulb; negligible flux next to the point light.
			// Preview only: in the path tracer a tiny, very bright emissive surface is only found by
			// chance and turns into fireflies; the disc emitters already carry the bulb's output.
			b.glass.material.emissiveIntensity = active && mode === 'Preview' ? cfg.lumens / ( Math.PI * 4 * Math.PI * bs.size * bs.size ) * 0.02 : 0;
			b.glass.material.color.set( active ? '#fff' : '#bbb' );
			if ( active ) {

				totalCd += candela;
				avgColor.add( color.clone().multiplyScalar( candela ) );

			}

		}

		pole.position.y = ( 0.028 + hubY ) / 2;
		pole.scale.y = hubY - 0.028;
		hub.position.y = hubY;

		// Spider: three rods from the hub to the top rim.
		while ( rods.children.length < 3 ) rods.add( new Mesh( rodGeo, metal ) );
		const topR = shadeRadius( { ...s, pleatDepth: 0 }, 1, 0 ) - thick - 0.004;
		rods.children.forEach( ( rod, k ) => {

			const a = k * Math.PI * 2 / 3 + Math.PI / 4 + Math.PI / 3;
			placeRod( rod, new Vector3( 0, hubY, 0 ), new Vector3( Math.cos( a ) * topR, s.mount + s.height - 0.006, Math.sin( a ) * topR ) );
			rod.castShadow = true;

		} );

		// Preview-only approximation of light diffusing through the shade wall. The path
		// tracer needs none of this; it transports light through the shell physically.
		// Matches the path tracer: two interfaces each passing `translucency`, then Beer–Lambert
		// absorption through the wall at normal incidence.
		const T = ln.enabled || ! skin ? 0 : m.translucency * m.translucency * ( 1 - m.metalness ) * Math.exp( - m.absorption * 3 );
		const tint = new Color( m.color );
		const meanR = ( s.topRadius + s.bottomRadius ) / 2 + s.bulge * 0.6;
		if ( totalCd > 0 ) avgColor.multiplyScalar( 1 / totalCd );
		// Share of the bulbs' flux that leaves the shade: straight through the top and bottom
		// openings (solid angle seen from the bulb centre) plus what the skin transmits.
		const capFraction = ( a, h ) => ( 1 - Math.abs( h ) / Math.hypot( h, a ) ) / 2;
		const bulbT = s.height * bs.height;
		const open = capFraction( shadeRadius( { ...s, pleatDepth: 0 }, 1, 0 ), s.height - bulbT ) + capFraction( shadeRadius( { ...s, pleatDepth: 0 }, 0, 0 ), bulbT );
		// Light the inner wall reflects keeps bouncing until it escapes: e = (o + (1−o)T) / (1 − (1−o)R).
		const inner = new Color( ln.enabled ? ln.color : m.color );
		const albedo = 0.2126 * inner.r + 0.7152 * inner.g + 0.0722 * inner.b;
		const R = ln.enabled ? albedo : ( 1 - m.translucency * ( 1 - m.metalness ) ) * albedo;
		changes.escape = skin ? Math.min( 1, ( open + ( 1 - open ) * T ) / ( 1 - ( 1 - open ) * R ) ) : 1;

		for ( let i = 0; i < n; i ++ ) {

			const b = bulbs[ i ];
			b.diffuse.color.copy( b.light.color ).multiply( tint );
			b.diffuse.intensity = b.light.intensity * T * 0.8;

		}

		// Ribs inside a glowing skin read as darker lines in the preview glow.
		const useMask = mode === 'Preview' && skin && rb.enabled && rb.placement === 'inside';
		if ( useMask ) {

			const maskKey = ribsKey;
			if ( maskKey !== lastMaskKey ) {

				drawStructureShadowMask( s, rb, maskCanvas );
				maskTexture.needsUpdate = true;
				lastMaskKey = maskKey;

			}

		}

		// The rasterizer's transmission pass would show the bright interior straight through
		// the skin and drown the rib shadows; the glow already stands in for translucency.
		if ( useMask ) outerMat.transmission = innerMat.transmission = 0;
		ribsGhost.visible = useMask;

		if ( ( outerMat.emissiveMap !== null ) !== useMask ) {

			outerMat.emissiveMap = useMask ? maskTexture : null;
			outerMat.needsUpdate = true;

		}

		if ( mode === 'Preview' ) {

			const irradiance = totalCd / ( meanR * meanR );
			outerMat.emissive.copy( avgColor ).multiply( tint );
			outerMat.emissiveIntensity = T * irradiance / Math.PI * 0.6;
			innerMat.emissive.setRGB( 0, 0, 0 );
			// Translucent sticks (rattan, paper cord) glow faintly when backlit.
			for ( const [ mat, cfg ] of [ [ ribsMat, rb ], [ weaveMat, wv ] ] ) {

				mat.emissive.copy( avgColor ).multiply( mat.color );
				mat.emissiveIntensity = cfg.translucency * ( 1 - cfg.metalness ) * irradiance / Math.PI * 0.12;

			}

		} else {

			outerMat.emissive.setRGB( 0, 0, 0 );
			outerMat.emissiveIntensity = 0;
			innerMat.emissive.setRGB( 0, 0, 0 );
			ribsMat.emissive.setRGB( 0, 0, 0 );
			weaveMat.emissive.setRGB( 0, 0, 0 );

		}

		return changes;

	}

	return { group, update, shade };

}
