struct Scene {
  model: mat4x4f,
  view: mat4x4f,
  view_proj: mat4x4f,
  tint: vec4f,
  time: f32,
  drift: f32,
  size: f32,
  variance: f32,
  dpr: f32,
  ref_dist: f32,
  use_tint: f32,
  resolution: vec2f, // Device pixels.
}

@group(0) @binding(0) var<uniform> scene: Scene;

struct VertexInput {
  @location(0) home: vec3f,
  @location(1) color: vec3f,
  @location(2) shade: f32,
  @location(3) seed: f32,
  @builtin(vertex_index) vertex: u32,
}

struct VertexOutput {
  @builtin(position) clip_position: vec4f,
  @location(0) color: vec3f,
  @location(1) local: vec2f,
}

const CORNERS = array(
  vec2f(-0.5, -0.5), vec2f(0.5, -0.5), vec2f(0.5, 0.5),
  vec2f(-0.5, -0.5), vec2f(0.5, 0.5), vec2f(-0.5, 0.5),
);

@vertex fn vs_main(input: VertexInput) -> VertexOutput {
  let t = scene.time + input.seed * 39.0;
  let drift = scene.drift * 0.005 * vec3f(
    sin(t * 1.7 + input.seed * 61.0),
    cos(t * 1.3 + input.seed * 23.0),
    sin(t * 2.3 + input.seed * 47.0),
  );
  let world = scene.model * vec4f(input.home + drift, 1.0);
  let view = scene.view * world;
  let jitter = 1.0 + scene.variance * (fract(input.seed * 7.13) - 0.5) * 1.4;
  let pixel_size = clamp(
    scene.size * scene.dpr * jitter * (scene.ref_dist / max(-view.z, 0.1)),
    0.0,
    64.0,
  );
  let corner = CORNERS[input.vertex];
  let clip = scene.view_proj * world;
  let offset = (corner * pixel_size * 2.0 * clip.w) / scene.resolution;
  let color = mix(
    input.color,
    scene.tint.rgb * clamp(input.shade, 0.0, 1.0),
    clamp(scene.use_tint, 0.0, 1.0),
  );
  return VertexOutput(vec4f(clip.xy + offset, clip.z, clip.w), color, corner);
}

@fragment fn fs_main(input: VertexOutput) -> @location(0) vec4f {
  let r2 = dot(input.local, input.local);
  let alpha = 1.0 - smoothstep(0.16, 0.25, r2);
  if (alpha < 0.08) {
    discard;
  }
  // Premultiplied color for the premultiplied surface.
  return vec4f(input.color * alpha, alpha);
}
