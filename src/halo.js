import {
	HalfFloatType, LinearFilter, MeshBasicMaterial, NoBlending, ShaderMaterial, Vector2, WebGLRenderTarget,
} from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

// Tight optical halo around pixels that already sit at or above screen white.
// Thresholding happens after exposure, in linear HDR, so bright translucent shades
// glow while opaque or dark materials stay crisp. The blur is a small half-res
// kernel so the falloff dies within a few dozen pixels of the shade.

const VERT = /* glsl */`
	varying vec2 vUv;
	void main() {
		vUv = uv;
		gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
	}
`;

const THRESHOLD_FRAG = /* glsl */`
	uniform sampler2D tDiffuse;
	uniform float exposure;
	uniform float threshold;
	uniform float knee;
	varying vec2 vUv;
	void main() {
		vec3 c = texture2D( tDiffuse, vUv ).rgb;
		vec3 exposed = c * exposure;
		float lum = dot( exposed, vec3( 0.2126, 0.7152, 0.0722 ) );
		float soft = clamp( lum - threshold + knee, 0.0, 2.0 * knee );
		soft = soft * soft / ( 4.0 * knee + 1e-5 );
		float excess = max( soft, lum - threshold );
		// Compress so a tiny bulb or perforation cannot flood neighbouring dark metal.
		float amount = excess / ( 1.0 + excess );
		gl_FragColor = vec4( exposed * ( amount / max( lum, 1e-5 ) ), 1.0 );
	}
`;

const BLUR_FRAG = /* glsl */`
	uniform sampler2D tDiffuse;
	uniform vec2 direction;
	varying vec2 vUv;
	void main() {
		vec3 c = texture2D( tDiffuse, vUv ).rgb * 0.227027;
		c += texture2D( tDiffuse, vUv + direction * 1.384615 ).rgb * 0.316216;
		c += texture2D( tDiffuse, vUv - direction * 1.384615 ).rgb * 0.316216;
		c += texture2D( tDiffuse, vUv + direction * 3.230769 ).rgb * 0.070270;
		c += texture2D( tDiffuse, vUv - direction * 3.230769 ).rgb * 0.070270;
		gl_FragColor = vec4( c, 1.0 );
	}
`;

const COMPOSITE_FRAG = /* glsl */`
	uniform sampler2D tBeauty;
	uniform sampler2D tBloom;
	uniform float strength;
	uniform float exposure;
	varying vec2 vUv;
	void main() {
		vec3 beauty = texture2D( tBeauty, vUv ).rgb;
		vec3 bloom = texture2D( tBloom, vUv ).rgb;
		gl_FragColor = vec4( beauty + bloom * strength / max( exposure, 1e-5 ), 1.0 );
	}
`;

function hdrTarget( samples = 0 ) {

	const rt = new WebGLRenderTarget( 1, 1, {
		type: HalfFloatType,
		minFilter: LinearFilter,
		magFilter: LinearFilter,
		depthBuffer: samples > 0,
		stencilBuffer: false,
		samples,
	} );
	rt.texture.generateMipmaps = false;
	return rt;

}

function passMaterial( fragmentShader, uniforms ) {

	return new ShaderMaterial( {
		uniforms,
		vertexShader: VERT,
		fragmentShader,
		depthTest: false,
		depthWrite: false,
		blending: NoBlending,
		toneMapped: false,
	} );

}

export function createHalo( renderer ) {

	const size = new Vector2();
	const drawSize = new Vector2();
	let beauty = null, bright = null, blur = null, composite = null;
	let quad = null;
	let thresholdMat = null, blurMat = null, compositeMat = null, blitMat = null;

	function ensure() {

		if ( beauty ) return;

		const samples = renderer.capabilities.isWebGL2 ? 4 : 0;
		beauty = hdrTarget( samples );
		bright = hdrTarget();
		blur = hdrTarget();
		composite = hdrTarget();
		quad = new FullScreenQuad( null );
		thresholdMat = passMaterial( THRESHOLD_FRAG, {
			tDiffuse: { value: null },
			exposure: { value: 1 },
			threshold: { value: 1.05 },
			knee: { value: 0.22 },
		} );
		blurMat = passMaterial( BLUR_FRAG, {
			tDiffuse: { value: null },
			direction: { value: new Vector2() },
		} );
		compositeMat = passMaterial( COMPOSITE_FRAG, {
			tBeauty: { value: null },
			tBloom: { value: null },
			strength: { value: 0.42 },
			exposure: { value: 1 },
		} );
		blitMat = new MeshBasicMaterial( { depthTest: false, depthWrite: false, toneMapped: true } );
		syncSize();

	}

	function syncSize() {

		renderer.getDrawingBufferSize( drawSize );
		const w = Math.max( 1, drawSize.x ), h = Math.max( 1, drawSize.y );
		if ( size.x === w && size.y === h ) return;
		size.set( w, h );
		beauty.setSize( w, h );
		composite.setSize( w, h );
		const hw = Math.max( 1, Math.round( w / 2 ) ), hh = Math.max( 1, Math.round( h / 2 ) );
		bright.setSize( hw, hh );
		blur.setSize( hw, hh );

	}

	function blit( material, target ) {

		quad.material = material;
		renderer.setRenderTarget( target );
		quad.render( renderer );

	}

	function blurInto( source, dest, dx, dy ) {

		blurMat.uniforms.tDiffuse.value = source.texture;
		blurMat.uniforms.direction.value.set( dx / source.width, dy / source.height );
		blit( blurMat, dest );

	}

	function render( drawHdr ) {

		ensure();
		syncSize();

		const prevTarget = renderer.getRenderTarget();
		const prevAutoClear = renderer.autoClear;
		renderer.autoClear = true;
		renderer.setRenderTarget( beauty );
		drawHdr();

		thresholdMat.uniforms.tDiffuse.value = beauty.texture;
		thresholdMat.uniforms.exposure.value = renderer.toneMappingExposure;
		blit( thresholdMat, bright );

		// Two small separable blurs keep the halo local: a tight core plus a short skirt.
		blurInto( bright, blur, 0.85, 0 );
		blurInto( blur, bright, 0, 0.85 );
		blurInto( bright, blur, 1.55, 0 );
		blurInto( blur, bright, 0, 1.55 );

		compositeMat.uniforms.tBeauty.value = beauty.texture;
		compositeMat.uniforms.tBloom.value = bright.texture;
		compositeMat.uniforms.exposure.value = renderer.toneMappingExposure;
		blit( compositeMat, composite );

		blitMat.map = composite.texture;
		renderer.autoClear = true;
		blit( blitMat, null );

		renderer.autoClear = prevAutoClear;
		renderer.setRenderTarget( prevTarget );

	}

	function setSize() {

		if ( beauty ) syncSize();

	}

	function dispose() {

		beauty?.dispose();
		bright?.dispose();
		blur?.dispose();
		composite?.dispose();
		thresholdMat?.dispose();
		blurMat?.dispose();
		compositeMat?.dispose();
		blitMat?.dispose();
		quad?.dispose();
		beauty = bright = blur = composite = quad = null;

	}

	return { render, setSize, dispose };

}
