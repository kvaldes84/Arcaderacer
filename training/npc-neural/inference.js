const finiteArray = (value, name) => {
  if (!Array.isArray(value) || value.some(item => !Number.isFinite(item))) {
    throw new TypeError(name + ' must be an array of finite numbers');
  }
  return value;
};

function linear(input, weight, bias) {
  const output = new Float32Array(bias.length);
  const inputSize = input.length;
  for (let out = 0; out < bias.length; out++) {
    const row = weight[out];
    let sum = bias[out];
    for (let index = 0; index < inputSize; index++) {
      sum += row[index] * input[index];
    }
    output[out] = Math.fround(sum);
  }
  return output;
}

function layerNorm(input, gamma, beta, epsilon) {
  let mean = 0;
  for (let i = 0; i < input.length; i++) mean += input[i];
  mean /= input.length;

  let variance = 0;
  for (let i = 0; i < input.length; i++) {
    const delta = input[i] - mean;
    variance += delta * delta;
  }
  variance /= input.length;
  const inverseStd = 1 / Math.sqrt(variance + epsilon);
  const output = new Float32Array(input.length);
  for (let i = 0; i < input.length; i++) {
    output[i] = Math.fround((input[i] - mean) * inverseStd * gamma[i] + beta[i]);
  }
  return output;
}

function relu(input) {
  const output = new Float32Array(input.length);
  for (let i = 0; i < input.length; i++) output[i] = Math.max(0, input[i]);
  return output;
}

export function createNpcNeuralPolicy(payload) {
  if (!payload || payload.formatVersion !== 1 || !payload.weights || !payload.metadata) {
    throw new TypeError('unsupported NPC neural policy payload');
  }
  const schema = payload.observationSchema;
  if (!schema || schema.observationSchemaVersion !== payload.metadata.observationSchemaVersion ||
      schema.inputFeatureCount !== payload.metadata.inputFeatureCount) {
    throw new Error('NPC neural policy observation schema mismatch');
  }
  return {
    modelId: payload.modelId,
    outputSemantics: payload.neuroevolution?.outputSemantics ?? 'absolute-corridor-preference',
    inputFeatureCount: payload.architecture.inputFeatures,
    epsilon: payload.architecture.layerNormEpsilon,
    weights: payload.weights
  };
}

export function predictNpcNeuralPolicy(policy, inputFeatures) {
  if (!policy || inputFeatures?.length !== policy.inputFeatureCount) {
    throw new RangeError('NPC neural policy expected ' + policy?.inputFeatureCount + ' input features');
  }
  const input = Float32Array.from(finiteArray(inputFeatures, 'inputFeatures'), Math.fround);
  const weights = policy.weights;

  let hidden = linear(input, weights['backbone.0.weight'], weights['backbone.0.bias']);
  hidden = layerNorm(hidden, weights['backbone.1.weight'], weights['backbone.1.bias'], policy.epsilon);
  hidden = relu(hidden);
  hidden = linear(hidden, weights['backbone.4.weight'], weights['backbone.4.bias']);
  hidden = layerNorm(hidden, weights['backbone.5.weight'], weights['backbone.5.bias'], policy.epsilon);
  hidden = relu(hidden);

  const logits = linear(hidden, weights['maneuver_head.weight'], weights['maneuver_head.bias']);
  const offsetRaw = linear(hidden, weights['offset_head.0.weight'], weights['offset_head.0.bias'])[0];
  const maxLogit = Math.max(...logits);
  const exp = Array.from(logits, value => Math.exp(value - maxLogit));
  const total = exp.reduce((sum, value) => sum + value, 0);
  const probabilities = exp.map(value => value / total);

  return {
    logits: Array.from(logits),
    probabilities,
    predictedManeuverIndex: probabilities.indexOf(Math.max(...probabilities)),
    preferredOffsetFraction: Math.fround(Math.tanh(offsetRaw))
  };
}
