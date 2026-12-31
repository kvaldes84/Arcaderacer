import argparse
import array
import hashlib
import json
import math
import platform
import random
import time
from pathlib import Path

import torch
from torch import nn
from torch.nn import functional as F
from torch.utils.data import DataLoader, TensorDataset

INPUT_FEATURES = 18 + 12 * 14
MANEUVER_NAMES = ('follow', 'pass', 'defend', 'yield')
MANEUVER_TO_INDEX = {name: index for index, name in enumerate(MANEUVER_NAMES)}
SCENARIO_NAMES = ('baseline', 'player-feint', 'traffic-lane-change', 'dense-traffic')
DIFFICULTY_NAMES = ('EASY', 'NORMAL', 'HARD')
PERSONALITY_NAMES = ('cautious', 'balanced', 'aggressive', 'defensive', 'technical', 'opportunistic')
SPLIT_TO_INDEX = {'train': 0, 'validation': 1, 'test': 2}


def sha256_file(file_path):
    digest = hashlib.sha256()
    with open(file_path, 'rb') as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b''):
            digest.update(chunk)
    return digest.hexdigest()


def write_json(file_path, payload):
    with open(file_path, 'w', encoding='utf-8') as handle:
        json.dump(payload, handle, indent=2, allow_nan=False)
        handle.write('\\n')


class TacticalPolicy(nn.Module):
    """Small multi-task MLP: tactical maneuver class plus legal corridor preference."""

    def __init__(self, input_features=INPUT_FEATURES):
        super().__init__()
        self.backbone = nn.Sequential(
            nn.Linear(input_features, 128),
            nn.LayerNorm(128),
            nn.ReLU(),
            nn.Dropout(0.08),
            nn.Linear(128, 64),
            nn.LayerNorm(64),
            nn.ReLU()
        )
        self.maneuver_head = nn.Linear(64, len(MANEUVER_NAMES))
        self.offset_head = nn.Sequential(nn.Linear(64, 1), nn.Tanh())

    def forward(self, features):
        shared = self.backbone(features)
        return self.maneuver_head(shared), self.offset_head(shared).squeeze(-1)


def compute_losses(logits, predicted_offset, maneuver_targets, offset_targets,
                   regression_mask, class_weights=None, regression_weight=0.35):
    classification_loss = F.cross_entropy(logits, maneuver_targets, weight=class_weights)
    mask = regression_mask.to(dtype=torch.bool)
    if bool(mask.any()):
        regression_loss = F.smooth_l1_loss(predicted_offset[mask], offset_targets[mask])
    else:
        regression_loss = logits.sum() * 0.0
    return classification_loss, regression_loss, classification_loss + regression_weight * regression_loss


def classification_metrics(predictions, targets):
    confusion = torch.bincount(
        targets.to(torch.int64) * len(MANEUVER_NAMES) + predictions.to(torch.int64),
        minlength=len(MANEUVER_NAMES) ** 2
    ).reshape(len(MANEUVER_NAMES), len(MANEUVER_NAMES))
    per_class = {}
    f1_values = []
    for index, name in enumerate(MANEUVER_NAMES):
        true_positive = int(confusion[index, index])
        false_positive = int(confusion[:, index].sum()) - true_positive
        false_negative = int(confusion[index, :].sum()) - true_positive
        precision = true_positive / (true_positive + false_positive) if true_positive + false_positive else 0.0
        recall = true_positive / (true_positive + false_negative) if true_positive + false_negative else 0.0
        f1 = 2 * precision * recall / (precision + recall) if precision + recall else 0.0
        per_class[name] = {
            'precision': round(precision, 6),
            'recall': round(recall, 6),
            'f1': round(f1, 6),
            'support': int(confusion[index, :].sum())
        }
        f1_values.append(f1)
    accuracy = float(confusion.diag().sum()) / max(1, int(confusion.sum()))
    return {
        'accuracy': round(accuracy, 6),
        'macroF1': round(sum(f1_values) / len(f1_values), 6),
        'perClass': per_class,
        'confusionMatrix': confusion.tolist()
    }


def load_dataset(dataset_path, summary_path):
    with open(summary_path, 'r', encoding='utf-8') as handle:
        summary = json.load(handle)
    if summary.get('datasetVersion') != 4 or summary.get('observationSchemaVersion') != 1 or summary.get('actionSchemaVersion') != 2:
        raise ValueError('unsupported dataset/observation/action version')
    seed_splits = summary.get('seedSplits')
    if not isinstance(seed_splits, dict) or not seed_splits:
        raise ValueError('validated summary is missing seedSplits')

    sample_count = int(summary['sampleCount'])
    feature_buffer = array.array('f')
    class_buffer = array.array('q')
    offset_buffer = array.array('f')
    mask_buffer = array.array('b')
    split_buffer = array.array('b')
    scenario_buffer = array.array('b')
    difficulty_buffer = array.array('b')
    environment_buffer = array.array('b')
    personality_buffer = array.array('b')

    with open(dataset_path, 'r', encoding='utf-8') as handle:
        for line_number, line in enumerate(handle, 1):
            if not line.strip():
                continue
            record = json.loads(line)
            if record.get('datasetVersion') != 4 or record.get('observationSchemaVersion') != 1 or record.get('actionSchemaVersion') != 2:
                raise ValueError(f'unsupported record schema at line {line_number}')
            episode = record['episode']
            split_name = seed_splits.get(str(episode['seed']))
            if split_name not in SPLIT_TO_INDEX:
                raise ValueError(f'unassigned seed {episode["seed"]} at line {line_number}')
            action = record['action']
            if action['maneuver'] not in MANEUVER_TO_INDEX:
                raise ValueError(f'unknown maneuver at line {line_number}')
            observation = record['observation']
            feature_buffer.extend(observation['egoFeatures'])
            for obstacle_row in observation['obstacleFeatures']:
                feature_buffer.extend(obstacle_row)
            class_buffer.append(MANEUVER_TO_INDEX[action['maneuver']])
            offset_buffer.append(float(action['preferredTargetOffsetFraction']))
            mask_buffer.append(0 if action['targetWasClamped'] else 1)
            split_buffer.append(SPLIT_TO_INDEX[split_name])
            scenario_buffer.append(SCENARIO_NAMES.index(episode['scenarioFamily']))
            difficulty_buffer.append(DIFFICULTY_NAMES.index(episode['difficulty']))
            environment_buffer.append(int(episode['environmentIndex']))
            personality_vector = observation['egoFeatures'][12:18]
            if personality_vector.count(1) != 1:
                raise ValueError(f'invalid personality vector at line {line_number}')
            personality_buffer.append(personality_vector.index(1))

    if len(class_buffer) != sample_count:
        raise ValueError(f'summary declares {sample_count} rows, dataset contains {len(class_buffer)}')
    if len(feature_buffer) != sample_count * INPUT_FEATURES:
        raise ValueError('flattened observation feature count does not match schema')

    # Compact array buffers let PyTorch view the dataset without a second full-size copy.
    features = torch.frombuffer(feature_buffer, dtype=torch.float32).reshape(sample_count, INPUT_FEATURES)
    maneuvers = torch.frombuffer(class_buffer, dtype=torch.int64)
    offsets = torch.frombuffer(offset_buffer, dtype=torch.float32)
    regression_mask = torch.frombuffer(mask_buffer, dtype=torch.int8).to(torch.bool)
    split_ids = torch.frombuffer(split_buffer, dtype=torch.int8)
    group_ids = {
        'scenario': torch.frombuffer(scenario_buffer, dtype=torch.int8),
        'difficulty': torch.frombuffer(difficulty_buffer, dtype=torch.int8),
        'environment': torch.frombuffer(environment_buffer, dtype=torch.int8),
        'personality': torch.frombuffer(personality_buffer, dtype=torch.int8)
    }

    if not bool(torch.isfinite(features).all()) or not bool(torch.isfinite(offsets).all()):
        raise ValueError('dataset contains non-finite training values')
    if bool((offsets.abs() > 1.000001).any()):
        raise ValueError('bounded expert target is outside [-1, 1]')
    if not bool((split_ids >= 0).all()) or not bool((split_ids <= 2).all()):
        raise ValueError('dataset contains an unknown split id')

    buffers = (feature_buffer, class_buffer, offset_buffer, mask_buffer, split_buffer,
               scenario_buffer, difficulty_buffer, environment_buffer, personality_buffer)
    return features, maneuvers, offsets, regression_mask, split_ids, group_ids, summary, buffers


@torch.no_grad()
def evaluate(model, features, maneuvers, offsets, regression_mask, class_weights=None, regression_weight=0.35):
    model.eval()
    logits, predicted_offset = model(features)
    classification_loss, regression_loss, combined_loss = compute_losses(
        logits, predicted_offset, maneuvers, offsets, regression_mask,
        class_weights=class_weights, regression_weight=regression_weight
    )
    predictions = logits.argmax(dim=1)
    metrics = classification_metrics(predictions, maneuvers)
    valid = regression_mask.to(torch.bool)
    target_mae = float((predicted_offset[valid] - offsets[valid]).abs().mean()) if bool(valid.any()) else None
    target_median = float((predicted_offset[valid] - offsets[valid]).abs().median()) if bool(valid.any()) else None
    target_p95 = None
    if bool(valid.any()):
        errors = (predicted_offset[valid] - offsets[valid]).abs()
        target_p95 = float(torch.quantile(errors, 0.95))
    metrics.update({
        'classificationLoss': round(float(classification_loss), 6),
        'regressionLoss': round(float(regression_loss), 6),
        'combinedLoss': round(float(combined_loss), 6),
        'targetMAE': round(target_mae, 6) if target_mae is not None else None,
        'targetMedianAbsoluteError': round(target_median, 6) if target_median is not None else None,
        'targetP95AbsoluteError': round(target_p95, 6) if target_p95 is not None else None,
        'unclampedTargetCount': int(valid.sum())
    })
    return metrics


def percentile(values, fraction):
    if not values:
        return None
    ordered = sorted(values)
    index = min(len(ordered) - 1, max(0, math.ceil(fraction * len(ordered)) - 1))
    return ordered[index]


def run_training(args):
    random.seed(args.seed)
    torch.manual_seed(args.seed)
    torch.set_num_threads(args.threads)
    torch.set_num_interop_threads(1)
    torch.use_deterministic_algorithms(True)

    output_dir = Path(args.output)
    output_dir.mkdir(parents=True, exist_ok=True)
    start_time = time.perf_counter()
    dataset_sha256 = sha256_file(args.dataset)
    dataset_file_bytes = Path(args.dataset).stat().st_size
    features, maneuvers, offsets, regression_mask, split_ids, group_ids, summary, buffers = load_dataset(args.dataset, args.summary)

    train_indices = torch.where(split_ids == SPLIT_TO_INDEX['train'])[0]
    validation_indices = torch.where(split_ids == SPLIT_TO_INDEX['validation'])[0]
    test_indices = torch.where(split_ids == SPLIT_TO_INDEX['test'])[0]
    if min(len(train_indices), len(validation_indices), len(test_indices)) == 0:
        raise ValueError('train, validation, and test splits must all contain examples')

    x_train, y_train, offset_train, mask_train = features[train_indices], maneuvers[train_indices], offsets[train_indices], regression_mask[train_indices]
    x_validation, y_validation, offset_validation, mask_validation = features[validation_indices], maneuvers[validation_indices], offsets[validation_indices], regression_mask[validation_indices]
    x_test, y_test, offset_test, mask_test = features[test_indices], maneuvers[test_indices], offsets[test_indices], regression_mask[test_indices]

    class_counts = torch.bincount(y_train, minlength=len(MANEUVER_NAMES)).to(torch.float32)
    if bool((class_counts == 0).any()):
        raise ValueError('training split is missing at least one maneuver class')
    class_weights = class_counts.sum() / (len(MANEUVER_NAMES) * class_counts)
    class_weights = class_weights / class_weights.mean()

    train_loader = DataLoader(
        TensorDataset(x_train, y_train, offset_train, mask_train),
        batch_size=args.batch_size,
        shuffle=True,
        generator=torch.Generator().manual_seed(args.seed),
        num_workers=0
    )

    model = TacticalPolicy()
    optimizer = torch.optim.AdamW(model.parameters(), lr=args.learning_rate, weight_decay=args.weight_decay)
    best_state = None
    best_validation_loss = float('inf')
    best_epoch = 0
    best_validation_metrics = None
    stale_epochs = 0
    history = []

    for epoch in range(1, args.epochs + 1):
        model.train()
        total_loss = 0.0
        total_samples = 0
        for batch_features, batch_maneuvers, batch_offsets, batch_mask in train_loader:
            optimizer.zero_grad(set_to_none=True)
            logits, predicted_offset = model(batch_features)
            _, _, loss = compute_losses(
                logits, predicted_offset, batch_maneuvers, batch_offsets, batch_mask,
                class_weights=class_weights, regression_weight=args.regression_weight
            )
            loss.backward()
            nn.utils.clip_grad_norm_(model.parameters(), max_norm=1.0)
            optimizer.step()
            count = len(batch_features)
            total_loss += float(loss.detach()) * count
            total_samples += count

        validation_metrics = evaluate(
            model, x_validation, y_validation, offset_validation, mask_validation,
            class_weights=class_weights, regression_weight=args.regression_weight
        )
        epoch_record = {
            'epoch': epoch,
            'trainingLoss': round(total_loss / max(1, total_samples), 6),
            'validationLoss': validation_metrics['combinedLoss'],
            'validationAccuracy': validation_metrics['accuracy'],
            'validationMacroF1': validation_metrics['macroF1'],
            'validationTargetMAE': validation_metrics['targetMAE']
        }
        history.append(epoch_record)

        if validation_metrics['combinedLoss'] < best_validation_loss - args.min_delta:
            best_validation_loss = validation_metrics['combinedLoss']
            best_epoch = epoch
            best_validation_metrics = validation_metrics
            best_state = {key: value.detach().cpu().clone() for key, value in model.state_dict().items()}
            stale_epochs = 0
        else:
            stale_epochs += 1
            if stale_epochs >= args.patience:
                break

    if best_state is None:
        raise RuntimeError('training did not produce a valid checkpoint')
    model.load_state_dict(best_state)
    model.eval()

    test_metrics = evaluate(model, x_test, y_test, offset_test, mask_test)
    group_names = {
        'scenario': SCENARIO_NAMES,
        'difficulty': DIFFICULTY_NAMES,
        'environment': tuple(str(index) for index in range(5)),
        'personality': PERSONALITY_NAMES
    }
    group_breakdown = {}
    test_group_ids = {name: values[test_indices] for name, values in group_ids.items()}
    for group_type, names in group_names.items():
        group_breakdown[group_type] = {}
        for group_index, group_name in enumerate(names):
            selected = test_group_ids[group_type] == group_index
            if not bool(selected.any()):
                continue
            group_metrics = evaluate(
                model, x_test[selected], y_test[selected], offset_test[selected], mask_test[selected]
            )
            group_metrics['sampleCount'] = int(selected.sum())
            group_breakdown[group_type][group_name] = group_metrics
    test_metrics['groupBreakdown'] = group_breakdown
    majority_class = int(class_counts.argmax())
    majority_accuracy = float((y_test == majority_class).to(torch.float32).mean())
    valid_train_targets = offset_train[mask_train]
    valid_test_targets = offset_test[mask_test]
    mean_target = float(valid_train_targets.mean())
    mean_target_baseline_mae = float((valid_test_targets - mean_target).abs().mean())

    latency_samples = []
    latency_input = x_test[:1]
    with torch.no_grad():
        for _ in range(25):
            model(latency_input)
        for _ in range(250):
            before = time.perf_counter()
            model(latency_input)
            latency_samples.append((time.perf_counter() - before) * 1000)

    metadata = {
        'modelId': 'npc-tactical-policy-v1',
        'datasetVersion': summary['datasetVersion'],
        'datasetSha256': dataset_sha256,
        'datasetFileBytes': dataset_file_bytes,
        'observationSchemaVersion': summary['observationSchemaVersion'],
        'actionSchemaVersion': summary['actionSchemaVersion'],
        'inputFeatureCount': INPUT_FEATURES,
        'egoFeatureCount': 18,
        'obstacleCapacity': 12,
        'obstacleFeatureCount': 14,
        'maneuverMapping': {name: index for index, name in enumerate(MANEUVER_NAMES)},
        'seedSplits': summary['seedSplits'],
        'outputSemantics': 'Tactical preference only; not steering, throttle, brake, or collision authority.',
        'clampedTargetHandling': 'targetWasClamped examples are excluded from corridor regression loss but retained for maneuver classification.'
    }
    checkpoint_path = output_dir / 'npc_tactical_policy.pt'
    torch.save({'model_state_dict': model.state_dict(), 'metadata': metadata}, checkpoint_path)

    parameter_count = sum(parameter.numel() for parameter in model.parameters())
    metrics = {
        'modelId': metadata['modelId'],
        'datasetVersion': summary['datasetVersion'],
        'datasetSha256': dataset_sha256,
        'datasetFileBytes': dataset_file_bytes,
        'sampleCounts': {
            'train': len(train_indices),
            'validation': len(validation_indices),
            'test': len(test_indices)
        },
        'training': {
            'seed': args.seed,
            'epochsRequested': args.epochs,
            'bestEpoch': best_epoch,
            'batchSize': args.batch_size,
            'learningRate': args.learning_rate,
            'weightDecay': args.weight_decay,
            'regressionWeight': args.regression_weight,
            'patience': args.patience,
            'cpuThreads': args.threads,
            'torchVersion': torch.__version__,
            'pythonVersion': platform.python_version(),
            'device': 'cpu',
            'classCounts': {name: int(class_counts[index]) for index, name in enumerate(MANEUVER_NAMES)},
            'classWeights': {name: round(float(class_weights[index]), 6) for index, name in enumerate(MANEUVER_NAMES)}
        },
        'validation': {'bestEpoch': best_epoch, **best_validation_metrics} if best_validation_metrics else None,
        'test': test_metrics,
        'simpleBaselines': {
            'majorityManeuver': MANEUVER_NAMES[majority_class],
            'majorityManeuverAccuracy': round(majority_accuracy, 6),
            'trainingMeanTargetOffset': round(mean_target, 6),
            'meanTargetOffsetMAE': round(mean_target_baseline_mae, 6)
        },
        'model': {
            'parameterCount': parameter_count,
            'checkpointBytes': checkpoint_path.stat().st_size,
            'singleSampleCpuLatencyMsP50': round(percentile(latency_samples, 0.50), 6),
            'singleSampleCpuLatencyMsP95': round(percentile(latency_samples, 0.95), 6)
        },
        'clampedTargetRate': summary['clampedTargetRate'],
        'trainingHistory': history,
        'trainingSeconds': round(time.perf_counter() - start_time, 3)
    }
    with open(output_dir / 'metrics.json', 'w', encoding='utf-8') as handle:
        json.dump(metrics, handle, indent=2, allow_nan=False)
        handle.write('\n')
    with open(output_dir / 'model_metadata.json', 'w', encoding='utf-8') as handle:
        json.dump(metadata, handle, indent=2, allow_nan=False)
        handle.write('\n')
    print(json.dumps(metrics, indent=2, allow_nan=False))
    return metrics


def parse_args():
    parser = argparse.ArgumentParser(description='Train and evaluate the isolated ArcadeRacer NPC tactical policy.')
    parser.add_argument('--dataset', required=True)
    parser.add_argument('--summary', required=True)
    parser.add_argument('--output', default='artifacts/npc-neural-v1')
    parser.add_argument('--epochs', type=int, default=30)
    parser.add_argument('--batch-size', type=int, default=1024)
    parser.add_argument('--patience', type=int, default=5)
    parser.add_argument('--min-delta', type=float, default=0.0001)
    parser.add_argument('--learning-rate', type=float, default=0.001)
    parser.add_argument('--weight-decay', type=float, default=0.0001)
    parser.add_argument('--regression-weight', type=float, default=0.35)
    parser.add_argument('--threads', type=int, default=1)
    parser.add_argument('--seed', type=int, default=20261230)
    args = parser.parse_args()
    if args.epochs < 1 or args.batch_size < 1 or args.patience < 1 or args.threads < 1:
        parser.error('epochs, batch-size, patience, and threads must be positive')
    return args


if __name__ == '__main__':
    run_training(parse_args())
