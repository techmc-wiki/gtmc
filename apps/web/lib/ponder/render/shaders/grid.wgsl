struct Frame {
  view_proj: mat4x4f,
  cam_right: vec4f,
  cam_up: vec4f,
  viewport: vec4f,
}

@group(0) @binding(0) var<uniform> frame: Frame;
@group(0) @binding(1) var<uniform> rect: vec4f; // Min x, min z, max x, max z.
@group(0) @binding(2) var<uniform> color: vec4f; // sRGB, alpha.

struct VertexOutput {
  @builtin(position) clip_position: vec4f,
  @location(0) xz: vec2f,
}

const CORNERS = array(
  vec2f(0, 0), vec2f(0, 1), vec2f(1, 1),
  vec2f(0, 0), vec2f(1, 1), vec2f(1, 0),
);

// Just under the bottom block faces, so lines never z-fight with them.
const GRID_Y = -0.002;

@vertex fn vs_main(@builtin(vertex_index) vertex: u32) -> VertexOutput {
  let xz = mix(rect.xy, rect.zw, CORNERS[vertex]);
  return VertexOutput(frame.view_proj * vec4f(xz.x, GRID_Y, xz.y, 1.0), xz);
}

// One-pixel lines on every integer x and z, antialiased by the screen-space derivative.
@fragment fn fs_main(input: VertexOutput) -> @location(0) vec4f {
  let width = fwidth(input.xz);
  let distance = abs(fract(input.xz + 0.5) - 0.5) / max(width, vec2f(1e-4));
  let coverage = 1.0 - min(min(distance.x, distance.y), 1.0);
  if (coverage <= 0.0) {
    discard;
  }
  return vec4f(color.rgb, color.a * coverage);
}
