// Headless smoke test + screenshots: node scripts/capture.mjs [url] [outDir]
import { chromium } from 'playwright';
import fs from 'node:fs';

const url = process.argv[ 2 ] || 'http://localhost:5173/';
const out = process.argv[ 3 ] || 'captures';
const samples = Number( process.env.SAMPLES || 64 );
const looks = ( process.env.LOOKS || 'Paper drum' ).split( ',' );
fs.mkdirSync( out, { recursive: true } );

const browser = await chromium.launch( {
	executablePath: process.env.CHROME || undefined,
	args: [ '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist' ],
} );
const page = await browser.newPage( { viewport: { width: Number( process.env.W || 1280 ), height: Number( process.env.H || 800 ) } } );
const errors = [];
page.on( 'pageerror', e => errors.push( e.message ) );
page.on( 'console', m => m.type() === 'error' && errors.push( m.text() ) );
await page.goto( url );
await page.waitForFunction( () => window.lucitela );

if ( process.env.CAMERA ) {

	// CAMERA="x,y,z,targetX,targetY,targetZ"
	await page.evaluate( v => {

		const [ x, y, z, tx, ty, tz ] = v.split( ',' ).map( Number );
		const { camera, controls } = window.lucitela;
		camera.position.set( x, y, z );
		controls.target.set( tx, ty, tz );
		controls.update();

	}, process.env.CAMERA );

}

for ( const look of looks ) {

	const slug = look.toLowerCase().replace( /[^a-z0-9]+/g, '-' );
	await page.evaluate( name => {

		const c = window.lucitela.ui.controllersRecursive().find( x => x.property === 'look' );
		c.setValue( name );
		window.lucitela.ui.controllersRecursive().find( x => x.property === 'mode' ).setValue( 'Preview' );

	}, look );
	if ( process.env.SETUP ) {

		// SETUP: JavaScript run after the look is applied, with `state` in scope,
		// e.g. SETUP="state.mount.type = 'pendant'".
		await page.evaluate( code => {

			const { state, ui, applyState } = window.lucitela;
			new Function( 'state', code )( state );
			ui.controllersRecursive().forEach( c => c.updateDisplay() );
			ui.sync?.();
			applyState();

		}, process.env.SETUP );

	}

	await page.waitForTimeout( 1500 );
	if ( process.env.HIDE_GUI ) await page.evaluate( () => window.lucitela.ui.hide() );
	await page.screenshot( { path: `${ out }/${ slug }-preview.png` } );
	await page.evaluate( () => window.lucitela.ui.show() );
	if ( process.env.PREVIEW_ONLY ) continue;

	await page.evaluate( scale => {

		const ctrls = window.lucitela.ui.controllersRecursive();
		ctrls.find( x => x.property === 'renderScale' ).setValue( scale );
		ctrls.find( x => x.property === 'mode' ).setValue( 'Path traced' );

	}, Number( process.env.SCALE || 1 ) );
	await page.waitForTimeout( 2000 );
	if ( process.env.HIDE_GUI ) await page.evaluate( () => window.lucitela.ui.hide() );
	await page.waitForFunction( n => window.lucitela.pathTracer.samples >= n, samples, { timeout: 120 * 60e3, polling: 1000 } );
	await page.screenshot( { path: `${ out }/${ slug }-pathtraced.png` } );
	await page.evaluate( () => window.lucitela.ui.show() );
	console.log( look, 'done', await page.evaluate( () => window.lucitela.pathTracer.samples ) );

}

console.log( errors.length ? 'ERRORS:\n' + errors.join( '\n' ) : 'no page errors' );
await browser.close();
