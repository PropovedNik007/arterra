/**
 * Instanced starfield. Each star is one camera-facing quad that the vertex
 * shader stretches between where the star is now (head) and where it was a
 * moment ago (tail), so drift, warp, collapse, burst and scroll all produce
 * real streaks without touching the position buffers on the CPU. The
 * hold's gravity (gravity.js) bends and spins them around the sign, the
 * head with this frame's values and the tail with lagged ones, so the pull
 * draws itself as arcs.
 */
import {
	AdditiveBlending,
	InstancedBufferAttribute,
	InstancedBufferGeometry,
	Mesh,
	PlaneGeometry,
	ShaderMaterial,
	Vector2,
	Vector3
} from 'three';
import { gravityChunk } from './gravity.js';

const vertex = /* glsl */ `
	uniform float uTravel;
	uniform float uTrail;
	uniform float uCollapse;
	uniform float uCollapsePrev;
	uniform float uBurst;
	uniform float uBurstPrev;
	uniform float uTime;
	uniform float uTwinkle;
	uniform float uAlpha;
	uniform float uZFar;
	uniform float uDepth;
	uniform float uNear;
	uniform vec2 uRes;
	uniform float uGravity;
	uniform float uGravityPrev;
	uniform float uOrbit;
	uniform float uOrbitPrev;
	attribute vec3 aStar;
	attribute vec4 aRand;
	varying vec2 vLocal;
	varying float vLen;
	varying float vRad;
	varying float vAlpha;
	varying vec3 vColor;

	mat2 rot(float a) { float c = cos(a), s = sin(a); return mat2(c, -s, s, c); }
	${gravityChunk}

	float gPull;
	vec3 shape(vec3 p, float c, float b, float g, float o) {
		// The hold's gravity first (a lens and an orbit around the sign), then
		// the collapse into it, then the bang's burst out of it.
		p = gravitate(p, g, o, 1.0);
		vec2 cen = gravityCentre(p.z);
		vec2 d = p.xy - cen;
		float r = length(d);
		float k = clamp(c * (1.2 + aRand.w * 0.6) - aRand.z * 0.2, 0.0, 1.0);
		float pull = k * k * (3.0 - 2.0 * k);
		gPull = pull;
		p.xy = cen + rot(c * c * (1.2 + 7.0 / (1.0 + r * 0.3))) * d;
		p = mix(p, uSign, pull);
		vec2 from = gravityCentre(p.z);
		p.xy = from + (p.xy - from) * (1.0 + b * (0.5 + aRand.x * 1.6));
		p.z += b * (1.5 + aRand.y * 5.0);
		return p;
	}

	void main() {
		float z = mod(aStar.z + uTravel - uZFar, uDepth) + uZFar;
		vec3 head = shape(vec3(aStar.xy, z), uCollapse, uBurst, uGravity, uOrbit);
		float swallowed = smoothstep(0.6, 0.97, gPull); // stars vanish into the singularity
		vec3 tail = shape(vec3(aStar.xy, z - uTrail), uCollapsePrev, uBurstPrev, uGravityPrev, uOrbitPrev);
		vec4 vh = modelViewMatrix * vec4(head, 1.0);
		vec4 vt = modelViewMatrix * vec4(tail, 1.0);
		float depth = -vh.z;
		if (depth < 0.2) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
		if (vt.z > -0.2) vt.xyz = vh.xyz + (vt.xyz - vh.xyz) * ((-0.2 - vh.z) / (vt.z - vh.z));
		vec4 ch = projectionMatrix * vh;
		vec4 ct = projectionMatrix * vt;
		vec2 sh = ch.xy / ch.w * 0.5 * uRes;
		vec2 st = ct.xy / ct.w * 0.5 * uRes;

		float size = mix(0.016, 0.07, aRand.x * aRand.x * aRand.x);
		float rad = size * projectionMatrix[1][1] * 0.5 * uRes.y / ch.w;
		float energy = 1.0;
		if (rad < 0.9) { energy = max(rad * rad / 0.81, 0.06); rad = 0.9; }
		rad = min(rad, 26.0);

		vec2 d = sh - st;
		float L = min(length(d), uRes.y * 1.4);
		vec2 dir = L > 0.001 ? normalize(d) : vec2(1.0, 0.0);
		vec2 nrm = vec2(-dir.y, dir.x);
		float along = position.x < 0.0 ? -rad : L + rad;
		vec2 px = st + dir * along + nrm * position.y * rad;
		vLocal = vec2(along, position.y * rad);
		vLen = L;
		vRad = rad;

		float tw = 1.0 - uTwinkle * 0.7 * (0.5 + 0.5 * sin(uTime * (0.7 + aRand.y * 2.6) + aRand.z * 40.0));
		float fadeFar = smoothstep(uZFar, uZFar + 20.0, z);
		// uNear widens the near fade (the still universe: no star swells
		// into a bright blob beside the text).
		float fadeNear = smoothstep(0.5 + uNear, 3.0 + uNear * 1.6, depth);
		float streak = clamp(rad * 8.0 / (L + rad * 8.0), 0.3, 1.0);
		vAlpha = energy * tw * fadeFar * fadeNear * streak * uAlpha * (1.0 - swallowed);

		float hue = aRand.w;
		vColor = hue < 0.6 ? vec3(1.0, 0.95, 0.88) : hue < 0.82 ? vec3(0.72, 0.82, 1.0) : vec3(1.0, 0.6, 0.42);
		vColor *= 0.9 + aRand.x * 1.1;

		gl_Position = vec4(px / (0.5 * uRes) * ch.w, ch.z, ch.w);
	}
`;

const fragment = /* glsl */ `
	varying vec2 vLocal;
	varying float vLen;
	varying float vRad;
	varying float vAlpha;
	varying vec3 vColor;
	void main() {
		float dx = max(max(-vLocal.x, vLocal.x - vLen), 0.0);
		float d = length(vec2(dx, vLocal.y)) / vRad;
		float a = exp(-d * d * 3.2);
		float t = vLen > 0.5 ? clamp(vLocal.x / vLen, 0.0, 1.0) : 1.0;
		a *= mix(0.08, 1.0, t * t);
		a *= vAlpha;
		if (a < 0.003) discard;
		gl_FragColor = vec4(vColor, a);
		#include <tonemapping_fragment>
		#include <colorspace_fragment>
	}
`;

/**
 * @param {number} count
 * @param {{ radius?: number, zFar?: number, zNear?: number }} [options]
 */
export function createStars(count, { radius = 24, zFar = -80, zNear = 30 } = {}) {
	const base = new PlaneGeometry(2, 2);
	const geo = new InstancedBufferGeometry();
	geo.index = base.index;
	geo.setAttribute('position', base.getAttribute('position'));

	const aStar = new Float32Array(count * 3);
	const aRand = new Float32Array(count * 4);
	for (let i = 0; i < count; i++) {
		// Uniform over a disc, with a small hole so nothing sits glued to the axis.
		const r = Math.sqrt(0.004 + Math.random() * 0.996) * radius;
		const a = Math.random() * Math.PI * 2;
		aStar[i * 3] = Math.cos(a) * r;
		aStar[i * 3 + 1] = Math.sin(a) * r;
		aStar[i * 3 + 2] = zFar + Math.random() * (zNear - zFar);
		aRand[i * 4] = Math.random();
		aRand[i * 4 + 1] = Math.random();
		aRand[i * 4 + 2] = Math.random();
		aRand[i * 4 + 3] = Math.random();
	}
	geo.setAttribute('aStar', new InstancedBufferAttribute(aStar, 3));
	geo.setAttribute('aRand', new InstancedBufferAttribute(aRand, 4));
	geo.instanceCount = count;

	const material = new ShaderMaterial({
		uniforms: {
			uTravel: { value: 0 },
			uTrail: { value: 0 },
			uCollapse: { value: 0 },
			uCollapsePrev: { value: 0 },
			uBurst: { value: 0 },
			uBurstPrev: { value: 0 },
			uTime: { value: 0 },
			uTwinkle: { value: 1 },
			uAlpha: { value: 1 },
			uZFar: { value: zFar },
			uDepth: { value: zNear - zFar },
			uNear: { value: 0 },
			uRes: { value: new Vector2(1, 1) },
			uGravity: { value: 0 },
			uGravityPrev: { value: 0 },
			uOrbit: { value: 0 },
			uOrbitPrev: { value: 0 },
			uSign: { value: new Vector3() },
			uCam: { value: new Vector3(0, 0, 1) }
		},
		vertexShader: vertex,
		fragmentShader: fragment,
		transparent: true,
		depthWrite: false,
		blending: AdditiveBlending
	});

	const mesh = new Mesh(geo, material);
	mesh.frustumCulled = false;
	mesh.renderOrder = 2;

	return {
		mesh,
		material,
		dispose() {
			base.dispose();
			geo.dispose();
			material.dispose();
		}
	};
}
