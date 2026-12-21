import {
	Group, Mesh, CylinderGeometry, SphereGeometry, MeshPhysicalMaterial, MeshStandardMaterial,
	PointLight, Color, DoubleSide, Vector3, Quaternion,
} from 'three';
import { buildShadeGeometry, shadeRadius, getWeaveNormalMap, drawPerforation, makePerforationTexture } from './shade.js';
import { lightColor } from './kelvin.js';
import { PhysicalSpotLight } from 'three-gpu-pathtracer';
import { buildRibsGeometry, buildWeaveGeometry, drawStructureShadowMask, shadeSurface, spiderPath, buildTubesGeometry } from './structure.js';
import { CanvasTexture, NoColorSpace, BufferGeometry, BufferAttribute, ShaderMaterial, GreaterDepth, SpotLight } from 'three';
import { phLayout, tierProfile, shieldProfile, revolveShell, phCoverage, tierCount, tierSurface, facetFactor, MAX_TIERS } from './ph.js';
import { ROOM } from './room.js';
import { constellationLayout, MAX_ORBS } from './orbs.js';
import { armCurve, normalizeMountArms, MAX_MOUNT_ARMS } from './arms.js';

export const MAX_BULBS = 6;
export { MAX_ORBS };
const _c = new Color();

// One geometry per material group, sharing the vertex attributes.
function splitGroups( geometry ) {

	return geometry.groups.map( ( { start, count } ) => {

		const part = new BufferGeometry();
		for ( const key in geometry.attributes ) part.setAttribute( key, geometry.attributes[ key ] );
		const index = geometry.index
			? geometry.index.array.slice( start, start + count )
			: Uint32Array.from( { length: count }, ( _, i ) => start + i );
		part.setIndex( new BufferAttribute( index, 1 ) );
		return part;

	} );

}

// A two-sided shell (shade wall, PH tier) as two single-material meshes. The path
// tracer's scene generator (three-gpu-pathtracer 0.0.28) ignores per-mesh material groups:
// it gives each mesh one material slot yet lists every entry of a material array, so a
// multi-material mesh shifts the materials of all meshes merged after it. Merge order
// follows the meshes' random uuids, so which surfaces got the wrong (often the black
// hardware) material changed from one page load to the next.
function shellPair( matA, matB ) {

	const shell = new Group();
	shell.a = new Mesh( new BufferGeometry(), matA );
	shell.b = new Mesh( new BufferGeometry(), matB );
	shell.mats = [ matA, matB ];
	shell.add( shell.a, shell.b );
	shell.setGeometry = geometry => {

		shell.a.geometry.dispose();
		shell.b.geometry.dispose();
		const [ a, b ] = geometry.groups.length ? splitGroups( geometry ) : [ geometry, new BufferGeometry() ];
		shell.a.geometry = a;
		shell.b.geometry = b;

	};

	return shell;

}

export function createLamp() {

	const group = new Group();
	const head = new Group();
	group.add( head );

	const metal = new MeshStandardMaterial( { color: '#2d2823', metalness: 1, roughness: 0.38 } );
	const socketMat = new MeshStandardMaterial( { color: '#d8d2c6', roughness: 0.5 } );

	const base = new Mesh( new CylinderGeometry( 0.15, 0.165, 0.028, 64 ), metal );
	base.position.y = 0.014;
	const pole = new Mesh( new CylinderGeometry( 0.011, 0.011, 1, 24 ), metal );
	const hub = new Mesh( new SphereGeometry( 0.018, 24, 12 ), metal );
	group.add( base, pole );
	head.add( hub );

	// Spider: three rods from the hub to the top rim, bent to follow the inside of the shade.
	const spider = new Mesh( new BufferGeometry(), metal );
	spider.castShadow = true;
	head.add( spider );
	const rodGeo = new CylinderGeometry( 0.0035, 0.0035, 1, 8 );

	// Pendant hardware: ceiling canopy, suspension cord or rod, and a stem from the PH top cap
	// down to the socket.
	const cordMat = new MeshStandardMaterial( { color: '#1b1a19', roughness: 0.75 } );
	const unitCyl = new CylinderGeometry( 1, 1, 1, 32 );
	const canopy = new Mesh( unitCyl, cordMat );
	const cord = new Mesh( new CylinderGeometry( 1, 1, 1, 12 ), cordMat );
	const stem = new Mesh( rodGeo, metal );
	group.add( canopy, cord );
	head.add( stem );

	// PH tiers: each tier, the glare shield and the reflector cone is a shell with two
	// materials, [ top / bowl inside, underside / bowl outside ].
	const phGroup = new Group();
	head.add( phGroup );
	const shell = () => shellPair( new MeshPhysicalMaterial( { side: DoubleSide } ), new MeshPhysicalMaterial( { side: DoubleSide } ) );
	const tierMeshes = Array.from( { length: MAX_TIERS }, shell );
	const shieldMesh = shell();
	const coneMesh = shell();
	const topCap = new Mesh( unitCyl, tierMeshes[ 0 ].mats[ 0 ] );
	const struts = new Group();
	phGroup.add( ...tierMeshes, shieldMesh, coneMesh, topCap, struts );

	// Preview-only stand-in for the light a PH stack bounces down off its undersides.
	const bounce = new SpotLight( '#fff', 0, 0, Math.PI * 0.42, 1, 2 );
	bounce.castShadow = false;
	head.add( bounce, bounce.target );

	// Shade: group 0 = outer wall + rims, group 1 = inner wall (lining).
	const outerMat = new MeshPhysicalMaterial( { side: DoubleSide } );
	const innerMat = new MeshPhysicalMaterial( { side: DoubleSide } );
	const shade = shellPair( outerMat, innerMat );
	head.add( shade );

	// Stick structures: ribs/rings and basket weave, each one merged mesh with its own material.
	// Double-sided so path-traced occlusion doesn't depend on face orientation.
	const ribsMat = new MeshPhysicalMaterial( { side: DoubleSide } );
	const weaveMat = new MeshPhysicalMaterial( { side: DoubleSide } );
	const ribsMesh = new Mesh( new BufferGeometry(), ribsMat );
	const weaveMesh = new Mesh( new BufferGeometry(), weaveMat );
	// Preview-only: rib silhouettes seen through the glowing skin (drawn only where the ribs
	// are behind other surfaces). The path tracer gets the real occlusion instead.
	// Only ribs on the camera-facing side of the skin qualify: ribs on the far wall or the
	// opposite cap are behind two layers of skin and must not draw through the near one.
	const ribsGhost = new Mesh( ribsMesh.geometry, new ShaderMaterial( {
		uniforms: { color: { value: new Color( '#1a140e' ) }, opacity: { value: 0.3 } },
		vertexShader: /* glsl */`
			attribute vec3 skinNormal;
			varying vec3 vSkinNormal;
			varying vec3 vWorld;
			void main() {
				vec4 world = modelMatrix * vec4( position, 1.0 );
				vWorld = world.xyz;
				vSkinNormal = mat3( modelMatrix ) * skinNormal;
				gl_Position = projectionMatrix * viewMatrix * world;
			}`,
		fragmentShader: /* glsl */`
			uniform vec3 color;
			uniform float opacity;
			varying vec3 vSkinNormal;
			varying vec3 vWorld;
			void main() {
				if ( dot( vSkinNormal, cameraPosition - vWorld ) <= 0.0 ) discard;
				gl_FragColor = vec4( color, opacity );
			}`,
		transparent: true, depthFunc: GreaterDepth, depthWrite: false,
	} ) );
	ribsGhost.renderOrder = 10;
	head.add( ribsMesh, weaveMesh, ribsGhost );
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
			head.add( spot, spot.target );
			return spot;

		} );
		head.add( light, glass, socket, arm, diffuse );
		bulbs.push( { light, glass, socket, arm, diffuse, hemis } );

	}

	// Orb constellation: a branching rod skeleton with a frosted globe on each lit tip.
	// Each globe holds a small bulb; the globe itself is a transmissive shell, so light
	// leaves through the glass in both render modes. Path-traced bulbs stay non-emissive
	// (tiny emissive surfaces firefly); preview globes get a faint glow.
	const orbGroup = new Group();
	group.add( orbGroup );

	const armMesh = new Mesh( new BufferGeometry(), metal );
	armMesh.castShadow = true;
	group.add( armMesh );
	const orbRods = new Mesh( new BufferGeometry(), metal );
	orbRods.castShadow = true;
	orbGroup.add( orbRods );
	const orbGeo = new SphereGeometry( 1, 32, 20 );
	const orbs = [];
	for ( let i = 0; i < MAX_ORBS; i ++ ) {

		const glass = new Mesh( orbGeo, new MeshPhysicalMaterial( {
			color: '#f4f1ea', roughness: 0.62, transmission: 0.42, ior: 1.5, thickness: 0.02, side: DoubleSide,
		} ) );
		glass.castShadow = false;
		const bulb = new Mesh( bulbGeo, new MeshPhysicalMaterial( {
			color: '#fff', roughness: 0.25, transmission: 1, ior: 1.5, emissive: '#fff', emissiveIntensity: 1,
		} ) );
		bulb.castShadow = false;
		const light = new PointLight( '#fff', 1, 0, 2 );
		light.castShadow = true;
		light.shadow.mapSize.set( 512, 512 );
		light.shadow.camera.near = 0.02;
		light.shadow.camera.far = 12;
		light.shadow.bias = - 0.0008;
		const hemis = [ 1, - 1 ].map( dir => {

			const spot = new PhysicalSpotLight( '#fff', 1, 0, Math.PI / 2, 0.02, 2 );
			spot.userData.dir = dir;
			orbGroup.add( spot, spot.target );
			return spot;

		} );
		orbGroup.add( glass, bulb, light );
		orbs.push( { glass, bulb, light, hemis } );

	}

	group.traverse( o => {

		if ( o.isMesh ) {

			o.castShadow = ! bulbs.some( b => b.glass === o ) && ! orbs.some( x => x.glass === o || x.bulb === o );
			o.receiveShadow = true;

		}

	} );

	ribsGhost.castShadow = ribsGhost.receiveShadow = false;
	topCap.castShadow = true;

	const heads = [ head ];
	for ( let i = 1; i < MAX_MOUNT_ARMS; i ++ ) {

		const clone = head.clone( true );
		clone.visible = false;
		group.add( clone );
		heads.push( clone );

	}

	function copyHead( src, dst ) {

		dst.visible = src.visible;
		dst.position.copy( src.position );
		dst.quaternion.copy( src.quaternion );
		dst.scale.copy( src.scale );
		if ( src.isLight ) {

			dst.intensity = src.intensity;
			dst.color.copy( src.color );
			dst.visible = src.visible;

		}

		if ( src.geometry && dst && dst.geometry !== src.geometry ) dst.geometry = src.geometry;
		if ( ! dst ) return;
		for ( let i = 0; i < src.children.length; i ++ ) {

			if ( ! dst.children[ i ] ) dst.add( src.children[ i ].clone( true ) );
			copyHead( src.children[ i ], dst.children[ i ] );

		}

	}

	const _d = new Vector3(), _q = new Quaternion(), _up = new Vector3( 0, 1, 0 );
	function placeRod( mesh, from, to ) {

		_d.subVectors( to, from );
		const len = _d.length();
		mesh.position.copy( from ).addScaledVector( _d, 0.5 );
		mesh.quaternion.copy( _q.setFromUnitVectors( _up, _d.normalize() ) );
		mesh.scale.set( 1, len, 1 );
		mesh.visible = len > 1e-3;

	}

	// Preview reflection probe for metals (see setEnvironment); the path tracer traces the
	// real surroundings instead.
	let envTexture = null, envMode = 'Preview';
	function applyEnvironment() {

		group.traverse( o => {

			if ( ! o.isMesh ) return;
			for ( const mat of Array.isArray( o.material ) ? o.material : [ o.material ] ) {

				if ( ! mat.isMeshStandardMaterial ) continue;
				const want = envMode === 'Preview' && mat.metalness > 0 ? envTexture : null;
				if ( mat.envMap !== want ) {

					mat.envMap = want;
					mat.needsUpdate = true;

				}

			}

		} );

	}

	function setEnvironment( texture ) {

		envTexture = texture;
		applyEnvironment();

	}

	let lastGeomKey = '', lastPerfKey = '', lastRibsKey = '', lastWeaveKey = '', lastMaskKey = '', lastPHKey = '', lastPlaceKey = '', lastSpiderKey = '', lastOrbKey = '', lastArmKey = '';

	function setVisible( obj, v, changes ) {

		if ( obj.visible !== v ) {

			obj.visible = v;
			changes.geometry = true;

		}

	}

	// A PH finish on a shell: side A gets the finish; side B (a tier's underside, which
	// faces the bulb) turns matte white for opaque finishes when `white` is set.
	function applyFinish( [ a, b ], f, thick, white ) {

		for ( const mat of [ a, b ] ) applyStickMaterial( mat, f );
		for ( const mat of [ a, b ] ) {

			mat.thickness = f.translucency > 0 ? thick : 0;
			mat.attenuationDistance = f.translucency > 0 ? thick / 1.5 : Infinity;

		}

		if ( white && f.translucency === 0 ) {

			b.color.set( '#f2efe8' );
			b.roughness = 0.8;
			b.metalness = 0;

		}

	}

	function placeStrut( k, from, to ) {

		while ( struts.children.length <= k ) {

			const m = new Mesh( rodGeo, metal );
			m.castShadow = true;
			struts.add( m );

		}

		const m = struts.children[ k ];
		placeRod( m, from, to );
		m.scale.x = m.scale.z = 0.6;

	}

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
		const ph = state.ph, mt = state.mount, ob = state.orbs;
		const changes = { geometry: false, materials: true, lights: true };
		const thick = s.thickness / 1000;
		const isOrbs = !! ob?.enabled;
		const isPH = ph.enabled && ! isOrbs;
		const pendant = mt.type === 'pendant' || isOrbs;
		normalizeMountArms( mt );
		const armCount = isOrbs ? 1 : mt.arms;
		const layout = isPH ? phLayout( ph, bs, ! pendant ) : null;
		const orbLayout = isOrbs ? constellationLayout( ob ) : null;
		// Body frame: y of the body's lowest point. Floor lamps stand it at `mount`;
		// pendants hang its top `drop` below the ceiling. Multi-arm heads sit on each
		// arm tip, so their local body y is 0 (floor) or −height (pendant).
		const bodyH = isOrbs ? orbLayout.height : isPH ? layout.height : s.height;
		const bodyY = armCount > 1 ? ( pendant ? - bodyH : 0 ) : pendant ? Math.max( 0.3, ROOM.height - mt.drop - bodyH ) : s.mount;

		const geomKey = JSON.stringify( s );
		if ( geomKey !== lastGeomKey ) {

			shade.setGeometry( buildShadeGeometry( s ) );
			lastGeomKey = geomKey;
			changes.geometry = true;

		}

		shade.position.y = bodyY;
		const skin = s.skin !== false;
		setVisible( shade, skin && ! isPH && ! isOrbs, changes );

		// Ribs and weave, on the shade or on every PH tier (whose top faces act as the skin).
		const rb = state.ribs, wv = state.weave;
		const phThick = ph.thickness / 1000;
		const surfaces = () => isPH ? layout.tiers.map( t => tierSurface( t, phThick ) ) : [ shadeSurface( s ) ];
		const structSkin = isPH || skin;
		const bodyKey = isPH ? JSON.stringify( [ layout.tiers, phThick ] ) : JSON.stringify( s );
		const ribsKey = rb.enabled ? JSON.stringify( [ bodyKey, rb.count, rb.width, rb.depth, rb.twist, rb.rings, rb.ringWidth, rb.rims, rb.placement ] ) : 'off';
		if ( ribsKey !== lastRibsKey ) {

			ribsMesh.geometry.dispose();
			ribsMesh.geometry = rb.enabled ? buildRibsGeometry( surfaces(), rb, structSkin ) : new BufferGeometry();
			ribsGhost.geometry = ribsMesh.geometry;
			lastRibsKey = ribsKey;
			changes.geometry = true;

		}

		const weaveKey = wv.enabled ? JSON.stringify( [ bodyKey, wv.strands, wv.angle, wv.width, wv.thickness, wv.crossing, wv.rims ] ) : 'off';
		if ( weaveKey !== lastWeaveKey ) {

			weaveMesh.geometry.dispose();
			weaveMesh.geometry = wv.enabled ? buildWeaveGeometry( surfaces(), wv, structSkin ) : new BufferGeometry();
			lastWeaveKey = weaveKey;
			changes.geometry = true;

		}

		setVisible( ribsMesh, rb.enabled && ! isOrbs, changes );
		setVisible( weaveMesh, wv.enabled && ! isOrbs, changes );
		ribsMesh.position.y = weaveMesh.position.y = ribsGhost.position.y = bodyY;

		// PH tiers
		setVisible( phGroup, isPH, changes );
		setVisible( orbGroup, isOrbs, changes );
		if ( isPH ) {

			const n = tierCount( ph );
			const phKey = JSON.stringify( [ layout, phThick ] );
			if ( phKey !== lastPHKey ) {

				layout.tiers.forEach( ( t, i ) => {

					tierMeshes[ i ].setGeometry( revolveShell( tierProfile( t ), phThick, 128, t.sides ) );

				} );
				shieldMesh.setGeometry( layout.shield ? revolveShell( shieldProfile( layout.shield ), phThick, 96 ) : new BufferGeometry() );
				coneMesh.setGeometry( layout.cone ? revolveShell( tierProfile( layout.cone, 8 ), phThick, 96 ) : new BufferGeometry() );

				// Top cap (cord entry) and three brackets per gap holding each tier to the one
				// above, plus the glare shield hung from the lowest tier.
				const t0 = layout.tiers[ 0 ];
				topCap.scale.set( t0.rIn + 0.006, 0.035, t0.rIn + 0.006 );
				topCap.position.y = t0.yTop + 0.0175 - phThick;
				let k = 0;
				for ( let a = 0; a < 3; a ++ ) {

					const phi = a * Math.PI * 2 / 3 + Math.PI / 6;
					// Tier radii are scaled by the tier's facet outline at this angle.
					const at = ( r, y, tier ) => {

						const rr = r * ( tier ? facetFactor( tier.sides, phi ) : 1 );
						return new Vector3( Math.cos( phi ) * rr, y, Math.sin( phi ) * rr );

					};

					for ( let i = 1; i < n; i ++ ) {

						const up = layout.tiers[ i - 1 ], lo = layout.tiers[ i ];
						const r = Math.max( lo.rIn + 0.004, up.rIn + 0.004 );
						const yUp = up.yTop - up.depth * Math.pow( Math.min( 1, ( r - up.rIn ) / ( up.rRim - up.rIn ) ), up.curvature ) - phThick;
						placeStrut( k ++, at( r, yUp, up ), at( lo.rIn + 0.004, lo.yTop - phThick, lo ) );

					}

					if ( layout.shield ) {

						const lo = layout.tiers[ n - 1 ];
						placeStrut( k ++, at( layout.shield.rRim - 0.004, layout.shield.yRim ), at( lo.rIn + 0.004, lo.yTop - phThick, lo ) );

					}

				}

				struts.children.forEach( ( c, i ) => ( c.visible = i < k ) );
				lastPHKey = phKey;
				changes.geometry = true;

			}

			tierMeshes.forEach( ( mesh, i ) => setVisible( mesh, i < n, changes ) );
			setVisible( shieldMesh, !! layout.shield, changes );
			setVisible( coneMesh, !! layout.cone, changes );
			for ( let i = 0; i < n; i ++ ) applyFinish( tierMeshes[ i ].mats, ph.list[ i ], phThick, ph.whiteUndersides );
			// A bowl's side A is its inside, which faces the bulb: the white goes there.
			applyFinish( [ shieldMesh.mats[ 1 ], shieldMesh.mats[ 0 ] ], ph.shield, phThick, ph.whiteUndersides );
			applyFinish( coneMesh.mats, ph.cone, phThick, false );

		}

		phGroup.position.y = bodyY;
		applyStickMaterial( ribsMat, rb );
		applyStickMaterial( weaveMat, wv );

		if ( isOrbs ) {

			const orbKey = JSON.stringify( [ ob.branches, ob.levels, ob.spread, ob.length, ob.count, ob.size, ob.stretch ] );
			if ( orbKey !== lastOrbKey ) {

				orbRods.geometry.dispose();
				orbRods.geometry = buildTubesGeometry( orbLayout.rods.map( rod => {

					const dir = rod.to.clone().sub( rod.from ).normalize();
					const helper = Math.abs( dir.y ) < 0.9 ? new Vector3( 0, 1, 0 ) : new Vector3( 1, 0, 0 );
					return { points: [ rod.from, rod.to ], side: new Vector3().crossVectors( dir, helper ).normalize() };

				} ), 0.0032 );
				lastOrbKey = orbKey;
				changes.geometry = true;

			}

			orbGroup.position.y = bodyY + bodyH;
			const bulbR = Math.min( bs.size, ob.size * 0.38 );
			for ( let i = 0; i < MAX_ORBS; i ++ ) {

				const o = orbs[ i ];
				const pos = orbLayout.orbs[ i ];
				const on = !! pos;
				o.glass.visible = o.bulb.visible = on;
				o.light.visible = on && mode === 'Preview';
				o.hemis.forEach( h => ( h.visible = on && mode !== 'Preview' ) );
				if ( ! on ) continue;

				o.glass.position.copy( pos );
				o.glass.scale.set( ob.size, ob.size * ob.stretch, ob.size );
				o.bulb.position.copy( pos );
				o.bulb.scale.setScalar( bulbR );
				o.light.position.copy( pos );
				for ( const h of o.hemis ) {

					h.position.copy( pos );
					h.target.position.set( pos.x, pos.y + h.userData.dir, pos.z );
					h.radius = bulbR * 0.9;

				}

				const mat = o.glass.material;
				mat.color.set( ob.color );
				mat.roughness = ob.roughness;
				mat.metalness = ob.metalness;
				// Frosted, not clear glass: keep transmission modest so the orb reads as a
				// coloured diffuser rather than a thick refractive ball.
				mat.transmission = Math.min( ob.translucency, 0.55 );
				mat.thickness = ob.size * 0.35;
				mat.attenuationColor.set( ob.color );
				mat.attenuationDistance = ob.translucency > 0 ? ob.size * 3.2 : Infinity;

			}

		} else {

			for ( const o of orbs ) {

				o.glass.visible = o.bulb.visible = o.light.visible = false;
				o.hemis.forEach( h => ( h.visible = false ) );

			}

		}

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
		const n = isOrbs ? 0 : bs.count;
		const bulbCenterY = bodyY + ( isPH ? layout.bulbY : s.height * bs.height );
		// Floor lamps hold the socket under the bulb; pendants hang the bulb below it.
		const up = pendant ? 1 : - 1;
		const hubY = bulbCenterY + up * ( bs.size + 0.04 + ( n > 1 ? bs.stagger / 2 : 0 ) );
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
			const t = ( y - bodyY ) / s.height;
			const innerR = isPH
				? ( layout.shield ? layout.shield.rRim : layout.tiers[ layout.tiers.length - 1 ].rIn ) * 0.8
				: shadeRadius( { ...s, pleatDepth: 0 }, Math.min( Math.max( t, 0 ), 1 ), 0 ) - thick;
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
			b.socket.position.set( pos.x, pos.y + up * ( bs.size + 0.018 ), pos.z );
			placeRod( b.arm, new Vector3( 0, hubY, 0 ), new Vector3( pos.x, pos.y + up * ( bs.size + 0.04 ), pos.z ) );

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

		setVisible( base, ! pendant, changes );
		setVisible( pole, ! pendant, changes );
		setVisible( hub, ! isOrbs, changes );
		pole.position.y = ( 0.028 + hubY ) / 2;
		pole.scale.y = hubY - 0.028;
		hub.position.y = hubY;

		// Pendant suspension: canopy on the ceiling, then a cord or rod down to the hub
		// (shades) or the PH top cap, which a stem joins to the hub.
		setVisible( canopy, pendant, changes );
		setVisible( cord, pendant, changes );
		setVisible( stem, pendant && isPH, changes );
		if ( pendant ) {

			const rodMount = mt.suspension === 'rod';
			cordMat.color.set( mt.cordColor );
			canopy.material = rodMount ? metal : cordMat;
			cord.material = rodMount ? metal : cordMat;
			canopy.scale.set( mt.canopy / 2, 0.03, mt.canopy / 2 );
			canopy.position.y = ROOM.height - 0.015;
			const capTop = isOrbs ? bodyY + bodyH : isPH ? bodyY + layout.tiers[ 0 ].yTop + 0.035 - phThick : hubY;
			const r = rodMount ? 0.006 : 0.0025;
			placeRod( cord, new Vector3( 0, ROOM.height - 0.03, 0 ), new Vector3( 0, capTop, 0 ) );
			cord.scale.x = cord.scale.z = r;
			if ( isPH ) placeRod( stem, new Vector3( 0, capTop - 0.035, 0 ), new Vector3( 0, hubY, 0 ) );

		}

		// Spider: three rods from the hub to the top rim.
		setVisible( spider, ! isPH && ! isOrbs, changes );
		spider.position.y = bodyY;
		const spiderKey = isPH || isOrbs ? 'off' : JSON.stringify( [ s, hubY - bodyY ] );
		if ( spiderKey !== lastSpiderKey ) {

			spider.geometry.dispose();
			spider.geometry = isPH || isOrbs ? new BufferGeometry() : buildTubesGeometry( [ 0, 1, 2 ].map( k => {

				const a = k * Math.PI * 2 / 3 + Math.PI / 4 + Math.PI / 3;
				return { points: spiderPath( s, hubY - bodyY, a, 0.0035 ), side: new Vector3( - Math.sin( a ), 0, Math.cos( a ) ) };

			} ), 0.0035 );
			lastSpiderKey = spiderKey;
			changes.geometry = true;

		}

		// Moving meshes invalidates the path tracer's BVH, not just its materials.
		const placeKey = JSON.stringify( [ bodyY, mt, bs.count, bs.ringRadius, bs.height, bs.stagger, bs.size, isOrbs, ob ] );
		if ( placeKey !== lastPlaceKey ) {

			lastPlaceKey = placeKey;
			changes.geometry = true;

		}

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

		// PH: the tiers intercept `cov` of the flux; their undersides send most of it on into
		// the room (down and outwards), translucent tiers pass some straight through.
		let phT = 0, cov = 0, underAlbedo = 0;
		if ( isPH ) {

			const nt = tierCount( ph );
			cov = phCoverage( layout );
			for ( let i = 0; i < nt; i ++ ) {

				const f = ph.list[ i ];
				const under = new Color( ph.whiteUndersides && f.translucency === 0 ? '#f2efe8' : f.color );
				const a = 0.2126 * under.r + 0.7152 * under.g + 0.0722 * under.b;
				const tt = f.translucency * f.translucency * ( 1 - f.metalness ) * Math.exp( - 1.5 );
				underAlbedo += ( f.metalness > 0 && ! ph.whiteUndersides ? 0.85 : a * ( 1 - tt ) ) / nt;
				phT += tt / nt;

			}

			changes.escape = Math.min( 1, ( 1 - cov ) + cov * ( phT + underAlbedo * 0.9 ) );

		}

		if ( isOrbs ) {

			const lit = orbLayout.orbs.length;
			const color = lightColor( bs.kelvin, state.render.whiteBalance, _c );
			const candela = bs.lumens / ( 4 * Math.PI );
			totalCd = candela * lit;
			avgColor.copy( color );
			changes.escape = 1;
			for ( let i = 0; i < lit; i ++ ) {

				const o = orbs[ i ];
				o.light.color.copy( color );
				o.light.intensity = candela;
				for ( const h of o.hemis ) {

					h.color.copy( color );
					h.intensity = candela;

				}

				o.bulb.material.emissive.copy( color );
				o.bulb.material.emissiveIntensity = mode === 'Preview' ? bs.lumens / ( Math.PI * 4 * Math.PI * Math.max( bs.size, 0.008 ) ** 2 ) * 0.02 : 0;
				o.glass.material.emissive.copy( color ).multiply( o.glass.material.color );
				// Modest preview glow: the point light inside already lights the room, and a
				// bright emissive shell washes the frosted glass out to a white blob.
				o.glass.material.emissiveIntensity = mode === 'Preview' ? ob.translucency * candela / ( ob.size * ob.size ) * 0.003 : 0;

			}

		}

		for ( let i = 0; i < n; i ++ ) {

			const b = bulbs[ i ];
			b.diffuse.color.copy( b.light.color ).multiply( isPH ? _c.set( '#fff' ) : tint );
			b.diffuse.intensity = b.light.intensity * ( isPH ? phT * cov : T ) * 0.8;

		}

		bounce.visible = isPH && mode === 'Preview';
		if ( ! isOrbs ) {

			for ( const o of orbs ) {

				o.glass.material.emissive.setRGB( 0, 0, 0 );
				o.glass.material.emissiveIntensity = 0;

			}

		}
		if ( isPH ) {

			const lowest = layout.tiers[ layout.tiers.length - 1 ];
			bounce.position.set( 0, bodyY + lowest.yRim - 0.01, 0 );
			bounce.target.position.set( 0, 0, 0 );
			bounce.color.copy( avgColor );
			// Reflected flux leaves the stack roughly as a downward Lambertian lobe: I₀ = Φ / π.
			bounce.intensity = totalCd * 4 * Math.PI * cov * underAlbedo * 0.75 / Math.PI;

		}

		// Ribs inside a glowing skin read as darker lines in the preview glow.
		const useMask = mode === 'Preview' && skin && rb.enabled && rb.placement === 'inside' && ! isPH && ! isOrbs;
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

			// Translucent (opal) tiers glow from the light they pass.
			if ( isPH ) {

				const shells = [ ...layout.tiers.map( ( t, i ) => [ tierMeshes[ i ], t, ph.list[ i ] ] ) ];
				if ( layout.shield ) shells.push( [ shieldMesh, layout.shield, ph.shield ] );
				for ( const [ mesh, t, f ] of shells ) {

					const tt = f.translucency * f.translucency * ( 1 - f.metalness ) * Math.exp( - 1.5 );
					const rm = ( t.rIn + t.rRim ) / 2, dy = ( t.yRim ?? 0 ) - layout.bulbY;
					const irr = totalCd / ( rm * rm + dy * dy );
					for ( const mat of mesh.mats ) {

						mat.emissive.copy( avgColor ).multiply( mat.color );
						mat.emissiveIntensity = tt * irr / Math.PI * 0.3;

					}

				}

			}

		} else {

			outerMat.emissive.setRGB( 0, 0, 0 );
			outerMat.emissiveIntensity = 0;
			innerMat.emissive.setRGB( 0, 0, 0 );
			ribsMat.emissive.setRGB( 0, 0, 0 );
			weaveMat.emissive.setRGB( 0, 0, 0 );
			for ( const mesh of [ ...tierMeshes, shieldMesh, coneMesh ] ) mesh.mats.forEach( mat => mat.emissive.setRGB( 0, 0, 0 ) );

		}

		envMode = mode;
		applyEnvironment();

		head.position.set( 0, 0, 0 );
		head.visible = true;
		if ( armCount === 1 ) {

			setVisible( armMesh, false, changes );
			for ( let i = 1; i < heads.length; i ++ ) heads[ i ].visible = false;

		} else {

			const branchY = pendant ? ROOM.height - mt.drop * 0.42 : Math.max( 0.45, s.mount * 0.62 );
			const branch = new Vector3( 0, branchY, 0 );
			const curves = [];
			for ( let i = 0; i < armCount; i ++ ) {

				const curve = armCurve( branch, mt.armList[ i ], i, armCount, pendant );
				curves.push( curve );
				const tip = curve.tip;
				heads[ i ].visible = true;
				heads[ i ].position.copy( tip );
				if ( i > 0 ) copyHead( head, heads[ i ] );
				heads[ i ].position.copy( tip );

			}

			for ( let i = armCount; i < heads.length; i ++ ) heads[ i ].visible = false;

			const armKey = JSON.stringify( [ branchY, armCount, mt.armList, pendant ] );
			if ( armKey !== lastArmKey ) {

				armMesh.geometry.dispose();
				armMesh.geometry = buildTubesGeometry( curves.map( curve => ( {
					points: curve.points,
					side: new Vector3( - Math.sin( curve.yaw ), 0, Math.cos( curve.yaw ) ),
				} ) ), 0.007 );
				lastArmKey = armKey;
				changes.geometry = true;

			}

			setVisible( armMesh, true, changes );
			if ( pendant ) {

				placeRod( cord, new Vector3( 0, ROOM.height - 0.03, 0 ), branch );
				cord.scale.x = cord.scale.z = mt.suspension === 'rod' ? 0.006 : 0.0025;

			} else {

				pole.position.y = ( 0.028 + branchY ) / 2;
				pole.scale.y = branchY - 0.028;

			}

			changes.geometry = true;

		}

		const spread = armCount > 1 ? 0.45 : 0;
		changes.center = new Vector3( 0, ( armCount > 1 ? ( pendant ? ROOM.height - mt.drop : s.mount ) : bodyY ) + bodyH / 2, 0 );
		changes.radius = ( isOrbs ? orbLayout.radius : isPH ? ph.diameter / 2 : Math.max( s.topRadius, s.bottomRadius ) + Math.max( s.bulge, 0 ) * ( 1 + ( s.lobeDepth || 0 ) ) ) + spread;
		return changes;

	}

	return { group, update, setEnvironment, shade, ribsMesh, weaveMesh, ribsGhost, orbGroup };

}
