struct Frame {
  view_proj: mat4x4f,
  cam_right: vec4f,
  cam_up: vec4f,
  viewport: vec4f, // Width, height, inverse atlas width, inverse atlas height.
}

@group(0) @binding(0) var<uniform> frame: Frame;

struct VertexInput {
  @location(0) a: vec3f,
  @location(1) b: vec3f,
  @location(2) color: vec4f,
  @location(3) width_px: f32,
  @builtin(vertex_index) vertex: u32,
}

struct VertexOutput {
  @builtin(position) clip_position: vec4f,
  @location(0) color: vec4f,
}

const CORNERS = array(
  vec2f(0, -1), vec2f(1, -1), vec2f(1, 1),
  vec2f(0, -1), vec2f(1, 1), vec2f(0, 1),
);

@vertex fn vs_main(input: VertexInput) -> VertexOutput {
  let a = frame.view_proj * vec4f(input.a, 1.0);
  let b = frame.view_proj * vec4f(input.b, 1.0);
  let delta = (b.xy / b.w - a.xy / a.w) * frame.viewport.xy;
  let perpendicular = vec2f(-delta.y, delta.x) / max(length(delta), 0.00001);
  let corner = CORNERS[input.vertex];
  let endpoint = mix(a, b, corner.x);
  let offset = perpendicular * (input.width_px * corner.y) / frame.viewport.xy;
  return VertexOutput(vec4f(endpoint.xy + offset * endpoint.w, endpoint.z - 0.0005 * endpoint.w, endpoint.w), input.color);
}

@fragment fn fs_main(input: VertexOutput) -> @location(0) vec4f {
  return input.color;
}
