/**
 * The press-and-hold's gravity field, shared by the stars (stars.js) and
 * the dust (dust.js) as one GLSL chunk: everything is pulled toward the
 * sign wherever it has been dragged, and orbits it, faster and harder the
 * nearer it is (a lens, not a uniform shrink).
 *
 * The centre is the sign seen from the camera: at a point's depth, the
 * spot on the ray from the camera through the sign, so the pull converges
 * on the sign on screen whatever the depth, the parallax or the drag.
 *
 * Uniforms, written by scene.js every frame:
 *   uSign  the sign's centre, world units
 *   uCam   the camera, world units (without the bang's shake)
 */

export const gravityChunk = /* glsl */ `
	uniform vec3 uSign;
	uniform vec3 uCam;
	mat2 gravityRot(float a) { float c = cos(a), s = sin(a); return mat2(c, -s, s, c); }
	vec2 gravityCentre(float z) {
		float span = uSign.z - uCam.z;
		float t = abs(span) > 0.0001 ? (z - uCam.z) / span : 1.0;
		return uCam.xy + (uSign.xy - uCam.xy) * t;
	}
	/* g: gravity (0 at rest, may dip a little below 0 as it springs back),
	   orbit: radians turned so far, reach: how strongly this point feels it. */
	vec3 gravitate(vec3 p, float g, float orbit, float reach) {
		vec2 c = gravityCentre(p.z);
		vec2 d = p.xy - c;
		float r = length(d);
		float near = 1.0 / (1.0 + r * 0.16);
		d = gravityRot(orbit * (0.25 + near)) * d;
		d *= 1.0 - g * reach * (0.12 + 0.55 * near);
		p.xy = c + d;
		return p;
	}
`;
