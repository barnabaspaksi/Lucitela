import {
	Group, Mesh, PlaneGeometry, BoxGeometry, MeshStandardMaterial, MeshBasicMaterial,
	CanvasTexture, RepeatWrapping, SRGBColorSpace, RectAreaLight, Color,
} from 'three';
import { lightColor } from './kelvin.js';

export const ROOM = { width: 5, depth: 4.5, height: 2.7 };

function woodTexture( tone ) {

	const c = document.createElement( 'canvas' );
	c.width = 1024; c.height = 1024;
	const ctx = c.getContext( '2d' );
	const base = new Color( tone );
	const planks = 8, pw = c.width / planks;
	let seed = 7;
	const rnd = () => ( seed = ( seed * 16807 ) % 2147483647 ) / 2147483647;
	for ( let i = 0; i < planks; i ++ ) {

		const off = rnd() * c.height;
		for ( const y0 of [ off - c.height, off ] ) {

			const len = c.height * ( 0.5 + rnd() * 0.5 );
			const k = 0.82 + rnd() * 0.3;
			const col = base.clone().multiplyScalar( k );
			ctx.fillStyle = `#${ col.getHexString() }`;
			ctx.fillRect( i * pw, y0, pw, c.height );
			for ( let g = 0; g < 40; g ++ ) {

				const x = i * pw + rnd() * pw, a = 0.04 + rnd() * 0.06;
				ctx.strokeStyle = `rgba(30,15,5,${ a })`;
				ctx.lineWidth = 1 + rnd() * 2;
				ctx.beginPath();
				ctx.moveTo( x, y0 );
				ctx.bezierCurveTo( x + rnd() * 8 - 4, y0 + len * 0.3, x + rnd() * 8 - 4, y0 + len * 0.6, x, y0 + c.height );
				ctx.stroke();

			}

			ctx.fillStyle = 'rgba(20,10,5,0.55)';
			ctx.fillRect( i * pw, y0 + len, pw, 3 );

		}

		ctx.fillStyle = 'rgba(20,10,5,0.6)';
		ctx.fillRect( i * pw, 0, 2, c.height );

	}

	const tex = new CanvasTexture( c );
	tex.wrapS = tex.wrapT = RepeatWrapping;
	tex.repeat.set( 2.5, 2.5 );
	tex.colorSpace = SRGBColorSpace;
	tex.anisotropy = 8;
	return tex;

}

export function createRoom() {

	const { width: W, depth: D, height: H } = ROOM;
	const group = new Group();

	const wallMat = new MeshStandardMaterial( { color: '#dcd5ca', roughness: 0.95 } );
	const ceilMat = new MeshStandardMaterial( { color: '#efebe4', roughness: 0.95 } );
	const floorMat = new MeshStandardMaterial( { roughness: 0.5 } );
	const trimMat = new MeshStandardMaterial( { color: '#f2efe9', roughness: 0.6 } );

	const floor = new Mesh( new PlaneGeometry( W, D ), floorMat );
	floor.rotation.x = - Math.PI / 2;
	const ceiling = new Mesh( new PlaneGeometry( W, D ), ceilMat );
	ceiling.rotation.x = Math.PI / 2;
	ceiling.position.y = H;
	group.add( floor, ceiling );

	const walls = [
		[ W, [ 0, H / 2, - D / 2 ], 0 ],
		[ W, [ 0, H / 2, D / 2 ], Math.PI ],
		[ D, [ - W / 2, H / 2, 0 ], Math.PI / 2 ],
		[ D, [ W / 2, H / 2, 0 ], - Math.PI / 2 ],
	];
	for ( const [ len, p, ry ] of walls ) {

		const wall = new Mesh( new PlaneGeometry( len, H ), wallMat );
		wall.position.set( ...p );
		wall.rotation.y = ry;
		const skirting = new Mesh( new BoxGeometry( len, 0.08, 0.015 ), trimMat );
		skirting.position.set( 0, - H / 2 + 0.04, 0.0075 );
		wall.add( skirting );
		group.add( wall );

	}

	// Dusk window on the back wall: an area light (physically sampled by the path tracer)
	// plus a glowing pane for the rasterized preview.
	const win = { x: 0.9, y: 1.45, w: 1.1, h: 1.35 };
	const frameMat = new MeshStandardMaterial( { color: '#f2efe9', roughness: 0.5 } );
	const frame = new Group();
	frame.position.set( win.x, win.y, - D / 2 );
	for ( const [ w, h, x, y ] of [
		[ win.w + 0.1, 0.05, 0, win.h / 2 + 0.025 ], [ win.w + 0.1, 0.05, 0, - win.h / 2 - 0.025 ],
		[ 0.05, win.h, win.w / 2 + 0.025, 0 ], [ 0.05, win.h, - win.w / 2 - 0.025, 0 ], [ 0.03, win.h, 0, 0 ],
	] ) {

		const bar = new Mesh( new BoxGeometry( w, h, 0.06 ), frameMat );
		bar.position.set( x, y, 0.03 );
		frame.add( bar );

	}

	const pane = new Mesh( new PlaneGeometry( win.w, win.h ), new MeshBasicMaterial( { color: '#000' } ) );
	pane.position.set( 0, 0, 0.002 );
	frame.add( pane );
	const windowLight = new RectAreaLight( '#fff', 1, win.w, win.h );
	windowLight.position.set( win.x, win.y, - D / 2 + 0.004 );
	windowLight.lookAt( win.x, win.y, 0 );
	group.add( frame, windowLight );

	group.traverse( o => {

		if ( o.isMesh ) o.receiveShadow = true;

	} );

	let lastTone = null;
	function update( room, whiteBalance ) {

		wallMat.color.set( room.wallColor );
		if ( room.floorTone !== lastTone ) {

			floorMat.map?.dispose();
			floorMat.map = woodTexture( room.floorTone );
			floorMat.needsUpdate = true;
			lastTone = room.floorTone;

		}

		const c = lightColor( room.windowKelvin, whiteBalance );
		windowLight.color.copy( c );
		windowLight.intensity = room.windowNits;
		windowLight.visible = room.windowNits > 0;
		pane.material.color.copy( c ).multiplyScalar( room.windowNits );

	}

	return { group, update, pane, windowLight };

}
