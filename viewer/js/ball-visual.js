// Rotation et texture de présentation uniquement. Le Core ne reçoit aucune rétroaction.
import * as THREE from '../vendor/three.module.min.js';
export const BALL_RADIUS=.11;
export function ballTexture(){
	const c=document.createElement('canvas');c.width=256;c.height=128;
	const g=c.getContext('2d');g.fillStyle='#f7f7ee';g.fillRect(0,0,256,128);
	g.fillStyle='#26374a';
	for(const [x,y] of [[20,34],[82,87],[149,34],[210,87],[80,9],[207,9],[20,119],[149,119]]){
		g.beginPath();
		for(let i=0;i<5;i++){const a=i*Math.PI*2/5-Math.PI/2;g.lineTo(x+15*Math.cos(a),y+15*Math.sin(a));}
		g.closePath();g.fill();
	}
	const t=new THREE.CanvasTexture(c);t.colorSpace=THREE.SRGBColorSpace;return t;
}
/** Vitesse angulaire de roulement (rad/s) dans le repère Three.
 * Le Spin Core représente l'effet aérodynamique, pas la rotation totale au sol.
 */
export function rotationVector(ball){
	if(ball.z<=BALL_RADIUS+.025 && Math.abs(ball.vz||0)<.25)
		return [-(ball.vy||0)/BALL_RADIUS,ball.spinZ||0,-(ball.vx||0)/BALL_RADIUS];
	return [ball.spinX||0,ball.spinZ||0,-(ball.spinY||0)];
}
export function rotateBall(mesh,ball,dt){
	if(!(dt>0&&dt<3))return;
	const axis=new THREE.Vector3(...rotationVector(ball)),speed=axis.length();
	if(speed>1e-5)mesh.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(axis.multiplyScalar(1/speed),speed*dt)).normalize();
}
