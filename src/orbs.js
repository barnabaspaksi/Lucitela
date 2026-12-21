import { Vector3 } from 'three';

export const MAX_ORBS = 12;
export const MIN_ARMS = 3;
export const MAX_ARMS = 6;

export const ORB_FROST = { color: '#f4f1ea', roughness: 0.62, metalness: 0, translucency: 0.42 };
export const ORB_DARK = '#3a3834';

export function defaultOrbs() {

	return {
		enabled: false, branches: 4, levels: 2, spread: 52, length: 0.24, count: 8,
		size: 0.055, stretch: 1.15, preset: 'Frosted', ...ORB_FROST,
	};

}

// Keep the skeleton inside the simple set: 3–6 arms, each arm either one tip or a
// two-way fork. Orb count always equals the number of tips, so every branch end
// carries a bulb and no control can leave an empty branch.
export function normalizeOrbs( orbs ) {

	orbs.branches = Math.max( MIN_ARMS, Math.min( MAX_ARMS, Math.round( orbs.branches || MIN_ARMS ) ) );
	orbs.levels = orbs.levels >= 2 ? 2 : 1;
	orbs.count = tipCount( orbs );
	// Older saves used a Frosted black finish. Keep those lamps, as a dark frosted colour.
	if ( orbs.preset === 'Frosted black' ) {

		orbs.color = ORB_DARK;
		orbs.roughness = ORB_FROST.roughness;
		orbs.translucency = ORB_FROST.translucency;
		orbs.metalness = 0;

	}

	orbs.preset = 'Frosted';
	return orbs;

}

export function tipCount( orbs ) {

	const arms = Math.max( MIN_ARMS, Math.min( MAX_ARMS, Math.round( orbs.branches || MIN_ARMS ) ) );
	return arms * ( orbs.levels >= 2 ? 2 : 1 );

}

// Branching skeleton for a pendant constellation. The root sits at the origin and the
// rods grow downward (−Y). `branches` arms leave the hub; when `levels` is 2 each arm
// forks in two. Every tip carries an orb.
export function constellationLayout( orbs ) {

	const cfg = normalizeOrbs( { ...orbs } );
	const arms = cfg.branches;
	const split = cfg.levels >= 2;
	orbs = cfg;
	const spread = orbs.spread * Math.PI / 180;
	const length = orbs.length;
	const rods = [];
	const tips = [];

	const down = new Vector3( 0, - 1, 0 );
	const hub = down.clone().multiplyScalar( length * 0.55 );
	rods.push( { from: new Vector3(), to: hub.clone() } );

	function basis( dir ) {

		const n = dir.clone().normalize();
		const helper = Math.abs( n.y ) < 0.9 ? new Vector3( 0, 1, 0 ) : new Vector3( 1, 0, 0 );
		const x = new Vector3().crossVectors( helper, n ).normalize();
		const y = new Vector3().crossVectors( n, x ).normalize();
		return { n, x, y };

	}

	function aim( dir, spreadRad, yaw ) {

		const { n, x, y } = basis( dir );
		const radial = x.clone().multiplyScalar( Math.cos( yaw ) ).addScaledVector( y, Math.sin( yaw ) );
		const next = n.clone().multiplyScalar( Math.cos( spreadRad ) ).addScaledVector( radial, Math.sin( spreadRad ) ).normalize();
		if ( next.y > - 0.15 ) next.y = - 0.15;
		return next.normalize();

	}

	for ( let i = 0; i < arms; i ++ ) {

		const yaw = ( i / arms ) * Math.PI * 2 + Math.PI / arms;
		const dir = aim( down, spread, yaw );
		const elbow = hub.clone().addScaledVector( dir, length );
		rods.push( { from: hub.clone(), to: elbow.clone() } );

		if ( ! split ) {

			tips.push( elbow );
			continue;

		}

		for ( let k = 0; k < 2; k ++ ) {

			const fork = aim( dir, spread * 0.72, yaw + ( k ? 0.7 : - 0.7 ) );
			const tip = elbow.clone().addScaledVector( fork, length * 0.82 );
			rods.push( { from: elbow.clone(), to: tip.clone() } );
			tips.push( tip );

		}

	}

	const drop = orbs.size * orbs.stretch * 0.15;
	const orbsOut = tips.map( tip => tip.clone().add( new Vector3( 0, - drop, 0 ) ) );

	let minY = 0, maxR = 0;
	for ( const p of orbsOut ) {

		minY = Math.min( minY, p.y - orbs.size * orbs.stretch );
		maxR = Math.max( maxR, Math.hypot( p.x, p.z ) + orbs.size );

	}

	for ( const rod of rods ) {

		maxR = Math.max( maxR, Math.hypot( rod.to.x, rod.to.z ) );

	}

	return { rods, orbs: orbsOut, tips, height: - minY, radius: maxR };

}
