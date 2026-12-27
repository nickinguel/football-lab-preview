/**
 * Shared 3D actor runtime.
 * Every browser experiment (replay viewer, animation lab, future scenarios)
 * imports its character rig and motion poses here instead of cloning them.
 * Gesture mathematics lives in /motion/poses.js (renderer-independent); anim.js
 * contains only the adapter that applies numeric poses to Three.js character rigs.
 *
 * Important: this module is the browser presentation/animation layer.
 * Football-Core remains the authoritative match simulation; the lab's
 * scripted demonstrations are not yet a live Football-Core simulation.
 */
export { LOOKS, buildPlayer } from './character.js?v=15';
export * as A from './anim.js?v=32';

export { loadHuman, loadPlayerHuman, disposeHuman, humanAppearance } from './human.js';
