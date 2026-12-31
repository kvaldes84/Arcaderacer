import unittest
import sys
import json
import tempfile
from pathlib import Path
import torch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'training' / 'npc-neural'))
from train import TacticalPolicy, compute_losses, classification_metrics, load_dataset, write_json, sha256_file, INPUT_FEATURES


class NeuralTrainingContractTests(unittest.TestCase):
    def test_model_output_shapes_and_bounds(self):
        model = TacticalPolicy()
        features = torch.randn(8, INPUT_FEATURES)
        logits, offsets = model(features)
        self.assertEqual(tuple(logits.shape), (8, 4))
        self.assertEqual(tuple(offsets.shape), (8,))
        self.assertTrue(bool((offsets >= -1).all()))
        self.assertTrue(bool((offsets <= 1).all()))

    def test_clamped_targets_are_excluded_from_regression_loss(self):
        logits = torch.tensor([[2.0, 0.0, 0.0, 0.0], [0.0, 2.0, 0.0, 0.0]])
        predicted = torch.tensor([0.25, -0.25])
        maneuver_targets = torch.tensor([0, 1])
        offset_targets = torch.tensor([0.20, 0.90])
        mask = torch.tensor([True, False])
        _, regression_a, _ = compute_losses(logits, predicted, maneuver_targets, offset_targets, mask)
        changed_masked_target = torch.tensor([0.20, -1.0])
        _, regression_b, _ = compute_losses(logits, predicted, maneuver_targets, changed_masked_target, mask)
        self.assertAlmostEqual(float(regression_a), float(regression_b), places=7)

    def test_dataset_loader_preserves_seed_split_and_group_metadata(self):
        ego = [0.0] * 18
        ego[12] = 1.0
        record = {
            'datasetVersion': 4,
            'observationSchemaVersion': 1,
            'actionSchemaVersion': 2,
            'episode': {
                'seed': 101, 'difficulty': 'EASY', 'environmentIndex': 0,
                'scenarioFamily': 'baseline', 'decisionIndex': 0,
                'simulationTimeSeconds': 0.0, 'episodeKey': '101:EASY:0:baseline'
            },
            'observation': {
                'schemaVersion': 1, 'egoFeatures': ego,
                'obstacleFeatures': [[0.0] * 14 for _ in range(12)]
            },
            'action': {
                'maneuver': 'follow', 'preferredTargetOffsetFraction': 0.0,
                'targetWasClamped': False
            },
            'expertDiagnostics': {
                'rawTargetOffsetFraction': 0.0, 'targetWasClamped': False
            }
        }
        summary = {
            'datasetVersion': 4, 'observationSchemaVersion': 1,
            'actionSchemaVersion': 2, 'sampleCount': 1,
            'seedSplits': {'101': 'train'}
        }
        with tempfile.TemporaryDirectory() as directory:
            dataset_path = Path(directory) / 'sample.jsonl'
            summary_path = Path(directory) / 'summary.json'
            dataset_path.write_text(json.dumps(record) + '\n', encoding='utf-8')
            summary_path.write_text(json.dumps(summary), encoding='utf-8')
            features, classes, offsets, mask, splits, groups, _, buffers = load_dataset(dataset_path, summary_path)
            self.assertEqual(tuple(features.shape), (1, INPUT_FEATURES))
            self.assertEqual(int(classes[0]), 0)
            self.assertTrue(bool(mask[0]))
            self.assertEqual(int(splits[0]), 0)
            self.assertEqual(int(groups['scenario'][0]), 0)
            self.assertEqual(int(groups['difficulty'][0]), 0)
            self.assertEqual(int(groups['environment'][0]), 0)
            self.assertEqual(int(groups['personality'][0]), 0)

    def test_json_artifacts_are_valid_and_dataset_hash_is_stable(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / 'metrics.json'
            write_json(path, {'accuracy': 0.75, 'count': 12})
            self.assertEqual(json.loads(path.read_text(encoding='utf-8')), {'accuracy': 0.75, 'count': 12})
            source = Path(directory) / 'source.bin'
            source.write_bytes(b'abc')
            self.assertEqual(sha256_file(source), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad')

    def test_classification_metrics_cover_all_classes(self):
        targets = torch.tensor([0, 1, 2, 3, 0, 1, 2, 3])
        predictions = torch.tensor([0, 1, 2, 3, 0, 0, 2, 3])
        metrics = classification_metrics(predictions, targets)
        self.assertEqual(metrics['accuracy'], 0.875)
        self.assertEqual(len(metrics['perClass']), 4)
        self.assertEqual(len(metrics['confusionMatrix']), 4)


if __name__ == '__main__':
    unittest.main()
