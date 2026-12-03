/**
 * 3D layer of the Eye of the Helix hero: scene, camera, one render loop,
 * resize, dispose. This module and its imports (stars.js, sign.js) are the
 * only importers of three; they reach the page only through stage.js, which
 * HelixHero.svelte loads with a dynamic import in the browser, so three ships
 * in a lazy chunk and never runs during prerendering.
 *
 * GSAP never touches three.js objects: it tweens plain numbers on `state`,
 * and update() composes camera, sign and uniforms from them. The pointer and
 * the page's scroll position (`feed`) are the only other inputs, eased here.
 *
 * The canvas is a full-viewport layer behind the whole home tab flow (hero
 * and tab section): the hero's hold (state.scroll, scrubbed) turns the
 * starfield into falling-star rain, pulls the camera back and tilts it, and
 * the nebula recedes and dims while the sign recedes and is gone (from
 * the raw scroll, so a fling or a jump never leaves it behind): on wide
 * layouts well before the station behind the tab bar flies into view, in
 * portrait just as the station comes up into the frame, so the screen is
 * never empty rain; as the tab bar arrives (state.settle)
 * the rain settles and the dust fades in, so the tab section sits on a
 * still universe. The raw scroll lifts the view (no smoothing, so the sign
 * keeps pace with the page) and its velocity stretches the stars while the
 * page moves.
 */
import {
	ACESFilmicToneMapping,
	AdditiveBlending,
	MathUtils,
	Mesh,
	PerspectiveCamera,
	PlaneGeometry,
	SRGBColorSpace,
	Scene,
	ShaderMaterial,
	TextureLoader,
	Vector2,
	Vector3,
	WebGLRenderer
} from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { createStars } from './stars.js';
import { createSign } from './sign.js';
import { createDust } from './dust.js';
import { RING_UNITS, holdGravity, signFrame, springStep } from './helpers.js';

/** @typedef {import('three').Texture} Texture */
/** @typedef {import('#lib/design/ornaments/geometry.js').Toolpath} Toolpath */

/**
 * Animated values. GSAP writes them (motion.js); the render loop reads them.
 * @typedef {object} HelixState
 * @property {number} fly 1 = camera far back (intro)
 * @property {number} warp warp-speed star travel
 * @property {number} assemble arevakhach arms in place
 * @property {number} draw toolpath drawn on the arm faces
 * @property {number} ring outer ring arc
 * @property {number} nebula photo brightness reveal
 * @property {number} glow
 * @property {number} charge 0..1 share of the press-and-hold completed: the gravity, the drag's pull (helpers.js, holdGravity)
 * @property {number} collapse press-and-hold singularity
 * @property {number} burst release overshoot
 * @property {number} flash
 * @property {number} shock
 * @property {number} shockAlpha
 * @property {number} shake
 * @property {number} scroll 0..1 over the hero's hold (scrubbed): rain, pull-back, tilt, recede, dim
 * @property {number} settle 0..1 over the tab bar's arrival (scrubbed): the rain settles, the dust comes
 */

/**
 * The page's scroll, written by stage.js every frame: `y` is the window's
 * scroll offset, `range` the hero runway's height (the lift stops there),
 * `hold` how much of it the stage holds still (0 without a hold).
 * @typedef {{ y: number, range: number, hold: number }} ScrollFeed
 */

/** Pointer in canvas NDC: target (tx, ty) and eased (x, y). */
/** @typedef {{ x: number, y: number, tx: number, ty: number }} Pointer */

/**
 * The sign's drag during a press-and-hold, canvas px from where it rests:
 * motion.js sets the target (tx, ty: the pointer, clamped inside the hero;
 * 0 to send it home), the scene springs toward it, heavy, and writes the
 * eased offset (x, y) back for the HTML layer (the letters' pull).
 * @typedef {{ x: number, y: number, tx: number, ty: number }} Drag
 */

/** @typedef {{ x: number, y: number, size: number }} SignBox */

/**
 * The static photo's box (HelixHero.svelte, .hero-photo), canvas px: the
 * WebGL nebula is drawn at exactly this size and place, so the fallback and
 * the scene show the Helix's eye in the same spot.
 * @typedef {{ x: number, y: number, width: number, height: number }} PhotoBox
 */

/** @returns {HelixState} */
export function restState() {
	return {
		fly: 0,
		warp: 0,
		assemble: 1,
		draw: 1,
		ring: 1,
		nebula: 1,
		glow: 1,
		charge: 0,
		collapse: 0,
		burst: 0,
		flash: 0,
		shock: 0,
		shockAlpha: 0,
		shake: 0,
		scroll: 0,
		settle: 0
	};
}

/** @param {string} url */
export function loadTexture(url) {
	return new TextureLoader().loadAsync(url);
}

const SIGN_RADIUS = 1.35; // world units for the 451-unit ring
const FOV = 40;
const NEBULA_Z = -90;
/** Centre of the Helix ring in space.jpg (v from the bottom); the CSS photo is centred on it too. */
const EYE_UV = new Vector2(0.496, 0.498);
/**
 * Where the sign's centre rises to (share of the canvas height) by the end of
 * the hero runway, a far layer moving much less than the page. Beside the
 * copy (wide layouts) it rises over the whole runway; centred above the copy
 * (portrait and narrow layouts) it stays through the hold, then rises out of
 * view as the stage leaves. Either way it is gone (SIGN_GONE_BY) before the
 * tab section arrives.
 */
const LIFT_TARGET = { beside: 0.3, centred: -0.25 };
/** How far the sign moves back by the end of the scroll-out, world units. */
const SIGN_RECEDE = 5;
/** How far the sign and nebula dim by the end of the scroll-out (to 30%). */
const RECEDE_DIM = 0.7;
/**
 * Share of the scroll-out by which they are fully dimmed: ahead of the tab
 * section's heading, which rises over them before the hero has left.
 */
const RECEDE_BY = 0.7;
/**
 * Share of the hold (raw scroll, unsmoothed) by which the sign has shrunk
 * away to nothing, and how small it gets before it goes. Beside the copy
 * (wide layouts) it is gone ahead of the station's fly-by
 * (--station-fly-range in tokens.css starts at 66% of the hold) while the
 * copy still holds the screen; centred above the copy (portrait, where the
 * page's hold is shorter, +page.svelte) it outlasts the hold: it shrinks
 * away while it rises with the leaving stage (LIFT_TARGET) and the station
 * comes up into the frame below it.
 */
const SIGN_GONE_BY = { beside: 0.56, centred: 1.3 };
const SIGN_GONE_SCALE = 0.3;
/** Scroll speed (CSS px/s) at which the stars stretch the most. */
const STRETCH_VELOCITY = 4000;
/** Falling-star rain at the height of the hold: extra star speed and trail. */
const RAIN_SPEED = 26;
const RAIN_TRAIL = 2.5;
/** In the still universe (hero scrolled out, nothing moving) frames come at most this often, seconds. */
const STILL_FRAME = 1 / 30;
/**
 * How much the nebula grows over the scroll-out, so the camera's pull-back
 * and tilt never bring its edge into view; at rest (scroll 0) it keeps the
 * CSS photo's size exactly.
 */
const NEBULA_SCROLL_GROWTH = 1;
/** Gravity's spring: quick to grip, a little bounce back past rest on release. */
const GRAVITY_SPRING = { omega: 20, zeta: 0.5 };
/** The dragged sign's spring: heavy, it trails the pointer and settles home with a small overshoot. */
const DRAG_SPRING = { omega: 7, zeta: 0.72 };
/** How fast the hold's orbit turns at full gravity, rad/s, and unwinds after a release, 1/s. */
const ORBIT_SPEED = 2.4;
const ORBIT_UNWIND = 2.6;

const nebulaVertex = /* glsl */ `
	varying vec2 vUv;
	void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
`;
const nebulaFragment = /* glsl */ `
	uniform sampler2D uTex;
	uniform vec2 uCentre;
	uniform float uZoom;
	uniform float uDark;
	uniform float uBright;
	uniform float uSwirl;
	uniform float uAspect;
	varying vec2 vUv;
	void main() {
		// Zoom and swirl about the sign (uCentre: the eye, or where the sign
		// has been dragged to), sampling the photo around its eye.
		vec2 p = vUv - uCentre;
		p.x *= uAspect;
		float r = length(p);
		float a = uSwirl * exp(-r * 3.0);
		float c = cos(a), s = sin(a);
		p = mat2(c, -s, s, c) * p / uZoom;
		p.x /= uAspect;
		vec3 col = texture2D(uTex, p + uCentre).rgb;
		col *= uBright * (1.0 - uDark);
		vec2 e = smoothstep(vec2(0.0), vec2(0.12), vUv) * smoothstep(vec2(0.0), vec2(0.12), 1.0 - vUv);
		col *= e.x * e.y;
		gl_FragColor = vec4(col, 1.0);
		#include <tonemapping_fragment>
		#include <colorspace_fragment>
	}
`;

const shockFragment = /* glsl */ `
	uniform float uR;
	uniform float uAlpha;
	varying vec2 vUv;
	void main() {
		float d = length(vUv * 2.0 - 1.0);
		float w = 0.004 + uR * 0.012;
		float q = (d - uR) / w;
		float ring = exp(-q * q);
		float q2 = (d - uR * 0.82) / (w * 1.8);
		float echo = exp(-q2 * q2) * 0.45; // trailing coral echo
		float inner = (1.0 - smoothstep(0.0, uR, d)) * 0.015;
		float a = (ring + echo + inner) * uAlpha * (1.0 - smoothstep(0.9, 1.0, d));
		vec3 col = mix(vec3(1.0, 0.5, 0.32), vec3(1.0, 0.9, 0.8), ring) * 1.15;
		gl_FragColor = vec4(col, a);
		#include <tonemapping_fragment>
		#include <colorspace_fragment>
	}
`;

/** @param {number} t */
const smooth = (t) => t * t * (3 - 2 * t);
/** @param {number} t */
const clamp01 = (t) => Math.min(1, Math.max(0, t));

/**
 * @param {HTMLCanvasElement} canvas
 * @param {object} options
 * @param {HelixState} options.state
 * @param {Pointer} options.pointer
 * @param {Drag} options.drag
 * @param {ScrollFeed} options.feed
 * @param {Toolpath} options.toolpath
 * @param {Texture} options.nebulaTexture
 * @param {boolean} options.small Small screen: fewer stars and dust, a smaller toolpath texture.
 */
export function createScene(
	canvas,
	{ state, pointer, drag, feed, toolpath, nebulaTexture, small }
) {
	const renderer = new WebGLRenderer({
		canvas,
		antialias: false,
		powerPreference: 'high-performance'
	});
	try {
		return buildScene(renderer, { state, pointer, drag, feed, toolpath, nebulaTexture, small });
	} catch (error) {
		// A later step failed (a 2D canvas, a shader): free the context too.
		renderer.dispose();
		renderer.forceContextLoss();
		throw error;
	}
}

/**
 * @param {WebGLRenderer} renderer
 * @param {object} options
 * @param {HelixState} options.state
 * @param {Pointer} options.pointer
 * @param {Drag} options.drag
 * @param {ScrollFeed} options.feed
 * @param {Toolpath} options.toolpath
 * @param {Texture} options.nebulaTexture
 * @param {boolean} options.small
 */
function buildScene(renderer, { state, pointer, drag, feed, toolpath, nebulaTexture, small }) {
	// Capped at 2 everywhere: on a phone the sign is small, and below 2 its
	// hairline toolpath (about 2.5 units of 1000) averages into a dull brown.
	const dpr = Math.min(window.devicePixelRatio || 1, 2);
	renderer.setPixelRatio(dpr);
	renderer.toneMapping = ACESFilmicToneMapping;
	renderer.toneMappingExposure = 1.05;
	renderer.setClearColor(0x000000, 1);
	const anisotropy = renderer.capabilities.getMaxAnisotropy();

	const scene = new Scene();
	const camera = new PerspectiveCamera(FOV, 1, 0.1, 400);

	// Nebula photo, far back.
	nebulaTexture.colorSpace = SRGBColorSpace;
	nebulaTexture.anisotropy = anisotropy;
	const image = /** @type {{ width: number, height: number }} */ (nebulaTexture.image);
	const imgAspect = image.width / image.height;
	const nebulaMat = new ShaderMaterial({
		uniforms: {
			uTex: { value: nebulaTexture },
			uCentre: { value: EYE_UV.clone() },
			uZoom: { value: 1 },
			uDark: { value: 0 },
			uBright: { value: 1.6 },
			uSwirl: { value: 0 },
			uAspect: { value: imgAspect }
		},
		vertexShader: nebulaVertex,
		fragmentShader: nebulaFragment,
		depthWrite: false
	});
	const nebulaGeometry = new PlaneGeometry(1, 1);
	const nebula = new Mesh(nebulaGeometry, nebulaMat);
	nebula.position.z = NEBULA_Z;
	nebula.renderOrder = -1;
	scene.add(nebula);

	const stars = createStars(small ? 1800 : 4200);
	scene.add(stars.mesh);

	const dust = createDust(small ? 320 : 700);
	dust.material.uniforms.uMaxSize.value = 5 * dpr;
	scene.add(dust.mesh);

	const sign = createSign(toolpath, {
		maxAnisotropy: anisotropy,
		textureSize: small ? 1024 : 2048
	});
	sign.group.scale.setScalar(SIGN_RADIUS / RING_UNITS);
	scene.add(sign.group);

	const shockMat = new ShaderMaterial({
		uniforms: { uR: { value: 0 }, uAlpha: { value: 0 } },
		vertexShader: nebulaVertex,
		fragmentShader: shockFragment,
		transparent: true,
		depthWrite: false,
		depthTest: false,
		blending: AdditiveBlending
	});
	const shockGeometry = new PlaneGeometry(2, 2);
	const shock = new Mesh(shockGeometry, shockMat);
	shock.renderOrder = 6;
	shock.visible = false;
	scene.add(shock);

	// Post: bloom (UnrealBloomPass halves the size it is given, so it runs at
	// half resolution), then OutputPass for tone mapping + sRGB.
	const composer = new EffectComposer(renderer);
	composer.setPixelRatio(dpr);
	const renderPass = new RenderPass(scene, camera);
	const bloom = new UnrealBloomPass(new Vector2(256, 256), 0.5, 0.45, 0.8);
	const outputPass = new OutputPass();
	composer.addPass(renderPass);
	composer.addPass(bloom);
	composer.addPass(outputPass);

	/** Where the sign sits on the canvas, how far the camera stands, and how far the view lifts (px). */
	const layout = {
		w: 1,
		h: 1,
		shiftX: 0,
		shiftY: 0,
		baseDist: 6,
		ndcX: 0,
		ndcY: 0,
		pw: 1,
		ph: 1,
		photoW: 1,
		photoH: 1,
		liftPx: 0,
		centred: false
	};

	/**
	 * @param {number} w Canvas width, CSS px.
	 * @param {number} h Canvas height, CSS px.
	 * @param {SignBox} box The static ornament's box, canvas px at scroll 0.
	 * @param {PhotoBox} photo The static photo's box, canvas px at scroll 0.
	 */
	function resize(w, h, box, photo) {
		if (w < 1 || h < 1) return;
		layout.w = w;
		layout.h = h;
		renderer.setSize(w, h, false);
		// Also sizes the bloom pass, which halves it internally.
		composer.setSize(w, h);
		camera.aspect = w / h;

		const frame = signFrame({ width: w, height: h, box, fov: FOV, radius: SIGN_RADIUS });
		layout.shiftX = frame.shiftX;
		layout.shiftY = frame.shiftY;
		layout.ndcX = frame.ndcX;
		layout.ndcY = frame.ndcY;
		layout.baseDist = frame.distance;
		// Over the hero's scroll-out the sign rises to LIFT_TARGET of the
		// canvas, chosen by where the page put it (the CSS decides the layout).
		const centred = Math.abs(box.x - w / 2) < w * 0.1;
		layout.liftPx = box.y - (centred ? LIFT_TARGET.centred : LIFT_TARGET.beside) * h;
		layout.centred = centred;
		applyViewOffset(true);

		// The nebula takes the CSS photo's size and place on screen (its eye
		// already framing the sign there), converted to world units at its
		// depth; the CSS decides how much of the hero it covers.
		const tan = Math.tan(MathUtils.degToRad(FOV / 2));
		const dist = layout.baseDist - NEBULA_Z;
		const worldPerPx = (2 * dist * tan) / h;
		const ph = Math.max(1, photo.height) * worldPerPx;
		const pw = ph * imgAspect;
		layout.pw = pw;
		layout.ph = ph;
		layout.photoW = Math.max(1, photo.width);
		layout.photoH = Math.max(1, photo.height);
		nebula.scale.set(pw, ph, 1);
		// The photo's centre sits just off the sign's (the eye is not quite
		// at the image's centre): the plane moves by the same amount.
		nebula.position.x = (photo.x - box.x) * worldPerPx;
		nebula.position.y = -(photo.y - box.y) * worldPerPx;
		stars.material.uniforms.uRes.value.set(w, h);
		dust.material.uniforms.uHalfH.value = 0.5 * h * dpr;
		renderOnce();
	}

	let lastLift = Number.NaN;
	/**
	 * Shift the view so the sign lands on its box, rising with the page's raw
	 * scroll over the hero runway (a far layer: much slower than the page).
	 * @param {boolean} [force]
	 */
	function applyViewOffset(force = false) {
		const from = layout.centred ? Math.max(0, Math.min(feed.hold, feed.range - 1)) : 0;
		const range = Math.max(1, feed.range - from);
		const lift = (clamp01((feed.y - from) / range) * layout.liftPx) | 0;
		if (lift === lastLift && !force) return;
		lastLift = lift;
		camera.setViewOffset(
			layout.w,
			layout.h,
			-layout.shiftX,
			-layout.shiftY + lift,
			layout.w,
			layout.h
		);
	}

	// Per-frame scratch (no allocations in the loop).
	const lookTarget = new Vector3();
	let travel = 0;
	let collapsePrev = 0;
	let burstPrev = 0;
	let spin = 0;
	let time = 0;
	let lastFov = 0;
	/** Smoothed scroll velocity, CSS px/s (signed: down is positive). */
	let velocity = 0;
	let lastY = Number.NaN;
	/** The hold's gravity (sprung from state.charge), and the sign's drag offset, px (sprung from drag.tx/ty). */
	const gravity = { x: 0, v: 0 };
	const dragX = { x: 0, v: 0 };
	const dragY = { x: 0, v: 0 };
	let gravityPrev = 0;
	/** Radians the hold's orbit has turned (unwinds after a release). */
	let orbit = 0;
	let orbitPrev = 0;

	/**
	 * Scroll velocity from the feed, eased so the stars stretch while the page
	 * moves and settle soon after it stops.
	 * @param {number} dt seconds, unclamped
	 */
	function trackScroll(dt) {
		// After a pause (off screen, hidden tab) start fresh: no streak burst.
		const v = Number.isNaN(lastY) || dt > 0.1 || dt <= 0 ? 0 : (feed.y - lastY) / dt;
		lastY = feed.y;
		velocity += (v - velocity) * (1 - Math.exp(-Math.min(dt, 0.1) * 8));
		if (Math.abs(velocity) < 0.5) velocity = 0;
	}

	/** Hero scrolled out and nothing animating: the cheap still-universe state. */
	function isStill() {
		return (
			state.scroll > 0.995 &&
			state.settle > 0.995 &&
			Math.abs(velocity) < 20 &&
			state.fly === 0 &&
			state.warp === 0 &&
			state.charge === 0 &&
			gravity.x === 0 &&
			orbit === 0 &&
			dragX.x === drag.tx &&
			dragY.x === drag.ty &&
			state.collapse === 0 &&
			state.burst === 0 &&
			state.flash === 0 &&
			state.shockAlpha === 0
		);
	}

	/** @param {number} dt seconds */
	function update(dt) {
		time += dt;
		const k = 1 - Math.exp(-dt * 3.2);
		pointer.x += (pointer.tx - pointer.x) * k;
		pointer.y += (pointer.ty - pointer.y) * k;
		const lag = 1 - Math.exp(-dt * 9);
		collapsePrev += (state.collapse - collapsePrev) * lag;
		burstPrev += (state.burst - burstPrev) * lag;

		// The hold: gravity grips at once and builds with the charge
		// (holdGravity), sprung so a release bounces back a little past rest;
		// the field orbits while it pulls and unwinds once let go. The sign
		// follows the drag on a heavy spring.
		const gravityTarget = holdGravity(state.charge);
		const g = springStep(gravity, gravityTarget, dt, GRAVITY_SPRING.omega, GRAVITY_SPRING.zeta).x;
		const gp = Math.max(0, g);
		springStep(dragX, drag.tx, dt, DRAG_SPRING.omega, DRAG_SPRING.zeta);
		springStep(dragY, drag.ty, dt, DRAG_SPRING.omega, DRAG_SPRING.zeta);
		drag.x = dragX.x;
		drag.y = dragY.x;
		orbit += dt * g * ORBIT_SPEED;
		if (gravityTarget === 0) {
			orbit -= orbit * (1 - Math.exp(-dt * ORBIT_UNWIND));
			if (Math.abs(orbit) < 1e-4) orbit = 0;
		}
		gravityPrev += (g - gravityPrev) * lag;
		orbitPrev += (orbit - orbitPrev) * lag;

		// Stars: drift + warp + the hold's rain (up with the hold, down as the
		// tab bar arrives) + scroll stretch (by the scroll's velocity, signed:
		// forward while scrolling down, back while scrolling up) + the pull's
		// rush, integrated as travelled distance.
		const rain = clamp01(state.scroll) * (1 - clamp01(state.settle));
		const rush = Math.max(-1, Math.min(1, velocity / STRETCH_VELOCITY));
		const speed = 0.7 + state.warp * 140 + rain * RAIN_SPEED + rush * 14 + gp * 9;
		travel += speed * dt;
		const su = stars.material.uniforms;
		su.uTravel.value = travel;
		su.uTrail.value = Math.max(-16, Math.min(speed * 0.045, 16)) + rain * RAIN_TRAIL + rush;
		su.uCollapse.value = state.collapse;
		su.uCollapsePrev.value = collapsePrev;
		su.uBurst.value = state.burst;
		su.uBurstPrev.value = burstPrev;
		su.uGravity.value = g;
		su.uGravityPrev.value = gravityPrev;
		su.uOrbit.value = orbit;
		su.uOrbitPrev.value = orbitPrev;
		su.uTime.value = time;
		su.uTwinkle.value = 1;
		su.uNear.value = smooth(clamp01(state.scroll)) * 5;

		// Camera: fly-in, pointer parallax, scroll pull-back + tilt, and the
		// hold's slow push in. The bang's shake is a smooth wobble (two
		// incommensurate sines, about 15-19 Hz), the hold's rumble a fainter,
		// slower one (about 7-11 Hz) that builds with the pull; never
		// per-frame noise.
		const shake = state.shake;
		const dist = (layout.baseDist + state.fly * 26 + state.scroll * 7) * (1 - g * 0.09);
		const px = pointer.x * 0.45;
		const py = pointer.y * 0.3;
		const el = state.scroll * 0.55;
		const rumble = gp * gp * 0.045;
		const shakeX =
			(shake ? shake * 0.09 * Math.sin(time * 97 + 0.6) : 0) +
			(rumble ? rumble * (0.6 * Math.sin(time * 43 + 0.3) + 0.4 * Math.sin(time * 67 + 1.9)) : 0);
		const shakeY =
			(shake ? shake * 0.09 * Math.sin(time * 119 + 2.1) : 0) +
			(rumble ? rumble * (0.6 * Math.sin(time * 51 + 2.4) + 0.4 * Math.sin(time * 73 + 0.7)) : 0);
		const camY = py + Math.sin(el) * dist;
		const camZ = Math.cos(el) * dist;
		camera.position.set(px + shakeX, camY + shakeY, camZ);
		// The camera keeps its eye on the receding sign's home, so the view
		// offset alone (applyViewOffset) decides where it rests on screen.
		const signZ = -state.scroll * SIGN_RECEDE;
		lookTarget.set(px * 0.8, py * 0.8, signZ);
		camera.lookAt(lookTarget);
		const fov = FOV + state.fly * 24 + state.warp * 12 + state.collapse * 4 - state.flash * 3;
		applyViewOffset();
		if (Math.abs(fov - lastFov) > 0.001) {
			camera.fov = fov;
			camera.updateProjectionMatrix();
			lastFov = fov;
		}

		// The dragged sign: its px offset as world units at its depth.
		const worldPerPx =
			(2 * Math.max(0.1, camZ - signZ) * Math.tan(MathUtils.degToRad(fov / 2))) / layout.h;
		sign.group.position.set(dragX.x * worldPerPx, -dragY.x * worldPerPx, signZ);
		// The gravity field's centre: the sign, seen from the (unshaken) camera.
		su.uSign.value.copy(sign.group.position);
		su.uCam.value.set(px, camY, camZ);

		// Sign: spin, tilt toward the cursor, recede on scroll, collapse into a point.
		const c = state.collapse;
		const pull = smooth(clamp01(c));
		spin += dt * (0.07 + c * c * 7 + state.burst * 1.5 + gp * 2.2);
		const tx = pointer.x - (layout.ndcX + (dragX.x * 2) / layout.w);
		const ty = pointer.y - (layout.ndcY - (dragY.x * 2) / layout.h);
		sign.tilt.rotation.set(
			-ty * 0.3 + state.scroll * 0.45 + Math.sin(time * 0.31) * 0.05,
			tx * 0.34 + Math.cos(time * 0.27) * 0.06,
			spin
		);
		// The nebula recedes and dims to a quiet backdrop for the tab section;
		// the sign recedes, shrinks and is gone (by the raw scroll over the
		// hold, or over the stage's own height without one), its meshes
		// hidden once dark (they are opaque, so dim is not invisible).
		const fade = 1 - RECEDE_DIM * smooth(clamp01(state.scroll / RECEDE_BY));
		const holdSpan = feed.hold > 0 ? feed.hold : layout.h;
		const raw = feed.y / Math.max(1, holdSpan);
		const gone = smooth(
			clamp01(raw / (layout.centred ? SIGN_GONE_BY.centred : SIGN_GONE_BY.beside))
		);
		// The nebula never lags the page by more than the raw scroll allows,
		// so a jump never brings its bright eye in behind the station.
		const nebulaFade = Math.min(fade, 1 - RECEDE_DIM * smooth(clamp01(raw / RECEDE_BY)));
		const signFade = Math.min(fade, 1 - gone);
		sign.tilt.scale.setScalar(Math.max(0.001, 1 - (1 - SIGN_GONE_SCALE) * gone));
		sign.tilt.visible = signFade > 0.004;

		const assemble = state.assemble;
		for (let i = 0; i < sign.arms.length; i++) {
			const arm = sign.arms[i];
			const e = 1 - Math.pow(1 - clamp01(assemble * 1.5 - i * 0.0625), 3);
			const out = 1 - e;
			const burst = state.burst * (0.7 + arm.rand * 0.8);
			// The hold's gravity tightens the arms and winds them before the collapse.
			const radial = (1 + out * 2.6) * (1 - pull * 0.97) * (1 + burst * 1.1) * (1 - gp * 0.14);
			const ang = arm.homeAngle + out * 1.7 + pull * 1.2 + g * 0.35;
			arm.mesh.position.set(
				Math.cos(ang) * arm.homeRadius * radial,
				Math.sin(ang) * arm.homeRadius * radial,
				-out * 1400 + burst * 260 * (arm.rand - 0.3)
			);
			arm.mesh.rotation.set(
				out * 1.3 + burst * 0.6 * (arm.rand - 0.5),
				out * -0.8,
				-out * 2.4 + pull * 2.5
			);
			arm.mesh.scale.setScalar(Math.max(0.001, (0.35 + 0.65 * e) * (1 - pull * 0.93)));
		}
		sign.ring.scale.setScalar(Math.max(0.001, (1 - pull * 0.96) * (1 + state.burst * 0.5)));

		const heat = c * 1.1 + state.flash * 0.5 + gp * 0.18;
		const am = sign.armMaterial.uniforms;
		am.uDraw.value = state.draw;
		am.uGlow.value = state.glow;
		am.uHeat.value = heat;
		am.uFade.value = signFade;
		const rm = sign.ringMaterial.uniforms;
		rm.uArc.value = state.ring;
		rm.uGlow.value = state.glow;
		rm.uHeat.value = heat;
		rm.uFade.value = signFade;

		sign.haloMaterial.opacity =
			(0.55 + state.glow * 0.45) * (1 - pull * 0.75) * state.nebula * signFade;
		sign.halo.scale.setScalar(2300 * (1 - pull * 0.7 + state.flash * 0.5));
		const throb = 1 + Math.sin(time * 18) * 0.08 * c;
		sign.coreMaterial.opacity = clamp01(pull * 1.2 + state.flash * 0.8);
		sign.core.visible = sign.coreMaterial.opacity > 0.001;
		sign.core.scale.setScalar((40 + pull * 150 + state.flash * 380) * throb);

		// Nebula: zooms and darkens as it collapses, flares on the bang.
		const nu = nebulaMat.uniforms;
		nu.uZoom.value = 1 + pull * 0.55 + state.scroll * 0.05 - state.burst * 0.12;
		nu.uDark.value = clamp01(pull * 0.8 + gp * 0.2 - state.flash * 0.6);
		nu.uBright.value = 1.6 * state.nebula * (1 + state.flash * 0.5) * nebulaFade;
		nu.uSwirl.value = pull * 2.4 - state.burst * 0.6 + g * 0.7 + orbit * 0.12;
		nebula.position.z = NEBULA_Z - state.scroll * 6;
		const grow = 1 + state.scroll * NEBULA_SCROLL_GROWTH;
		// Its swirl centres on the sign, wherever it has been dragged.
		nu.uCentre.value.set(
			EYE_UV.x + dragX.x / (layout.photoW * grow),
			EYE_UV.y - dragY.x / (layout.photoH * grow)
		);
		nebula.scale.set(layout.pw * grow, layout.ph * grow, 1);

		// Shockwave faces the camera, centred where the sign was when it
		// banged (it may be dragged home while the wave spreads).
		const shockOn = state.shockAlpha > 0.001;
		if (shockOn && !shock.visible) shock.position.copy(sign.group.position);
		shock.visible = shockOn;
		if (shock.visible) {
			shock.quaternion.copy(camera.quaternion);
			shock.scale.setScalar(6);
			shockMat.uniforms.uR.value = 0.04 + state.shock * 0.9;
			shockMat.uniforms.uAlpha.value = state.shockAlpha;
		}

		stars.material.uniforms.uAlpha.value = 1 + state.flash * 1.2;

		// Dust in the tab section's still universe, as the rain settles, and
		// stirred up by the hold's gravity, spiralling in toward the sign.
		const du = dust.material.uniforms;
		du.uTime.value = time;
		du.uAlpha.value = Math.max(
			smooth(clamp01((state.scroll - 0.35) / 0.65)) * smooth(clamp01(state.settle)),
			smooth(clamp01(gp * 1.6)) * 1.6
		);
		du.uGravity.value = g;
		du.uOrbit.value = orbit;
		du.uSign.value.copy(sign.group.position);
		du.uCam.value.set(px, camY, camZ);
		dust.mesh.visible = du.uAlpha.value > 0.001;

		// Bloom eases out as the sign dims, then its passes are skipped
		// (strength 0 adds nothing, so switching it off is seamless).
		const bloomFade = 1 - smooth(clamp01((state.scroll - 0.15) / 0.7));
		bloom.strength = (0.5 + pull * 0.15 + state.warp * 0.3) * bloomFade + state.flash * 0.8;
		bloom.enabled = bloom.strength > 0.001;
	}

	function renderOnce() {
		update(0);
		composer.render();
	}

	/** Time banked toward the next frame in the still state, seconds. */
	let pending = 0;
	/**
	 * One render loop, driven by GSAP's ticker so tweens and the frame share a
	 * tick. In the still universe it renders at most every STILL_FRAME.
	 * @param {number} _time
	 * @param {number} deltaMs
	 */
	function tick(_time, deltaMs) {
		const raw = deltaMs / 1000;
		trackScroll(raw);
		pending += Math.min(raw, 1 / 20);
		// A little early is fine: ticks rarely land exactly on the boundary.
		if (isStill() && pending < STILL_FRAME * 0.9) return;
		update(pending);
		pending = 0;
		composer.render();
	}

	/**
	 * Canvas position (CSS px) of the sign centre, for the HTML layer.
	 * @param {{ x: number, y: number }} target
	 */
	function project(target) {
		lookTarget.copy(sign.group.position).project(camera);
		target.x = (lookTarget.x * 0.5 + 0.5) * layout.w;
		target.y = (-lookTarget.y * 0.5 + 0.5) * layout.h;
		return target;
	}

	function dispose() {
		stars.dispose();
		dust.dispose();
		sign.dispose();
		nebulaGeometry.dispose();
		nebulaMat.dispose();
		nebulaTexture.dispose();
		shockGeometry.dispose();
		shockMat.dispose();
		renderPass.dispose();
		bloom.dispose();
		outputPass.dispose();
		composer.dispose();
		renderer.dispose();
		renderer.forceContextLoss();
	}

	return { tick, renderOnce, resize, project, dispose };
}

/** @typedef {ReturnType<typeof createScene>} HelixScene */
