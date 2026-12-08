struct Frame {
  view_proj: mat4x4f,
  cam_right: vec4f,
  cam_up: vec4f,
  viewport: vec4f, // Width, height, inverse atlas width, inverse atlas height.
}

@group(0) @binding(0) var<uniform> frame: Frame;
@group(0) @binding(2) var atlas: texture_2d<f32>;
@group(0) @binding(3) var atlas_sampler: sampler;

struct VertexInput {
  @location(0) center: vec3f,
  @location(1) size: f32,
  @location(2) uv_rect: vec4f,
  @location(3) color: vec4f,
  @builtin(vertex_index) vertex: u32,
}

struct VertexOutput {
  @builtin(position) clip_position: vec4f,
  @location(0) uv: vec2f,
  @location(1) color: vec4f,
}

const CORNERS = array(
  vec2f(0, 0), vec2f(0, 1), vec2f(1, 1),
  vec2f(0, 0), vec2f(1, 1), vec2f(1, 0),
);

@vertex fn vs_main(input: VertexInput) -> VertexOutput {
  let corner = CORNERS[input.vertex];
  let position = input.center + input.size * (
    (corner.x - 0.5) * frame.cam_right.xyz + (0.5 - corner.y) * frame.cam_up.xyz
  );
  let pad = frame.viewport.zw * 0.5;
  let uv = mix(input.uv_rect.xy + pad, input.uv_rect.zw - pad, corner);
  return VertexOutput(frame.view_proj * vec4f(position, 1.0), uv, input.color);
}

@fragment fn fs_main(input: VertexOutput) -> @location(0) vec4f {
  let color = textureSample(atlas, atlas_sampler, input.uv) * input.color;
  if color.a < 0.1 {
    discard;
  }
  return color;
}
