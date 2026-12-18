// Paper geometry and lighting adapted from Canvas UI Peel by David Haz.
// https://canvasui.dev/docs/components/peel (MIT + Commons Clause)

struct Sheet {
  uRes: vec2f,
  uSide: f32,
  uPeel: f32,
  uReveal: f32,
  uCurl: f32,
  uBow: f32,
  uFocal: f32,
  uZone: f32,
  uBulge: f32,
  uPointer: vec2f,
  uShade: f32,
  uMaxX: f32,
  uShine: f32,
  uCross: f32,
  uSpan: f32,
  uShineColor: vec3f,
}

struct VertexInput {
  @location(0) grid: vec2f,
}

struct VertexOutput {
  @builtin(position) position: vec4f,
  @location(0) uv: vec2f,
  @location(1) shade: f32,
  @location(2) side: vec2f,
}

@group(0) @binding(0) var<uniform> sheet: Sheet;
@group(0) @binding(1) var uContent: texture_2d<f32>;
@group(0) @binding(2) var uContentSampler: sampler;

const PI = 3.1415926;

@vertex fn vs_main(input: VertexInput) -> VertexOutput {
  var output: VertexOutput;
  output.uv = input.grid;
  let p = input.grid * sheet.uRes;
  let cross_len = select(sheet.uRes.x, sheet.uRes.y, sheet.uSide < 1.5);
  var uu: f32;
  var vv: f32;
  if (sheet.uSide < 0.5) {
    uu = p.x;
    vv = p.y;
  } else if (sheet.uSide < 1.5) {
    uu = sheet.uRes.x - p.x;
    vv = p.y;
  } else if (sheet.uSide < 2.5) {
    uu = p.y;
    vv = p.x;
  } else {
    uu = sheet.uRes.y - p.y;
    vv = p.x;
  }

  let A = clamp(sheet.uPeel, 0.0, 1.0);
  let f = A * sheet.uReveal;
  let R = max(sheet.uCurl * A, 0.001);
  let c0 = f + R;

  let dvB = (sheet.uPointer.y - vv) / max(cross_len * 0.28, 1.0);
  let prox = clamp(1.0 - sheet.uPointer.x / max(c0 + sheet.uZone, 1.0), 0.0, 1.0);
  let c = c0 + sheet.uBulge * A * prox * prox * exp(-dvB * dvB);

  var x = uu;
  var z = 0.0;
  var sh = 0.0;
  if (A > 0.001 && uu < c) {
    let theta = (c - uu) / R;
    if (theta <= PI) {
      x = c - R * sin(theta);
      z = R * (1.0 - cos(theta));
    } else {
      x = c + (theta - PI) * R;
      z = 2.0 * R;
    }
    sh = sin(clamp(theta, 0.0, PI));
  }
  z += sheet.uBow * A * sin(PI * vv / max(cross_len, 1.0)) * clamp(z / max(R, 1.0), 0.0, 1.5);
  z = clamp(z, -sheet.uFocal * 0.2, sheet.uFocal * 0.45);
  output.shade = sh * smoothstep(0.0, 0.08, A);
  output.side = vec2f(uu, vv);

  var q: vec2f;
  if (sheet.uSide < 0.5) {
    q = vec2f(x, vv);
  } else if (sheet.uSide < 1.5) {
    q = vec2f(sheet.uRes.x - x, vv);
  } else if (sheet.uSide < 2.5) {
    q = vec2f(vv, x);
  } else {
    q = vec2f(vv, sheet.uRes.y - x);
  }

  let ndc = (q / sheet.uRes) * 2.0 - vec2f(1.0);
  let w = (sheet.uFocal - z) / sheet.uFocal;
  // Depth orders the folded paper over the flat sheet. Without it the fold and
  // the sheet behind it interleave by triangle order and the overlap renders as
  // horizontal bands.
  output.position = vec4f(ndc.x, -ndc.y, w * clamp(w, 0.0, 1.0), w);
  return output;
}

@fragment fn fs_main(
  input: VertexOutput,
  @builtin(front_facing) front: bool,
) -> @location(0) vec4f {
  let uv = clamp(input.uv, vec2f(0.001), vec2f(sheet.uMaxX - 0.001, 0.999));
  let tex = textureSample(uContent, uContentSampler, uv);
  let sh = 1.0 - clamp(sheet.uShade, 0.0, 1.0) * 0.7 * pow(max(input.shade, 0.0), 1.3);
  let du = max(input.side.x, 0.0);
  let line = exp(-du / 2.5) + exp(-du / 18.0) * 0.25;
  let dv = (input.side.y - sheet.uPointer.y) / max(sheet.uCross * 0.45, 1.0);
  let prox = clamp(1.0 - sheet.uPointer.x / max(sheet.uSpan, 1.0), 0.0, 1.0);
  let shine = sheet.uShine * line * exp(-dv * dv) * prox * prox;
  let paper = select(
    tex.rgb,
    mix(vec3f(0.961, 0.957, 0.937), tex.rgb, 0.12),
    front,
  );
  let rgb = mix(paper * sh, sheet.uShineColor, clamp(shine, 0.0, 1.0));
  return vec4f(rgb * tex.a, tex.a);
}
