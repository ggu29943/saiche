import { BlendFunction, Effect } from 'postprocessing';

const fragmentShader = /* glsl */ `
  void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
    vec2 ray = uv - vec2(.62, .50);
    float strength = .17 * smoothstep(.15, .70, length(ray));
    if (strength == 0.0) {
      outputColor = inputColor;
      return;
    }

    vec3 streak = vec3(0.0);
    for (int sampleIndex = 0; sampleIndex < 12; sampleIndex++) {
      float t = float(sampleIndex) / 11.0;
      streak += texture2D(inputBuffer, uv - ray * strength * t).rgb;
    }
    outputColor = vec4(streak / 12.0, inputColor.a);
  }
`;

export class RadialRushEffect extends Effect {
  constructor() {
    super('RadialRush', fragmentShader, { blendFunction: BlendFunction.NORMAL });
  }
}
