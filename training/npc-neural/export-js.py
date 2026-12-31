import argparse
import json
from pathlib import Path

import torch

from train import INPUT_FEATURES, TacticalPolicy


def read_samples(path, limit):
    samples = []
    with open(path, 'r', encoding='utf-8') as handle:
        for line in handle:
            if not line.strip():
                continue
            record = json.loads(line)
            observation = record['observation']
            features = list(observation['egoFeatures'])
            for row in observation['obstacleFeatures']:
                features.extend(row)
            if len(features) != INPUT_FEATURES:
                raise ValueError(f"expected {INPUT_FEATURES} features, got {len(features)}")
            samples.append(features)
            if len(samples) >= limit:
                break
    if not samples:
        raise ValueError('no expert observations found for parity validation')
    return samples


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--checkpoint', required=True)
    parser.add_argument('--schema', required=True)
    parser.add_argument('--samples', required=True)
    parser.add_argument('--model-output', required=True)
    parser.add_argument('--golden-output', required=True)
    parser.add_argument('--golden-count', type=int, default=64)
    args = parser.parse_args()

    checkpoint = torch.load(args.checkpoint, map_location='cpu', weights_only=True)
    metadata = checkpoint['metadata']
    schema = json.loads(Path(args.schema).read_text(encoding='utf-8'))
    if metadata['inputFeatureCount'] != INPUT_FEATURES or schema['inputFeatureCount'] != INPUT_FEATURES:
        raise ValueError('model and observation schema feature counts do not match')
    if metadata['observationSchemaVersion'] != schema['observationSchemaVersion']:
        raise ValueError('model and observation schema versions do not match')

    model = TacticalPolicy(INPUT_FEATURES)
    model.load_state_dict(checkpoint['model_state_dict'])
    model.eval()

    weights = {
        name: tensor.detach().cpu().float().tolist()
        for name, tensor in model.state_dict().items()
    }
    payload = {
        'formatVersion': 1,
        'modelId': metadata['modelId'],
        'architecture': {
            'inputFeatures': INPUT_FEATURES,
            'hiddenSizes': [128, 64],
            'activation': 'relu',
            'normalization': 'layernorm',
            'layerNormEpsilon': 1e-5,
            'dropoutEnabledAtInference': False,
            'maneuverClasses': metadata['maneuverMapping'],
            'corridorOutput': 'tanh-bounded road-relative preference fraction'
        },
        'metadata': metadata,
        'observationSchema': schema,
        'weights': weights
    }
    Path(args.model_output).parent.mkdir(parents=True, exist_ok=True)
    Path(args.golden_output).parent.mkdir(parents=True, exist_ok=True)

    features = read_samples(args.samples, args.golden_count)
    with torch.inference_mode():
        tensor = torch.tensor(features, dtype=torch.float32)
        logits, offsets = model(tensor)
    golden = {
        'modelId': metadata['modelId'],
        'inputFeatureCount': INPUT_FEATURES,
        'samples': [
            {
                'features': row,
                'logits': logits[index].tolist(),
                'preferredOffsetFraction': float(offsets[index])
            }
            for index, row in enumerate(features)
        ]
    }
    Path(args.model_output).write_text(json.dumps(payload, separators=(',', ':'), allow_nan=False) + '\n', encoding='utf-8')
    Path(args.golden_output).write_text(json.dumps(golden, separators=(',', ':'), allow_nan=False) + '\n', encoding='utf-8')
    print(json.dumps({
        'modelId': metadata['modelId'],
        'modelBytes': Path(args.model_output).stat().st_size,
        'goldenSampleCount': len(features),
        'inputFeatureCount': INPUT_FEATURES
    }))


if __name__ == '__main__':
    main()
