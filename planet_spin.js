/* Stardiver: Planet Defense — the planet's slow spin (render.js calls SDSpin.render).
   planet_base.png has the sun baked in (lit upper left, night lower right), so turning the picture would swing the
   night side round with it. tools/make_planet_spin.py splits it into the bare surface (planet_albedo.jpg) and the
   fixed light it sits under (planet_maps.png: gain | offset | cloud shade). A tiny WebGL pass turns the surface and
   the clouds under that fixed light and render.js copies the result into its own canvases a few times a second.
   No WebGL: render() returns null and render.js draws the still planet. Lost context: the last picture holds until it is back. */
(function (root) {
  'use strict';
  const VS = 'attribute vec2 p; varying vec2 v; void main(){ v = vec2(p.x * 0.5 + 0.5, 0.5 - p.y * 0.5); gl_Position = vec4(p, 0.0, 1.0); }';
  const FS = [
    'precision mediump float;',
    'varying vec2 v;',
    'uniform sampler2D uAlb, uMaps, uBase, uCloud;',
    'uniform vec2 uRot;',            // cos, sin of how far this layer has turned
    'uniform float uMode;',          // 0 surface, 1 clouds
    'vec2 back(vec2 q){ vec2 d = q - 0.5; return vec2(uRot.x * d.x + uRot.y * d.y, -uRot.y * d.x + uRot.x * d.y) + 0.5; }',
    'vec3 gain(vec2 q){ return texture2D(uMaps, vec2(q.x / 3.0, q.y)).rgb * 1.3; }',
    'vec3 offs(vec2 q){ return texture2D(uMaps, vec2((q.x + 1.0) / 3.0, q.y)).rgb * 1.2 - 0.3; }',
    'float shade(vec2 q){ return texture2D(uMaps, vec2((clamp(q.x, 0.0, 1.0) + 2.0) / 3.0, q.y)).r; }',
    'void main(){',
    '  float a = texture2D(uBase, v).a;',
    '  vec2 s = back(v);',
    '  if (uMode < 0.5) {',
    '    vec3 A = texture2D(uAlb, s).rgb * 1.3;',
    '    float oc = clamp((A.b - A.r - 0.04) / 0.12, 0.0, 1.0);',               // sun glint only on open water
    '    vec2 g = (v - vec2(0.3574, 0.3242)) / 0.0342;',
    '    vec3 col = clamp(A * gain(v) + offs(v) + exp(-0.5 * dot(g, g)) * oc * vec3(0.70, 0.69, 0.62), 0.0, 1.0);',
    '    gl_FragColor = vec4(col * a, a);',
    '  } else {',
    '    vec4 c = texture2D(uCloud, s);',
    '    float ss = shade(s), sd = shade(v);',
    '    float det = mix(1.0, clamp(c.r / max(ss, 0.05), 0.0, 1.4), smoothstep(0.25, 0.6, ss));',   // keep the cloud texture where it was lit
    '    float ca = c.a * a;',
    '    gl_FragColor = vec4(vec3(clamp(sd * det, 0.0, 1.0)) * ca, ca);',
    '  }',
    '}'].join('\n');

  let gl = null, cv = null, prog = null, tex = null, srcs = null, dead = false, lost = false, U = null;
  const out = { surf: null, clouds: null };

  function compile(type, src) { const sh = gl.createShader(type); gl.shaderSource(sh, src); gl.compileShader(sh); if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(sh)); return sh; }
  function texOf(img) {
    const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  }
  function init(S, imgs) {
    const doc = root.document; if (!doc || !doc.createElement) return false;
    cv = doc.createElement('canvas'); cv.width = cv.height = S;
    const opt = { alpha: true, premultipliedAlpha: true, preserveDrawingBuffer: true, antialias: false, depth: false, stencil: false };
    gl = cv.getContext('webgl', opt) || cv.getContext('experimental-webgl', opt);
    if (!gl) return false;
    cv.addEventListener('webglcontextlost', e => { e.preventDefault(); lost = true; }, false);   // iOS takes the context from a backgrounded page:
    cv.addEventListener('webglcontextrestored', () => { gl = null; lost = false; }, false);              // hold the last planet, rebuild when it is given back
    prog = gl.createProgram();
    gl.attachShader(prog, compile(gl.VERTEX_SHADER, VS)); gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, FS));
    gl.linkProgram(prog); if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return false;
    gl.useProgram(prog);
    const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, 'p'); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    tex = [texOf(imgs.alb), texOf(imgs.maps), texOf(imgs.base), texOf(imgs.cloud)];
    ['uAlb', 'uMaps', 'uBase', 'uCloud'].forEach((n, i) => { gl.uniform1i(gl.getUniformLocation(prog, n), i); gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, tex[i]); });
    U = { rot: gl.getUniformLocation(prog, 'uRot'), mode: gl.getUniformLocation(prog, 'uMode') };
    gl.viewport(0, 0, S, S); gl.disable(gl.BLEND); gl.clearColor(0, 0, 0, 0);
    if (!out.surf) { out.surf = doc.createElement('canvas'); out.clouds = doc.createElement('canvas'); }
    out.surf.width = out.surf.height = S;
    out.clouds.width = out.clouds.height = S;
    srcs = imgs;
    return !gl.getError();
  }
  function pass(mode, ang, into) {
    gl.uniform2f(U.rot, Math.cos(ang), Math.sin(ang)); gl.uniform1f(U.mode, mode);
    gl.clear(gl.COLOR_BUFFER_BIT); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    const g = into.getContext('2d'); g.globalCompositeOperation = 'copy'; g.drawImage(cv, 0, 0);
  }
  // imgs: { base, alb, maps, cloud } loaded images; angG / angC: how far the surface / clouds have turned (radians,
  // clockwise on screen). Returns { surf, clouds } (S x S canvases, the disc filling them like planet_base.png) or null.
  function render(imgs, angG, angC, S) {
    if (dead) return null;
    if (lost || (gl && gl.isContextLost())) return out.surf ? out : null;
    try {
      if (!gl) { if (!init(S, imgs)) { dead = true; return null; } }
      if (srcs.alb !== imgs.alb) { dead = true; return null; }
      pass(0, angG, out.surf); pass(1, angC, out.clouds);
      return out;
    } catch (e) { dead = true; return null; }
  }
  root.SDSpin = { render, ok: () => !dead };
})(typeof window !== 'undefined' ? window : globalThis);
