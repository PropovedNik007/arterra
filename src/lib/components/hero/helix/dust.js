/**
 * Slow dust drifting through the still universe behind the home's tab
 * section: one draw call of soft points, each wandering on its own slow
 * loop and rising a little, all in the vertex shader (no CPU updates). The
 * scene fades it in as the hero scrolls out (uAlpha); in the hero it is off,
 * except during a press-and-hold, when it wakes and spirals in toward the
 * sign (gravity.js, uGravity and uOrbit).
 */
import {
	AdditiveBlending,
	BufferAttribute,
	BufferGeometry,
	Points,
	ShaderMaterial,
	Vector2,
	Vector3
} from 'three';
import { gravityChunk } from './gravity.js';

const vertex = /* glsl */ `
	uniform float uTime;
	uniform float uAlpha;
	uniform float uHalfH;
	uniform float uMaxSize;
	uniform vec2 uSpanY;
	uniform float uGravity;
	uniform float uOrbit;
	attribute vec4 aRand;
	varying float vAlpha;
	varying vec3 vColor;
	${gravityChunk}
	void main() {
		vec3 p = position;
		float t = uTime;
		// A slow wander on its own loop, plus a gentle rise that wraps.
		p.x += sin(t * (0.05 + aRand.x * 0.07) + aRand.y * 6.2832) * (0.5 + aRand.z * 1.1);
		p.z += cos(t * (0.04 + aRand.y * 0.06) + aRand.z * 6.2832) * (0.4 + aRand.x * 0.8);
		p.y = mod(p.y + t * (0.05 + aRand.w * 0.1) - uSpanY.x, uSpanY.y) + uSpanY.x;
		float span = (p.y - uSpanY.x) / uSpanY.y;
		// Dust is light: it swirls in harder than the stars.
		p = gravitate(p, uGravity, uOrbit * 1.6, 1.25);
		vec4 mv = modelViewMatrix * vec4(p, 1.0);
		float depth = max(-mv.z, 0.001);
		float size = mix(0.018, 0.05, aRand.w * aRand.w);
		gl_PointSize = clamp(size * projectionMatrix[1][1] * uHalfH / depth, 1.0, uMaxSize);
		// Fade at the ends of the rise, near the camera, and with a slow shimmer.
		float ends = smoothstep(0.0, 0.12, span) * smoothstep(1.0, 0.88, span);
		float shimmer = 0.75 + 0.25 * sin(t * (0.4 + aRand.y) + aRand.x * 30.0);
		vAlpha = uAlpha * (0.18 + aRand.x * 0.32) * ends * shimmer * smoothstep(2.0, 6.0, depth);
		vColor = aRand.z < 0.55 ? vec3(1.0, 0.86, 0.72) : aRand.z < 0.85 ? vec3(0.7, 0.8, 1.0) : vec3(1.0, 0.62, 0.45);
		gl_Position = projectionMatrix * mv;
	}
`;

const fragment = /* glsl */ `
	varying float vAlpha;
	varying vec3 vColor;
	void main() {
		float d = length(gl_PointCoord - 0.5) * 2.0;
		float a = (1.0 - smoothstep(0.15, 1.0, d)) * vAlpha;
		if (a < 0.003) discard;
		gl_FragColor = vec4(vColor, a);
		#include <tonemapping_fragment>
		#include <colorspace_fragment>
	}
`;

/**
 * @param {number} count
 * @param {{ x?: number, y?: [number, number], z?: [number, number] }} [box] Half-width, and the y and z ranges, world units.
 */
export function createDust(count, { x = 18, y = [-12, 18], z = [-28, 6] } = {}) {
	const positions = new Float32Array(count * 3);
	const rands = new Float32Array(count * 4);
	for (let i = 0; i < count; i++) {
		positions[i * 3] = (Math.random() * 2 - 1) * x;
		positions[i * 3 + 1] = y[0] + Math.random() * (y[1] - y[0]);
		positions[i * 3 + 2] = z[0] + Math.random() * (z[1] - z[0]);
		for (let k = 0; k < 4; k++) rands[i * 4 + k] = Math.random();
	}
	const geometry = new BufferGeometry();
	geometry.setAttribute('position', new BufferAttribute(positions, 3));
	geometry.setAttribute('aRand', new BufferAttribute(rands, 4));

	const material = new ShaderMaterial({
		uniforms: {
			uTime: { value: 0 },
			uAlpha: { value: 0 },
			uHalfH: { value: 300 },
			uMaxSize: { value: 8 },
			uSpanY: { value: new Vector2(y[0], y[1] - y[0]) },
			uGravity: { value: 0 },
			uOrbit: { value: 0 },
			uSign: { value: new Vector3() },
			uCam: { value: new Vector3(0, 0, 1) }
		},
		vertexShader: vertex,
		fragmentShader: fragment,
		transparent: true,
		depthWrite: false,
		blending: AdditiveBlending
	});

	const mesh = new Points(geometry, material);
	mesh.frustumCulled = false;
	mesh.renderOrder = 3;
	mesh.visible = false;

	return {
		mesh,
		material,
		dispose() {
			geometry.dispose();
			material.dispose();
		}
	};
}
