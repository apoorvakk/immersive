precision highp float;

varying vec2 vUv;

uniform sampler2D uVideo;
uniform vec2 uMouse;
uniform float time;
uniform float uStrength;
uniform int uSamples;

// ---- SAFE SAMPLER ----
vec4 sampleColor(vec2 uv, out float valid) {
  if (
    uv.x < 0.0 || uv.x > 1.0 ||
    uv.y < 0.0 || uv.y > 1.0
  ) {
    valid = 0.0;
    return vec4(1.0, 1.0, 1.0, 0.0);
  }
  valid = 1.0;
  return texture2D(uVideo, uv);
}

void main() {

  vec2 uv = vUv;

  vec2 d = uv - uMouse;
  float dist = dot(d, d);
  float influence = exp(-dist * 60.0);

  

  // ---- DIRECTION ----
  float angle = time * 2.0 + dist * 12.0;
  vec2 dir = vec2(cos(angle), sin(angle));

  vec3 col = vec3(0.0);
  float weightSum = 0.0;

  // ---- STRONGER BLUR + LONGER TRAIL ----
  float strength = influence * uStrength * 0.0015;
  float count = float(max(uSamples, 1));

  for (int i = 0; i < 64; i++) {
    if (i >= uSamples) break;

    float f = float(i) / (count - 1.0);

    // non-linear spread for soft trail
    float spread = f * f;

    vec2 suv = uv - dir * strength * spread;

    float w;
    vec3 c = sampleColor(suv, w).rgb;

    float weight = mix(1.0, 0.2, f);

    col += c * w * weight;
    weightSum += w * weight;
  }

  if (weightSum > 0.0) {
    col /= weightSum;
  }

  // ---- RGB SPLIT ----
  vec2 rgbShift = dir * influence * 0.0045;

  float wR;
  float wB;

  float r = sampleColor(uv + rgbShift, wR).r;
  float g = col.g;
  float b = sampleColor(uv - rgbShift, wB).b;

  vec3 finalCol = vec3(
    r * wR,
    g,
    b * wB
  );

  // ---- SUBTLE WARM TONE ----
  vec3 warm = vec3(1.04, 1.02, 0.96);
  finalCol *= mix(vec3(1.0), warm, influence * 0.4);

  gl_FragColor = vec4(finalCol, 1.0);
}
