struct Frame {
  view_proj: mat4x4f,
}

struct Color {
  rgb: vec4f,
}

@group(0) @binding(0) var<uniform> frame: Frame;
@group(0) @binding(1) var<uniform> color: Color;

struct VertexInput {
  @location(0) position: vec3f,
}

struct VertexOutput {
  @builtin(position) clip_position: vec4f,
  @location(0) color: vec4f,
}

@vertex fn vs_main(input: VertexInput) -> VertexOutput {
  return VertexOutput(frame.view_proj * vec4f(input.position, 1.0), color.rgb);
}

fn linear_to_srgb(value: vec3f) -> vec3f {
  let low = value * 12.92;
  let high = 1.055 * pow(max(value, vec3f(0.0)), vec3f(1.0 / 2.4)) - 0.055;
  return select(low, high, value > vec3f(0.0031308));
}

@fragment fn fs_main(input: VertexOutput) -> @location(0) vec4f {
  return vec4f(linear_to_srgb(input.color.rgb), input.color.a);
}
