#!/usr/bin/env python3
"""Offline residual learner for ArcadeRacer traffic trajectories; never controls the game."""
import argparse, hashlib, json, os, random
from pathlib import Path
import numpy as np
import torch
from torch import nn
from torch.utils.data import DataLoader, TensorDataset

HORIZONS = ("0.5", "1.0", "1.5")
SCENARIOS = ("baseline", "player-feint", "traffic-lane-change", "dense-traffic")
DIFFICULTIES = ("EASY", "NORMAL", "HARD")

class ResidualModel(nn.Module):
    def __init__(self):
        super().__init__()
        self.net = nn.Sequential(
            nn.Linear(193, 128), nn.LayerNorm(128), nn.ReLU(), nn.Dropout(0.08),
            nn.Linear(128, 64), nn.LayerNorm(64), nn.ReLU(), nn.Linear(64, 3)
        )
    def forward(self, x):
        return self.net(x)

def sha256(path):
    digest = hashlib.sha256()
    with open(path, "rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()

def load_split(path, expected_count):
    x = np.empty((expected_count, 193), dtype=np.float32)
    actual = np.empty((expected_count, 3), dtype=np.float32)
    baseline = np.empty((expected_count, 3), dtype=np.float32)
    seed = np.empty(expected_count, dtype=np.int32)
    scenario = np.empty(expected_count, dtype=np.int8)
    difficulty = np.empty(expected_count, dtype=np.int8)
    environment = np.empty(expected_count, dtype=np.int8)
    intent = np.empty(expected_count, dtype=np.int8)
    intent_ids = {"stay": 0, "left": 1, "right": 2}
    i = 0
    with open(path, encoding="utf-8") as stream:
        for line_no, line in enumerate(stream, 1):
            if not line.strip():
                continue
            row = json.loads(line)
            if (row.get("datasetVersion") != 4 or row.get("baselinePredictorVersion") != 1
                    or row.get("observationSchemaVersion") != 3):
                raise ValueError(f"Unsupported schema at {path}:{line_no}")
            if i >= expected_count:
                raise ValueError(f"More rows than declared in {path}")
            observation = row["observation"]
            features = np.asarray(
                observation["egoFeatures"] + [v for group in observation["obstacleFeatures"] for v in group],
                dtype=np.float32
            )
            base = np.asarray([row["baselinePrediction"][h] for h in HORIZONS], dtype=np.float32)
            target = np.asarray([row["labels"]["horizons"][h]["deltaLateral"] for h in HORIZONS], dtype=np.float32)
            if features.shape != (190,) or not np.isfinite(features).all() or not np.isfinite(base).all() or not np.isfinite(target).all():
                raise ValueError(f"Invalid numeric data at {path}:{line_no}")
            episode = row["episode"]
            x[i, :190] = features
            x[i, 190:] = base
            actual[i] = target
            baseline[i] = base
            seed[i] = episode["seed"]
            scenario[i] = SCENARIOS.index(episode["scenarioFamily"])
            difficulty[i] = DIFFICULTIES.index(episode["difficulty"])
            environment[i] = episode["environmentIndex"]
            intent[i] = intent_ids[row["labels"]["intent"]]
            i += 1
    if i != expected_count:
        raise ValueError(f"{path}: expected {expected_count} rows, read {i}")
    return {"x": x, "actual": actual, "baseline": baseline, "seed": seed,
            "scenario": scenario, "difficulty": difficulty, "environment": environment, "intent": intent}

def mae(actual, predicted):
    return float(np.abs(actual - predicted).mean()) if actual.size else None

def classification(actual, predicted):
    def labels(values):
        return np.where(np.abs(values) < 0.65, 0, np.where(values < 0, 1, 2))
    truth, guess = labels(actual[:, 1]), labels(predicted[:, 1])
    matrix = np.zeros((3, 3), dtype=np.int64)
    for a, b in zip(truth, guess):
        matrix[int(a), int(b)] += 1
    f1 = []
    for k in range(3):
        tp = matrix[k, k]
        fp, fn = matrix[:, k].sum() - tp, matrix[k, :].sum() - tp
        precision = tp / (tp + fp) if tp + fp else 0
        recall = tp / (tp + fn) if tp + fn else 0
        f1.append(2 * precision * recall / (precision + recall) if precision + recall else 0)
    return {"accuracy": float((truth == guess).mean()), "macroF1": float(np.mean(f1)),
            "perClassF1": dict(zip(("stay", "left", "right"), map(float, f1))),
            "confusionMatrix": matrix.tolist()}

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--dataset-dir", required=True)
    parser.add_argument("--split-report", required=True)
    parser.add_argument("--output-dir", required=True)
    parser.add_argument("--seed", type=int, default=864301)
    parser.add_argument("--epochs", type=int, default=30)
    parser.add_argument("--batch-size", type=int, default=2048)
    parser.add_argument("--patience", type=int, default=6)
    parser.add_argument("--threads", type=int, default=2)
    args = parser.parse_args()
    random.seed(args.seed)
    np.random.seed(args.seed)
    torch.manual_seed(args.seed)
    torch.set_num_threads(args.threads)
    torch.use_deterministic_algorithms(True)
    output = Path(args.output_dir)
    output.mkdir(parents=True, exist_ok=True)
    split_report = json.loads(Path(args.split_report).read_text(encoding="utf-8"))
    data = {}
    for split in ("train", "validation", "test"):
        data[split] = load_split(Path(args.dataset_dir) / f"{split}.jsonl",
                                 split_report["counts"][split]["sampleCount"])
        print(f"Loaded {split}: {len(data[split]['seed']):,} rows; seeds={sorted(set(data[split]['seed'].tolist()))}", flush=True)

    train, validation, test = data["train"], data["validation"], data["test"]
    # The model learns only the residual to the production predictor, not steering or a driving action.
    x_mean = train["x"].mean(axis=0)
    x_std = train["x"].std(axis=0)
    x_std[x_std < 1e-6] = 1
    train_residual = train["actual"] - train["baseline"]
    y_mean = train_residual.mean(axis=0)
    y_std = train_residual.std(axis=0)
    y_std[y_std < 1e-5] = 1

    def tensors(split):
        features = torch.from_numpy(((split["x"] - x_mean) / x_std).astype(np.float32))
        residual = torch.from_numpy(((split["actual"] - split["baseline"] - y_mean) / y_std).astype(np.float32))
        return features, residual

    train_x, train_y = tensors(train)
    val_x, _ = tensors(validation)
    loader = DataLoader(TensorDataset(train_x, train_y), batch_size=args.batch_size, shuffle=True,
                        generator=torch.Generator().manual_seed(args.seed), num_workers=0)
    model = ResidualModel()
    optimizer = torch.optim.AdamW(model.parameters(), lr=0.001, weight_decay=0.0001)
    target_mean = torch.tensor(y_mean, dtype=torch.float32)
    target_std = torch.tensor(y_std, dtype=torch.float32)
    val_base = torch.from_numpy(validation["baseline"])
    val_actual = torch.from_numpy(validation["actual"])
    best_state, best_mae, best_epoch, stale = None, float("inf"), 0, 0
    history = []
    for epoch in range(1, args.epochs + 1):
        model.train()
        losses = []
        for batch_x, batch_y in loader:
            optimizer.zero_grad(set_to_none=True)
            loss = nn.functional.smooth_l1_loss(model(batch_x), batch_y, beta=1.0)
            loss.backward()
            nn.utils.clip_grad_norm_(model.parameters(), 1.0)
            optimizer.step()
            losses.append(float(loss.detach()))
        model.eval()
        with torch.no_grad():
            validation_prediction = val_base + model(val_x) * target_std + target_mean
            validation_mae = float(torch.abs(validation_prediction - val_actual).mean())
        history.append({"epoch": epoch, "trainingLoss": float(np.mean(losses)), "validationFinalMae": validation_mae})
        print(f"epoch {epoch:02d}: train={np.mean(losses):.6f} validation_final_mae={validation_mae:.6f}", flush=True)
        if validation_mae < best_mae - 1e-6:
            best_mae, best_epoch = validation_mae, epoch
            best_state = {key: value.detach().cpu().clone() for key, value in model.state_dict().items()}
            stale = 0
        else:
            stale += 1
            if stale >= args.patience:
                break
    if best_state is None:
        raise RuntimeError("Training did not produce a checkpoint")
    model.load_state_dict(best_state)
    model.eval()
    test_x, _ = tensors(test)
    with torch.no_grad():
        residual_prediction = model(test_x).numpy() * y_std + y_mean
    prediction = test["baseline"] + residual_prediction
    actual, baseline = test["actual"], test["baseline"]

    by_horizon = {}
    for j, horizon in enumerate(HORIZONS):
        moving = np.abs(actual[:, j]) >= 0.65
        by_horizon[horizon] = {
            "baselineMae": mae(actual[:, j], baseline[:, j]),
            "modelMae": mae(actual[:, j], prediction[:, j]),
            "maeImprovement": mae(actual[:, j], baseline[:, j]) - mae(actual[:, j], prediction[:, j]),
            "baselineRmse": float(np.sqrt(np.mean((actual[:, j] - baseline[:, j]) ** 2))),
            "modelRmse": float(np.sqrt(np.mean((actual[:, j] - prediction[:, j]) ** 2))),
            "movingSampleCount": int(moving.sum()),
            "baselineMovingMae": float(np.abs(actual[moving, j] - baseline[moving, j]).mean()) if moving.any() else None,
            "modelMovingMae": float(np.abs(actual[moving, j] - prediction[moving, j]).mean()) if moving.any() else None
        }

    per_seed, seed_deltas = {}, []
    for seed in sorted(set(test["seed"].tolist())):
        mask = test["seed"] == seed
        delta = np.abs(actual[mask] - baseline[mask]).mean(axis=0) - np.abs(actual[mask] - prediction[mask]).mean(axis=0)
        per_seed[str(int(seed))] = {"sampleCount": int(mask.sum()), "maeImprovementByHorizon": delta.tolist()}
        seed_deltas.append(delta)
    seed_deltas = np.asarray(seed_deltas)
    rng = np.random.default_rng(args.seed + 1)
    boot = np.asarray([seed_deltas[rng.integers(0, len(seed_deltas), size=len(seed_deltas))].mean(axis=0)
                       for _ in range(10000)])
    clustered = {
        h: {"meanImprovement": float(seed_deltas[:, j].mean()),
            "lower95": float(np.quantile(boot[:, j], 0.025)),
            "upper95": float(np.quantile(boot[:, j], 0.975)), "seedClusters": len(seed_deltas)}
        for j, h in enumerate(HORIZONS)
    }
    by_scenario = {}
    for i, name in enumerate(SCENARIOS):
        mask = test["scenario"] == i
        by_scenario[name] = {
            "sampleCount": int(mask.sum()),
            "baselineMaeByHorizon": np.abs(actual[mask] - baseline[mask]).mean(axis=0).tolist(),
            "modelMaeByHorizon": np.abs(actual[mask] - prediction[mask]).mean(axis=0).tolist()
        }
    by_intent = {}
    for i, name in enumerate(("stay", "left", "right")):
        mask = test["intent"] == i
        by_intent[name] = {
            "sampleCount": int(mask.sum()),
            "baselineMaeByHorizon": np.abs(actual[mask] - baseline[mask]).mean(axis=0).tolist(),
            "modelMaeByHorizon": np.abs(actual[mask] - prediction[mask]).mean(axis=0).tolist()
        }

    result = {
        "experiment": "npc-traffic-trajectory-residual-v1", "researchOnly": True, "productionIntegration": False,
        "datasetVersion": 4, "observationSchemaVersion": 3, "featureCount": 193,
        "target": "Residual correction to production deterministic lateral projector; no control outputs",
        "datasetSplitSha256": {s: sha256(Path(args.dataset_dir) / f"{s}.jsonl") for s in ("train", "validation", "test")},
        "seedSplits": split_report["seedSplits"],
        "training": {"seed": args.seed, "epochsRequested": args.epochs, "bestEpoch": best_epoch,
                     "batchSize": args.batch_size, "patience": args.patience, "threads": args.threads,
                     "torchVersion": torch.__version__, "parameterCount": sum(p.numel() for p in model.parameters()),
                     "history": history},
        "test": {"sampleCount": len(actual), "seedCount": len(per_seed), "baseline": "NpcTrajectoryPredictor v1",
                 "metricsByHorizon": by_horizon, "seedClusterBootstrap": clustered, "perSeed": per_seed,
                 "byScenario": by_scenario, "byIntent": by_intent, "classification": classification(actual, prediction)},
        "interpretation": "Exploratory test uses only three held-out seed clusters. Any apparent gain requires fresh untouched-seed replication and paired closed-loop safety evaluation."
    }
    checkpoint = output / "traffic-residual-state.pt"
    torch.save({"state_dict": model.state_dict(), "x_mean": x_mean, "x_std": x_std,
                "y_mean": y_mean, "y_std": y_std,
                "metadata": {"inputFeatureCount": 193, "outputCount": 3, "datasetVersion": 4,
                             "observationSchemaVersion": 3, "researchOnly": True}}, checkpoint)
    result["modelStateSha256"] = sha256(checkpoint)
    (output / "traffic-residual-report.json").write_text(json.dumps(result, indent=2) + "\n", encoding="utf-8")
    print(json.dumps({"metricsByHorizon": by_horizon, "seedClusterBootstrap": clustered,
                      "perSeed": per_seed, "byScenario": by_scenario, "byIntent": by_intent,
                      "classification": result["test"]["classification"]}, indent=2), flush=True)

if __name__ == "__main__":
    main()
