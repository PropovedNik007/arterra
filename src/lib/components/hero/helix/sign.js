/**
 * The arevakhach (eternity sign) built from the site's own toolpath JSON
 * (the same data as the static hero ornament). perimeters[0] is the outer
 * ring, perimeters[1..8] are the eight crescent arms. Everything is authored
 * in the JSON's 1000x1000 units, centred on (500, 500) with y flipped; the
 * caller scales the group down to world units.
 */
import {
	AdditiveBlending,
	CanvasTexture,
	ExtrudeGeometry,
	Group,
	LinearMipmapLinearFilter,
	Mesh,
	SRGBColorSpace,
	ShaderMaterial,
	Shape,
	Sprite,
	SpriteMaterial,
	TorusGeometry,
	Vector2
} from 'three';
import { RING_UNITS, armOutline } from './helpers.js';

/** @typedef {import('#lib/design/ornaments/geometry.js').Toolpath} Toolpath */

/** @param {number} size */
function canvas2d(size) {
	const canvas = document.createElement('canvas');
	canvas.width = canvas.height = size;
	const ctx = canvas.getContext('2d');
	if (!ctx) throw new Error('2D canvas unavailable');
	return { canvas, ctx };
}

/**
 * Rasterise the real toolpath (infill, perimeters, travel) into channels R/G/B.
 * @param {Toolpath} toolpath
 * @param {number} size
 */
function makeToolpathTexture(toolpath, size) {
	const { canvas: c, ctx } = canvas2d(size);
	const s = size / 1000;
	ctx.fillStyle = '#000';
	ctx.fillRect(0, 0, size, size);
	ctx.scale(s, s);
	ctx.lineCap = 'round';
	ctx.lineJoin = 'round';
	ctx.globalCompositeOperation = 'lighter';

	ctx.strokeStyle = 'rgb(255,0,0)';
	ctx.lineWidth = 2.6;
	for (const d of toolpath.infill) ctx.stroke(new Path2D(d));

	// Inner outlines dimmer, the outer perimeter hot (it is what blooms).
	ctx.strokeStyle = 'rgb(0,120,0)';
	ctx.lineWidth = 2.4;
	for (const d of toolpath.outlines.slice(1)) ctx.stroke(new Path2D(d));
	ctx.globalCompositeOperation = 'source-over';
	ctx.strokeStyle = 'rgb(0,255,0)';
	ctx.lineWidth = 4;
	for (const d of toolpath.perimeters.slice(1)) ctx.stroke(new Path2D(d));
	ctx.globalCompositeOperation = 'lighter';

	ctx.strokeStyle = 'rgb(0,0,255)';
	ctx.lineWidth = 1.6;
	ctx.setLineDash([5, 9]);
	for (const d of toolpath.travel) ctx.stroke(new Path2D(d));

	const tex = new CanvasTexture(c);
	tex.generateMipmaps = true;
	tex.minFilter = LinearMipmapLinearFilter;
	return tex;
}

/**
 * @param {[number, string][]} stops
 * @param {number} [size]
 */
function makeRadialTexture(stops, size = 256) {
	const { canvas: c, ctx } = canvas2d(size);
	const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
	for (const [o, col] of stops) g.addColorStop(o, col);
	ctx.fillStyle = g;
	ctx.fillRect(0, 0, size, size);
	const tex = new CanvasTexture(c);
	tex.colorSpace = SRGBColorSpace;
	return tex;
}

const shared = /* glsl */ `
	vec3 coral = vec3(1.0, 0.40, 0.25);
	vec3 ochre = vec3(1.0, 0.66, 0.26);
`;

const armVertex = /* glsl */ `
	varying vec2 vUv;
	varying vec3 vN;
	varying vec3 vObjN;
	varying vec3 vView;
	void main() {
		vUv = uv;
		vObjN = normal;
		vN = normalize(normalMatrix * normal);
		vec4 mv = modelViewMatrix * vec4(position, 1.0);
		vView = -mv.xyz;
		gl_Position = projectionMatrix * mv;
	}
`;

const armFragment = /* glsl */ `
	uniform sampler2D uTex;
	uniform float uDraw;
	uniform float uGlow;
	uniform float uHeat;
	uniform float uFade;
	varying vec2 vUv;
	varying vec3 vN;
	varying vec3 vObjN;
	varying vec3 vView;
	void main() {
		${shared}
		vec3 n = normalize(vN);
		vec3 v = normalize(vView);
		float facing = abs(dot(n, v));
		float fres = pow(max(1.0 - facing, 0.0), 2.2);
		float cap = step(0.6, abs(vObjN.z));

		// Caps carry the sign's coordinates as UVs (ExtrudeGeometry world UVs).
		vec2 suv = vUv / 1000.0 + 0.5;
		vec3 tp = texture2D(uTex, suv).rgb;
		float ang = atan(vUv.y, vUv.x) / 6.2831853 + 0.5;
		float front = uDraw * 1.08;
		float revealed = 1.0 - smoothstep(front - 0.02, front, ang);
		float hd = (ang - front + 0.012) / 0.01;
		float head = exp(-hd * hd) * step(uDraw, 0.995);

		vec3 col = vec3(0.05, 0.022, 0.018);
		float hot = smoothstep(0.62, 0.95, tp.g);
		vec3 lines = tp.r * coral * 0.42 + tp.g * ochre * 0.75 + hot * ochre * 0.8 + tp.b * vec3(0.45, 0.55, 0.9) * 0.35;
		col += cap * lines * revealed * uGlow;
		col += cap * head * (tp.r + tp.g) * vec3(1.0, 0.85, 0.7) * 5.0;
		col += (1.0 - cap) * (coral * 0.2 + ochre * fres * 1.5) * uGlow;
		col += cap * fres * coral * 0.8 * uGlow;

		float heat = clamp(uHeat, 0.0, 1.5);
		col = mix(col, vec3(1.0, 0.7, 0.5) * (0.9 + heat * 0.8), clamp(heat, 0.0, 1.0) * 0.7);
		gl_FragColor = vec4(col * uFade, 1.0);
		#include <tonemapping_fragment>
		#include <colorspace_fragment>
	}
`;

const ringVertex = /* glsl */ `
	varying vec2 vUv;
	varying vec3 vN;
	varying vec3 vView;
	void main() {
		vUv = uv;
		vN = normalize(normalMatrix * normal);
		vec4 mv = modelViewMatrix * vec4(position, 1.0);
		vView = -mv.xyz;
		gl_Position = projectionMatrix * mv;
	}
`;

const ringFragment = /* glsl */ `
	uniform float uArc;
	uniform float uGlow;
	uniform float uHeat;
	uniform float uFade;
	varying vec2 vUv;
	varying vec3 vN;
	varying vec3 vView;
	void main() {
		${shared}
		float a = fract(vUv.x - 0.25); // starts at the top seam, like the JSON
		if (a > uArc) discard;
		float hd = (a - uArc) / 0.012;
		float head = exp(-hd * hd) * step(uArc, 0.995);
		float fres = pow(max(1.0 - abs(dot(normalize(vN), normalize(vView))), 0.0), 1.5);
		vec3 col = ochre * (0.6 + fres * 1.1) * uGlow + vec3(1.0, 0.85, 0.7) * head * 6.0;
		col = mix(col, vec3(1.0, 0.75, 0.55) * 1.4, clamp(uHeat, 0.0, 1.0) * 0.6);
		gl_FragColor = vec4(col * uFade, 1.0);
		#include <tonemapping_fragment>
		#include <colorspace_fragment>
	}
`;

/**
 * @typedef {object} Arm
 * @property {Mesh} mesh
 * @property {number} homeAngle
 * @property {number} homeRadius
 * @property {number} rand Stable per-arm random in 0..1.
 */

/**
 * @param {Toolpath} toolpath
 * @param {{ maxAnisotropy?: number, textureSize?: number }} [options]
 */
export function createSign(toolpath, { maxAnisotropy = 1, textureSize = 2048 } = {}) {
	const group = new Group();
	const tilt = new Group(); // pointer tilt + spin live on this node
	group.add(tilt);

	const tex = makeToolpathTexture(toolpath, textureSize);
	tex.anisotropy = maxAnisotropy;

	const armMaterial = new ShaderMaterial({
		uniforms: {
			uTex: { value: tex },
			uDraw: { value: 1 },
			uGlow: { value: 1 },
			uHeat: { value: 0 },
			uFade: { value: 1 }
		},
		vertexShader: armVertex,
		fragmentShader: armFragment
	});

	const depth = 34;
	/** @type {Arm[]} */
	const arms = [];
	/** @type {ExtrudeGeometry[]} */
	const armGeometries = [];
	toolpath.perimeters.slice(1).forEach((d, i) => {
		const arm = armOutline(d);
		const shape = new Shape(arm.points.map((p) => new Vector2(p.x, p.y)));
		const geom = new ExtrudeGeometry(shape, {
			depth,
			bevelEnabled: true,
			bevelThickness: 8,
			bevelSize: 5,
			bevelSegments: 3,
			curveSegments: 1
		});
		geom.translate(-arm.centroid.x, -arm.centroid.y, -depth / 2);
		armGeometries.push(geom);
		const mesh = new Mesh(geom, armMaterial);
		mesh.position.set(arm.centroid.x, arm.centroid.y, 0);
		tilt.add(mesh);
		arms.push({
			mesh,
			homeAngle: arm.angle,
			homeRadius: arm.radius,
			rand: Math.sin(i * 12.9898) * 0.5 + 0.5
		});
	});

	const ringMaterial = new ShaderMaterial({
		uniforms: {
			uArc: { value: 1 },
			uGlow: { value: 1 },
			uHeat: { value: 0 },
			uFade: { value: 1 }
		},
		vertexShader: ringVertex,
		fragmentShader: ringFragment
	});
	const ringGeometry = new TorusGeometry(RING_UNITS, 6, 10, 240);
	const ring = new Mesh(ringGeometry, ringMaterial);
	tilt.add(ring);

	// Soft halo behind the sign, and the singularity core used by the collapse.
	const haloTex = makeRadialTexture([
		[0, 'rgba(255,170,120,0.2)'],
		[0.25, 'rgba(225,123,90,0.09)'],
		[0.6, 'rgba(160,60,40,0.025)'],
		[1, 'rgba(0,0,0,0)']
	]);
	const haloMaterial = new SpriteMaterial({
		map: haloTex,
		blending: AdditiveBlending,
		depthWrite: false,
		transparent: true
	});
	const halo = new Sprite(haloMaterial);
	halo.scale.setScalar(2300);
	halo.position.z = -60;
	group.add(halo);

	// Warm, never pure white: the brightest the collapse and the bang get.
	const coreTex = makeRadialTexture([
		[0, 'rgba(255,236,214,1)'],
		[0.12, 'rgba(255,214,180,0.9)'],
		[0.35, 'rgba(255,150,100,0.35)'],
		[1, 'rgba(0,0,0,0)']
	]);
	const coreMaterial = new SpriteMaterial({
		map: coreTex,
		blending: AdditiveBlending,
		depthWrite: false,
		depthTest: false,
		transparent: true,
		opacity: 0
	});
	const core = new Sprite(coreMaterial);
	core.renderOrder = 5;
	group.add(core);

	function dispose() {
		for (const geometry of armGeometries) geometry.dispose();
		ringGeometry.dispose();
		armMaterial.dispose();
		ringMaterial.dispose();
		tex.dispose();
		haloTex.dispose();
		coreTex.dispose();
		haloMaterial.dispose();
		coreMaterial.dispose();
	}

	return {
		group,
		tilt,
		arms,
		ring,
		halo,
		haloMaterial,
		core,
		coreMaterial,
		armMaterial,
		ringMaterial,
		dispose
	};
}
