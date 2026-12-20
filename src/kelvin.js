import { Color } from 'three';

// Blackbody colour via Planck's law integrated against the CIE 1931 2° colour
// matching functions (multi-lobe fit from Wyman, Sloan & Shirley 2013), then
// converted to linear sRGB and normalised to unit luminance so lumens stay meaningful.

function lobe( x, mu, s1, s2 ) {

	const t = ( x - mu ) / ( x < mu ? s1 : s2 );
	return Math.exp( - 0.5 * t * t );

}

function cie( l ) {

	return [
		1.056 * lobe( l, 599.8, 37.9, 31.0 ) + 0.362 * lobe( l, 442.0, 16.0, 26.7 ) - 0.065 * lobe( l, 501.1, 20.4, 26.2 ),
		0.821 * lobe( l, 568.8, 46.9, 40.5 ) + 0.286 * lobe( l, 530.9, 16.3, 31.1 ),
		1.217 * lobe( l, 437.0, 11.8, 36.0 ) + 0.681 * lobe( l, 459.0, 26.0, 13.8 ),
	];

}

function planck( lambdaNm, T ) {

	const l = lambdaNm * 1e-9;
	const c2 = 1.4387769e-2;
	return 1 / ( Math.pow( l, 5 ) * ( Math.exp( c2 / ( l * T ) ) - 1 ) );

}

const cache = new Map();

export function kelvinToLinearRGB( kelvin, target = new Color() ) {

	const key = Math.round( kelvin / 10 );
	if ( cache.has( key ) ) return target.copy( cache.get( key ) );

	let X = 0, Y = 0, Z = 0;
	for ( let l = 380; l <= 780; l += 5 ) {

		const p = planck( l, kelvin );
		const [ x, y, z ] = cie( l );
		X += p * x; Y += p * y; Z += p * z;

	}

	X /= Y; Z /= Y; Y = 1;
	let r = 3.2406 * X - 1.5372 * Y - 0.4986 * Z;
	let g = - 0.9689 * X + 1.8758 * Y + 0.0415 * Z;
	let b = 0.0557 * X - 0.2040 * Y + 1.0570 * Z;
	r = Math.max( r, 0 ); g = Math.max( g, 0 ); b = Math.max( b, 0 );

	const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
	const c = new Color().setRGB( r / lum, g / lum, b / lum ); // working space is linear sRGB
	cache.set( key, c );
	return target.copy( c );

}

// Light transport is linear, so dividing every emitter by the white point's colour is an
// exact von Kries white balance of the final image (like a camera's WB setting).
const _wb = new Color();
export function lightColor( kelvin, whiteBalanceKelvin, target = new Color() ) {

	kelvinToLinearRGB( kelvin, target );
	kelvinToLinearRGB( whiteBalanceKelvin, _wb );
	return target.setRGB( target.r / _wb.r, target.g / _wb.g, target.b / _wb.b );

}
