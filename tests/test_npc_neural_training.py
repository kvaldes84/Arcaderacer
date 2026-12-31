import unittest
import sys
from pathlib import Path
import torch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'training' / 'npc-neural'))
from train import TacticalPolicy, compute_losses, classification_metrics, INPUT_FEATURES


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

    def test_classification_metrics_cover_all_classes(self):
        targets = torch.tensor([0, 1, 2, 3, 0, 1, 2, 3])
        predictions = torch.tensor([0, 1, 2, 3, 0, 0, 2, 3])
        metrics = classification_metrics(predictions, targets)
        self.assertEqual(metrics['accuracy'], 0.875)
        self.assertEqual(len(metrics['perClass']), 4)
        self.assertEqual(len(metrics['confusionMatrix']), 4)


if __name__ == '__main__':
    unittest.main()
