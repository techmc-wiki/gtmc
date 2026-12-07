struct Frame {
  view_proj: mat4x4f,
  cam_right: vec4f,
  cam_up: vec4f,
  viewport: vec4f, // Width, height, inverse atlas width, inverse atlas height.
}

struct Object {
  model: mat4x4f,
  brightness: f32,
  alpha_cutoff: f32,
}

@group(0) @binding(0) var<uniform> frame: Frame;
@group(0) @binding(1) var<uniform> obj: Object;
@group(0) @binding(2) var atlas: texture_2d<f32>;
@group(0) @binding(3) var atlas_sampler: sampler;

struct VertexInput {
  @location(0) position: vec3f,
  @location(1) uv: vec2f,
  @location(2) uv_limit: vec4f,
  @location(3) color: vec3f,
  @location(4) normal: vec3f,
}

struct VertexOutput {
  @builtin(position) clip_position: vec4f,
  @location(0) uv: vec2f,
  @location(1) @interpolate(flat) uv_limit: vec4f,
  @location(2) color: vec3f,
}

@vertex fn vs_main(input: VertexInput) -> VertexOutput {
  let n = input.normal;
  let shade = n.x * n.x * 0.6 + n.z * n.z * 0.8 + n.y * n.y * select(0.5, 1.0, n.y > 0.0);
  return VertexOutput(
    frame.view_proj * obj.model * vec4f(input.position, 1.0),
    input.uv,
    input.uv_limit,
    input.color * shade * obj.brightness,
  );
}

@fragment fn fs_main(input: VertexOutput) -> @location(0) vec4f {
  let pad = frame.viewport.zw * 0.5;
  let uv = clamp(input.uv, input.uv_limit.xy + pad, input.uv_limit.zw - pad);
  let texel = textureSample(atlas, atlas_sampler, uv);
  if texel.a < obj.alpha_cutoff {
    discard;
  }
  return vec4f(texel.rgb * input.color, texel.a);
}
