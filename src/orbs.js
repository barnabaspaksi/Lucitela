import { Vector3 } from 'three';

export const MAX_ORBS = 12;

export const ORB_FINISHES = {
	'Frosted white': { color: '#f4f1ea', roughness: 0.42, metalness: 0, translucency: 0.82 },
	'Frosted black': { color: '#141312', roughness: 0.62, metalness: 0, translucency: 0.38 },
};

export function defaultOrbs() {

	return {
		enabled: false, branches: 3, levels: 2, spread: 52, length: 0.24, count: 9,
		size: 0.055, stretch: 1.15, preset: 'Frosted white', ...ORB_FINISHES[ 'Frosted white' ],
	};

}

// Branching skeleton for a pendant constellation. The root sits at the origin and the
// rods grow downward (−Y). Each split fans `branches` children around the parent
// direction, tilted out by `spread` degrees. Orbs sit on the tips first, then on joints
// if the requested count is higher than the tip count.
export function constellationLayout( orbs ) {

	const branches = Math.max( 1, Math.min( 4, Math.round( orbs.branches ) ) );
	const levels = Math.max( 1, Math.min( 3, Math.round( orbs.levels ) ) );
	const spread = orbs.spread * Math.PI / 180;
	const length = orbs.length;
	const rods = [];
	const tips = [];
	const joints = [];

	const down = new Vector3( 0, - 1, 0 );
	const hub = down.clone().multiplyScalar( length * 0.55 );
	rods.push( { from: new Vector3(), to: hub.clone() } );
	joints.push( hub.clone() );

	function basis( dir ) {

		const n = dir.clone().normalize();
		const helper = Math.abs( n.y ) < 0.9 ? new Vector3( 0, 1, 0 ) : new Vector3( 1, 0, 0 );
		const x = new Vector3().crossVectors( helper, n ).normalize();
		const y = new Vector3().crossVectors( n, x ).normalize();
		return { n, x, y };

	}

	function grow( origin, dir, level, yaw ) {

		const end = origin.clone().addScaledVector( dir, length * ( level === 1 ? 1 : 0.82 ) );
		rods.push( { from: origin.clone(), to: end.clone() } );
		if ( level >= levels ) {

			tips.push( end.clone() );
			return;

		}

		joints.push( end.clone() );
		const { n, x, y } = basis( dir );
		for ( let i = 0; i < branches; i ++ ) {

			const a = yaw + ( i / branches ) * Math.PI * 2;
			const radial = x.clone().multiplyScalar( Math.cos( a ) ).addScaledVector( y, Math.sin( a ) );
			const next = n.clone().multiplyScalar( Math.cos( spread ) ).addScaledVector( radial, Math.sin( spread ) ).normalize();
			// Keep every arm heading downward so the constellation hangs.
			if ( next.y > - 0.15 ) next.y = - 0.15;
			next.normalize();
			grow( end, next, level + 1, a + Math.PI / branches );

		}

	}

	const { x, y } = basis( down );
	for ( let i = 0; i < branches; i ++ ) {

		const a = ( i / branches ) * Math.PI * 2 + Math.PI / branches;
		const radial = x.clone().multiplyScalar( Math.cos( a ) ).addScaledVector( y, Math.sin( a ) );
		const dir = down.clone().multiplyScalar( Math.cos( spread ) ).addScaledVector( radial, Math.sin( spread ) ).normalize();
		grow( hub, dir, 1, a );

	}

	const count = Math.max( 1, Math.min( MAX_ORBS, Math.round( orbs.count ) ) );
	const mids = rods.map( rod => rod.from.clone().lerp( rod.to, 0.55 ) );
	const spots = [ ...tips, ...joints, ...mids ];
	const orbsOut = [];
	for ( let i = 0; i < count && i < spots.length; i ++ ) {

		orbsOut.push( spots[ i ].clone().add( new Vector3( 0, - orbs.size * orbs.stretch * 0.15, 0 ) ) );

	}

	let minY = 0, maxR = 0;
	for ( const p of orbsOut ) {

		minY = Math.min( minY, p.y - orbs.size * orbs.stretch );
		maxR = Math.max( maxR, Math.hypot( p.x, p.z ) + orbs.size );

	}

	for ( const rod of rods ) {

		maxR = Math.max( maxR, Math.hypot( rod.to.x, rod.to.z ) );

	}

	return { rods, orbs: orbsOut, height: - minY, radius: maxR };

}
