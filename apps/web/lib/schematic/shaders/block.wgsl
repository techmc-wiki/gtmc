struct Frame {
  view_proj: mat4x4f,
}

struct Params {
  alpha_cutoff: f32,
}

@group(0) @binding(0) var<uniform> frame: Frame;
@group(0) @binding(1) var<uniform> params: Params;
@group(0) @binding(2) var atlas: texture_2d<f32>;
@group(0) @binding(3) var atlas_sampler: sampler;

const GROUND = vec3f(0.13, 0.15, 0.18);
const SKY = vec3f(1.0);
const HEMISPHERE_INTENSITY = 1.1;
const SUN_INTENSITY = 1.4;
// Block (x, y, z) is meshed centered on (x, y, z); shift it so block boundaries
// land on integers, the convention the grid lines use.
const BLOCK_OFFSET = vec3f(0.5);

struct VertexInput {
  @location(0) position: vec3f,
  @location(1) normal: vec3f,
  @location(2) uv: vec2f,
  @location(3) color: vec4f,
}

struct VertexOutput {
  @builtin(position) clip_position: vec4f,
  @location(0) normal: vec3f,
  @location(1) uv: vec2f,
  @location(2) color: vec4f,
}

@vertex fn vs_main(input: VertexInput) -> VertexOutput {
  return VertexOutput(
    frame.view_proj * vec4f(input.position + BLOCK_OFFSET, 1.0),
    input.normal,
    input.uv,
    input.color,
  );
}

fn linear_to_srgb(color: vec3f) -> vec3f {
  let low = color * 12.92;
  let high = 1.055 * pow(max(color, vec3f(0.0)), vec3f(1.0 / 2.4)) - 0.055;
  return select(low, high, color > vec3f(0.0031308));
}

@fragment fn fs_main(input: VertexOutput) -> @location(0) vec4f {
  let texel = textureSample(atlas, atlas_sampler, input.uv);
  let alpha = texel.a * input.color.a;
  if alpha < params.alpha_cutoff {
    discard;
  }

  let normal = normalize(input.normal);
  let hemisphere = mix(GROUND, SKY, normal.y * 0.5 + 0.5) * HEMISPHERE_INTENSITY;
  let sun = normalize(vec3f(1.0, 1.6, 0.8));
  let directional = max(dot(normal, sun), 0.0) * SUN_INTENSITY;
  let albedo = texel.rgb * input.color.rgb;
  return vec4f(linear_to_srgb(albedo * (hemisphere + directional)), alpha);
}
