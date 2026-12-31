import json
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "training" / "npc-intent"))
from train_residual import ResidualModel, load_split
import torch

class TrafficResidualResearchChecks(unittest.TestCase):
    def test_model_outputs_three_finite_horizon_corrections(self):
        torch.manual_seed(7)
        model = ResidualModel().eval()
        output = model(torch.zeros((4, 193), dtype=torch.float32))
        self.assertEqual(tuple(output.shape), (4, 3))
        self.assertTrue(bool(torch.isfinite(output).all()))

    def test_loader_preserves_baseline_and_future_displacement(self):
        record = {
            "datasetVersion": 4,
            "baselinePredictorVersion": 1,
            "observationSchemaVersion": 3,
            "episode": {"seed": 2303, "scenarioFamily": "baseline", "difficulty": "EASY", "environmentIndex": 0},
            "observation": {"egoFeatures": [0.0] * 22, "obstacleFeatures": [[0.0] * 14 for _ in range(12)]},
            "baselinePrediction": {"0.5": 0.1, "1.0": 0.2, "1.5": 0.3},
            "labels": {"intent": "stay", "horizons": {
                "0.5": {"deltaLateral": 0.11},
                "1.0": {"deltaLateral": 0.19},
                "1.5": {"deltaLateral": 0.31}
            }}
        }
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "sample.jsonl"
            path.write_text(json.dumps(record) + "\n", encoding="utf-8")
            loaded = load_split(path, 1)
        self.assertEqual(loaded["x"].shape, (1, 193))
        self.assertEqual(loaded["actual"].shape, (1, 3))
        for actual, expected in zip(loaded["baseline"][0].tolist(), [0.1, 0.2, 0.3]):
            self.assertAlmostEqual(actual, expected, places=6)
        for actual, expected in zip(loaded["actual"][0].tolist(), [0.11, 0.19, 0.31]):
            self.assertAlmostEqual(actual, expected, places=6)
        self.assertEqual(loaded["seed"].tolist(), [2303])

if __name__ == "__main__":
    unittest.main()
