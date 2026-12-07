struct Frame {
  view_proj: mat4x4f,
  cam_right: vec4f,
  cam_up: vec4f,
  viewport: vec4f, // Width, height, inverse atlas width, inverse atlas height.
}

@group(0) @binding(0) var<uniform> frame: Frame;
@group(0) @binding(1) var<uniform> plate: vec4f; // Offset x, offset z, size, unused.

struct VertexOutput {
  @builtin(position) clip_position: vec4f,
  @location(0) plate_position: vec2f,
}

const CORNERS = array(
  vec2f(0, 0), vec2f(0, 1), vec2f(1, 1),
  vec2f(0, 0), vec2f(1, 1), vec2f(1, 0),
);

@vertex fn vs_main(@builtin(vertex_index) vertex: u32) -> VertexOutput {
  let local = CORNERS[vertex] * (plate.z + 2.0) - 1.0;
  let xz = plate.xy + local;
  return VertexOutput(frame.view_proj * vec4f(xz.x, -0.02, xz.y, 1.0), local);
}

@fragment fn fs_main(input: VertexOutput) -> @location(0) vec4f {
  let p = input.plate_position;
  let d = length(p - clamp(p, vec2f(0.0), vec2f(plate.z)));
  return vec4f(0.0, 0.0, 0.0, 0.6 * (1.0 - smoothstep(0.0, 1.0, d)));
}
