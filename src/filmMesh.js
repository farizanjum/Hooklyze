// Use a continuous textured mesh so the sprockets and picture edges stay joined on tight turns.
export function makeFilmMesh(surface, imageHeight) {
  const gl = surface.getContext("webgl", {
    alpha: true,
    antialias: true,
    depth: false,
    premultipliedAlpha: true,
  });
  if (!gl) return null;
  function shader(type, source) {
    const unit = gl.createShader(type);
    gl.shaderSource(unit, source);
    gl.compileShader(unit);
    if (!gl.getShaderParameter(unit, gl.COMPILE_STATUS)) {
      gl.deleteShader(unit);
      return null;
    }
    return unit;
  }
  const vertex = shader(
    gl.VERTEX_SHADER,
    "attribute vec2 position; attribute vec2 uv; varying vec2 vUV; void main(){ gl_Position=vec4(position,0.,1.); vUV=uv; }",
  );
  const fragment = shader(
    gl.FRAGMENT_SHADER,
    "precision mediump float; varying vec2 vUV; uniform sampler2D film; uniform float offset; void main(){ gl_FragColor=texture2D(film,vec2(vUV.x,fract(vUV.y+offset))); }",
  );
  if (!vertex || !fragment) return null;
  const program = gl.createProgram();
  gl.attachShader(program, vertex);
  gl.attachShader(program, fragment);
  gl.linkProgram(program);
  gl.deleteShader(vertex);
  gl.deleteShader(fragment);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    gl.deleteProgram(program);
    return null;
  }
  const buffer = gl.createBuffer(),
    texture = gl.createTexture();
  const offset = gl.getUniformLocation(program, "offset");
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  const pos = gl.getAttribLocation(program, "position"),
    uv = gl.getAttribLocation(program, "uv");
  gl.enableVertexAttribArray(pos);
  gl.vertexAttribPointer(pos, 2, gl.FLOAT, false, 16, 0);
  gl.enableVertexAttribArray(uv);
  gl.vertexAttribPointer(uv, 2, gl.FLOAT, false, 16, 8);
  gl.bindTexture(gl.TEXTURE_2D, texture);
  for (const key of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T])
    gl.texParameteri(gl.TEXTURE_2D, key, gl.CLAMP_TO_EDGE);
  for (const key of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER])
    gl.texParameteri(gl.TEXTURE_2D, key, gl.LINEAR);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
  let count = 0;
  return {
    resize(strip, width, height) {
      const vertices = [];
      for (const s of strip)
        for (const sign of [-1, 1]) {
          const x = s.x + (sign * s.nx * s.width) / 2,
            y = s.y + (sign * s.ny * s.width) / 2;
          vertices.push(
            (x * 2) / width - 1,
            1 - (y * 2) / height,
            (sign + 1) / 2,
            s.start / imageHeight,
          );
        }
      count = vertices.length / 4;
      gl.viewport(0, 0, surface.width, surface.height);
      gl.bufferData(
        gl.ARRAY_BUFFER,
        new Float32Array(vertices),
        gl.STATIC_DRAW,
      );
    },
    draw(image, shift) {
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.RGBA,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        image,
      );
      gl.uniform1f(offset, (shift / imageHeight) % 1);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, count);
    },
    dispose() {
      gl.deleteBuffer(buffer);
      gl.deleteTexture(texture);
      gl.deleteProgram(program);
    },
  };
}
