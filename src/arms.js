import { Vector3 } from 'three';

export const MAX_MOUNT_ARMS = 3;

export function defaultArmList() {

	return Array.from( { length: MAX_MOUNT_ARMS }, ( _, i ) => ( {
		angle: 32, bulge: 0.14, yaw: i * 120,
	} ) );

}

export function normalizeMountArms( mount ) {

	mount.arms = Math.max( 1, Math.min( MAX_MOUNT_ARMS, Math.round( mount.arms || 1 ) ) );
	const defaults = defaultArmList();
	mount.armList = defaults.map( ( d, i ) => Object.assign( {}, d, mount.armList?.[ i ] ) );
	for ( const arm of mount.armList ) {

		arm.angle = Math.max( 8, Math.min( 70, arm.angle ?? 32 ) );
		arm.bulge = Math.max( 0, Math.min( 0.35, arm.bulge ?? 0.14 ) );

	}

	return mount;

}

// Curve from the stem branch point out to one shade. `angle` is degrees away from
// the stem, `bulge` bows the arm sideways. Floor arms rise to the shade; pendant
// arms reach out and the shade hangs from the tip.
export function armCurve( branch, arm, index, count, pendant, steps = 16 ) {

	const yaw = ( ( arm.yaw ?? index * ( 360 / count ) ) * Math.PI ) / 180;
	const angle = ( arm.angle * Math.PI ) / 180;
	const reach = 0.16 + Math.sin( angle ) * 0.28 + arm.bulge;
	const rise = pendant ? - ( 0.04 + Math.cos( angle ) * 0.06 ) : 0.1 + Math.cos( angle ) * 0.16;
	const tip = new Vector3(
		branch.x + Math.cos( yaw ) * reach,
		branch.y + rise,
		branch.z + Math.sin( yaw ) * reach,
	);
	const mid = branch.clone().lerp( tip, 0.5 );
	mid.x += Math.cos( yaw ) * arm.bulge;
	mid.z += Math.sin( yaw ) * arm.bulge;
	mid.y += pendant ? - arm.bulge * 0.35 : arm.bulge * 0.45;

	const points = [];
	for ( let i = 0; i <= steps; i ++ ) {

		const t = i / steps, u = 1 - t;
		points.push( new Vector3(
			u * u * branch.x + 2 * u * t * mid.x + t * t * tip.x,
			u * u * branch.y + 2 * u * t * mid.y + t * t * tip.y,
			u * u * branch.z + 2 * u * t * mid.z + t * t * tip.z,
		) );

	}

	return { points, tip, yaw };

}
