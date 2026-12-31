import sys
import unittest
from pathlib import Path
import numpy as np
import torch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "training" / "npc-intent"))
from train_residual_gated import GatedResidualModel, apply_movement_gate, mae

class GatedResidualResearchChecks(unittest.TestCase):
    def test_model_outputs_three_residuals_and_three_movement_logits(self):
        torch.manual_seed(11)
        model = GatedResidualModel().eval()
        residual, movement = model(torch.zeros((5, 193), dtype=torch.float32))
        self.assertEqual(tuple(residual.shape), (5, 3))
        self.assertEqual(tuple(movement.shape), (5, 3))
        self.assertTrue(bool(torch.isfinite(residual).all()))
        self.assertTrue(bool(torch.isfinite(movement).all()))

    def test_gate_leaves_baseline_unchanged_when_confidence_is_below_threshold(self):
        baseline = np.array([[0.1, 0.2, 0.3], [0.4, 0.5, 0.6]], dtype=np.float32)
        residual = np.ones((2, 3), dtype=np.float32)
        probabilities = np.array([[0.2, 0.8, 0.1], [0.7, 0.4, 0.9]], dtype=np.float32)
        corrected = apply_movement_gate(baseline, residual, probabilities, [0.5, 0.5, 0.95])
        expected = np.array([[0.1, 1.2, 0.3], [1.4, 0.5, 0.6]], dtype=np.float32)
        np.testing.assert_allclose(corrected, expected, atol=1e-6)

    def test_no_correction_is_exact_baseline_fallback(self):
        baseline = np.array([[0.2, -0.1, 0.4]], dtype=np.float32)
        residual = np.array([[4.0, 4.0, 4.0]], dtype=np.float32)
        probability = np.array([[0.99, 0.99, 0.99]], dtype=np.float32)
        corrected = apply_movement_gate(baseline, residual, probability, [1.01, 1.01, 1.01])
        np.testing.assert_array_equal(corrected, baseline)
        self.assertEqual(mae(np.zeros_like(baseline), corrected), mae(np.zeros_like(baseline), baseline))

if __name__ == "__main__":
    unittest.main()
