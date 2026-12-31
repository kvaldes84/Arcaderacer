#!/usr/bin/env python3
"""Movement-gated residual learner. Research only; never controls production NPCs."""
import argparse, hashlib, json, random
from pathlib import Path
import numpy as np
import torch
from torch import nn
from torch.utils.data import DataLoader, TensorDataset

HORIZONS = ("0.5", "1.0", "1.5")
SCENARIOS = ("baseline", "player-feint", "traffic-lane-change", "dense-traffic")
THRESHOLDS = [round(x, 2) for x in np.arange(0.10, 1.00, 0.05)] + [1.01]

class GatedResidualModel(nn.Module):
    def __init__(self):
        super().__init__()
        self.shared = nn.Sequential(
            nn.Linear(193, 128), nn.LayerNorm(128), nn.ReLU(), nn.Dropout(0.08),
            nn.Linear(128, 64), nn.LayerNorm(64), nn.ReLU()
        )
        self.residual = nn.Linear(64, 3)
        self.movement = nn.Linear(64, 3)
    def forward(self, x):
        features = self.shared(x)
        return self.residual(features), self.movement(features)

def sha256(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()

def load_split(path, expected_count):
    x = np.empty((expected_count, 193), np.float32)
    actual = np.empty((expected_count, 3), np.float32)
    baseline = np.empty((expected_count, 3), np.float32)
    seed = np.empty(expected_count, np.int32)
    scenario = np.empty(expected_count, np.int8)
    i = 0
    with open(path, encoding="utf-8") as stream:
        for line_no, line in enumerate(stream, 1):
            if not line.strip(): continue
            row = json.loads(line)
            if (row.get("datasetVersion") != 4 or row.get("baselinePredictorVersion") != 1
                    or row.get("observationSchemaVersion") != 3):
                raise ValueError(f"Unsupported schema at {path}:{line_no}")
            if i >= expected_count: raise ValueError(f"More rows than declared in {path}")
            obs = row["observation"]
            features = np.asarray(obs["egoFeatures"] + [v for group in obs["obstacleFeatures"] for v in group], np.float32)
            base = np.asarray([row["baselinePrediction"][h] for h in HORIZONS], np.float32)
            target = np.asarray([row["labels"]["horizons"][h]["deltaLateral"] for h in HORIZONS], np.float32)
            if features.shape != (190,) or not np.isfinite(features).all() or not np.isfinite(base).all() or not np.isfinite(target).all():
                raise ValueError(f"Invalid numeric data at {path}:{line_no}")
            x[i, :190], x[i, 190:] = features, base
            actual[i], baseline[i] = target, base
            seed[i] = int(row["episode"]["seed"])
            scenario[i] = SCENARIOS.index(row["episode"]["scenarioFamily"])
            i += 1
    if i != expected_count: raise ValueError(f"{path}: expected {expected_count} rows, read {i}")
    return {"x": x, "actual": actual, "baseline": baseline, "seed": seed, "scenario": scenario}

def predict(model, data, x_mean, x_std, y_mean, y_std, batch_size=8192):
    residuals, logits = [], []
    model.eval()
    with torch.no_grad():
        for start in range(0, len(data["x"]), batch_size):
            x = torch.from_numpy(((data["x"][start:start+batch_size] - x_mean) / x_std).astype(np.float32))
            r, m = model(x)
            residuals.append(r.numpy() * y_std + y_mean)
            logits.append(m.numpy())
    return np.concatenate(residuals), 1 / (1 + np.exp(-np.concatenate(logits)))

def apply_movement_gate(baseline, residual, probabilities, thresholds):
    corrected = baseline.copy()
    for j, threshold in enumerate(thresholds):
        corrected[:, j] += np.where(probabilities[:, j] >= threshold, residual[:, j], 0)
    return corrected

def mae(actual, predicted, mask=None):
    values = np.abs(actual - predicted)
    if mask is not None:
        return float(values[mask].mean()) if mask.any() else None
    return float(values.mean())

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--dataset-dir", required=True)
    parser.add_argument("--split-report", required=True)
    parser.add_argument("--output-dir", required=True)
    parser.add_argument("--seed", type=int, default=864302)
    parser.add_argument("--epochs", type=int, default=40)
    parser.add_argument("--batch-size", type=int, default=2048)
    parser.add_argument("--patience", type=int, default=7)
    parser.add_argument("--threads", type=int, default=2)
    args = parser.parse_args()
    random.seed(args.seed); np.random.seed(args.seed); torch.manual_seed(args.seed)
    torch.set_num_threads(args.threads); torch.use_deterministic_algorithms(True)
    output = Path(args.output_dir); output.mkdir(parents=True, exist_ok=True)
    manifest = json.loads(Path(args.split_report).read_text(encoding="utf-8"))
    data = {}
    for split in ("train", "validation", "calibration", "test"):
        count = manifest["counts"][split]["sampleCount"]
        data[split] = load_split(Path(args.dataset_dir) / f"{split}.jsonl", count)
        print(f"Loaded {split}: {count:,}; seeds={sorted(set(data[split]['seed'].tolist()))}", flush=True)
    train, validation, calibration, test = (data[k] for k in ("train", "validation", "calibration", "test"))
    x_mean, x_std = train["x"].mean(0), train["x"].std(0)
    x_std[x_std < 1e-6] = 1
    train_residual = train["actual"] - train["baseline"]
    train_moving = np.abs(train["actual"]) >= 0.65
    y_mean = np.zeros(3, np.float32); y_std = np.ones(3, np.float32)
    for j in range(3):
        values = train_residual[train_moving[:, j], j]
        if len(values):
            y_mean[j], y_std[j] = values.mean(), max(float(values.std()), 1e-5)
    def tensor_data(split):
        x = torch.from_numpy(((split["x"] - x_mean) / x_std).astype(np.float32))
        residual = torch.from_numpy(((split["actual"] - split["baseline"] - y_mean) / y_std).astype(np.float32))
        moving = torch.from_numpy((np.abs(split["actual"]) >= 0.65).astype(np.float32))
        return x, residual, moving
    train_x, train_y, train_move = tensor_data(train)
    val_x, val_y, val_move = tensor_data(validation)
    positives = train_move.sum(0)
    negatives = len(train_move) - positives
    pos_weight = torch.clamp(negatives / torch.clamp(positives, min=1), max=10.0)
    loader = DataLoader(TensorDataset(train_x, train_y, train_move), batch_size=args.batch_size,
                        shuffle=True, generator=torch.Generator().manual_seed(args.seed), num_workers=0)
    model = GatedResidualModel()
    optimizer = torch.optim.AdamW(model.parameters(), lr=0.0007, weight_decay=0.0005)
    best_state, best_loss, best_epoch, stale = None, float("inf"), 0, 0
    history = []
    def combined_loss(pred_r, pred_m, target_r, target_m):
        reg = nn.functional.smooth_l1_loss(pred_r, target_r, reduction="none", beta=1.0)
        reg = (reg * target_m).sum() / target_m.sum().clamp_min(1)
        cls = nn.functional.binary_cross_entropy_with_logits(pred_m, target_m, pos_weight=pos_weight)
        return reg + 0.35 * cls
    for epoch in range(1, args.epochs + 1):
        model.train(); losses = []
        for bx, by, bm in loader:
            optimizer.zero_grad(set_to_none=True)
            pr, pm = model(bx)
            loss = combined_loss(pr, pm, by, bm)
            loss.backward(); nn.utils.clip_grad_norm_(model.parameters(), 1.0); optimizer.step()
            losses.append(float(loss.detach()))
        model.eval()
        with torch.no_grad():
            val_losses = []
            for start in range(0, len(val_x), 8192):
                pr, pm = model(val_x[start:start+8192])
                val_losses.append(float(combined_loss(pr, pm, val_y[start:start+8192], val_move[start:start+8192])))
            val_loss = float(np.mean(val_losses))
        history.append({"epoch": epoch, "trainingLoss": float(np.mean(losses)), "validationLoss": val_loss})
        print(f"epoch {epoch:02d}: train={np.mean(losses):.6f} validation={val_loss:.6f}", flush=True)
        if val_loss < best_loss - 1e-5:
            best_loss, best_epoch = val_loss, epoch
            best_state = {k: v.detach().cpu().clone() for k, v in model.state_dict().items()}
            stale = 0
        else:
            stale += 1
            if stale >= args.patience: break
    if best_state is None: raise RuntimeError("Training did not produce a checkpoint")
    model.load_state_dict(best_state); model.eval()
    cal_r, cal_p = predict(model, calibration, x_mean, x_std, y_mean, y_std)
    thresholds, calibration_metrics = [], []
    for j in range(3):
        best = {"threshold": 1.01, "mae": mae(calibration["actual"][:, j], calibration["baseline"][:, j])}
        for threshold in THRESHOLDS[:-1]:
            pred = calibration["baseline"][:, j] + np.where(cal_p[:, j] >= threshold, cal_r[:, j], 0)
            score = mae(calibration["actual"][:, j], pred)
            if score < best["mae"] - 1e-8: best = {"threshold": threshold, "mae": score}
        thresholds.append(best["threshold"])
        calibration_metrics.append({"threshold": best["threshold"], "baselineMae": mae(calibration["actual"][:, j], calibration["baseline"][:, j]), "gatedMae": best["mae"]})
    test_r, test_p = predict(model, test, x_mean, x_std, y_mean, y_std)
    prediction = apply_movement_gate(test["baseline"], test_r, test_p, thresholds)
    by_horizon, per_seed, seed_deltas = {}, {}, []
    moving_test = np.abs(test["actual"]) >= 0.65
    for j, horizon in enumerate(HORIZONS):
        apply = test_p[:, j] >= thresholds[j]
        baseline_mae = mae(test["actual"][:, j], test["baseline"][:, j])
        model_mae = mae(test["actual"][:, j], prediction[:, j])
        by_horizon[horizon] = {
            "baselineMae": baseline_mae, "gatedMae": model_mae, "maeImprovement": baseline_mae-model_mae,
            "baselineMovingMae": mae(test["actual"][:, j], test["baseline"][:, j], moving_test[:, j]),
            "gatedMovingMae": mae(test["actual"][:, j], prediction[:, j], moving_test[:, j]),
            "movingSampleCount": int(moving_test[:, j].sum()), "correctionApplyRate": float(apply.mean()),
            "gatePrecision": float(moving_test[apply, j].mean()) if apply.any() else None,
            "gateRecall": float(apply[moving_test[:, j]].mean()) if moving_test[:, j].any() else None,
            "calibrationThreshold": thresholds[j], "calibrationBaselineMae": calibration_metrics[j]["baselineMae"],
            "calibrationGatedMae": calibration_metrics[j]["gatedMae"]
        }
    for seed in sorted(set(test["seed"].tolist())):
        mask = test["seed"] == seed
        delta = np.abs(test["actual"][mask] - test["baseline"][mask]).mean(0) - np.abs(test["actual"][mask] - prediction[mask]).mean(0)
        per_seed[str(int(seed))] = {"sampleCount": int(mask.sum()), "maeImprovementByHorizon": delta.tolist()}
        seed_deltas.append(delta)
    seed_deltas = np.asarray(seed_deltas)
    rng = np.random.default_rng(args.seed + 1)
    boot = np.asarray([seed_deltas[rng.integers(0, len(seed_deltas), size=len(seed_deltas))].mean(0) for _ in range(10000)])
    clustered = {h: {"meanImprovement": float(seed_deltas[:, j].mean()), "lower95": float(np.quantile(boot[:, j], .025)),
                     "upper95": float(np.quantile(boot[:, j], .975)), "seedClusters": len(seed_deltas)}
                 for j, h in enumerate(HORIZONS)}
    by_scenario = {}
    for i, name in enumerate(SCENARIOS):
        mask = test["scenario"] == i
        by_scenario[name] = {"sampleCount": int(mask.sum()),
            "baselineMaeByHorizon": np.abs(test["actual"][mask]-test["baseline"][mask]).mean(0).tolist(),
            "gatedMaeByHorizon": np.abs(test["actual"][mask]-prediction[mask]).mean(0).tolist()}
    checkpoint = output / "traffic-residual-gated-v2.pt"
    torch.save({"state_dict": model.state_dict(), "x_mean": x_mean, "x_std": x_std, "y_mean": y_mean, "y_std": y_std,
                "movementThresholds": thresholds,
                "metadata": {"inputFeatureCount":193,"outputCount":6,"datasetVersion":4,"observationSchemaVersion":3,
                             "researchOnly":True,"architecture":"movement-gated-residual-v2"}}, checkpoint)
    result = {
        "experiment":"npc-traffic-trajectory-residual-v2-gated","researchOnly":True,"productionIntegration":False,
        "model":"movement classifier gates residual correction independently at each horizon",
        "training":{"seed":args.seed,"bestEpoch":best_epoch,"epochsRequested":args.epochs,"parameterCount":sum(p.numel() for p in model.parameters()),"history":history},
        "dataset":{"seedSplits":manifest["seedSplits"],"counts":manifest["counts"],"sourceHashes":manifest["sourceHashes"]},
        "calibration":{"thresholds":thresholds,"metricsByHorizon":calibration_metrics},
        "test":{"sampleCount":len(test["actual"]),"seedCount":len(per_seed),"metricsByHorizon":by_horizon,
                "seedClusterBootstrap":clustered,"perSeed":per_seed,"byScenario":by_scenario},
        "interpretation":"Fresh-seed evaluation. A useful prediction result still requires a separate paired closed-loop safety evaluation before any production consideration."
    }
    result["modelStateSha256"] = sha256(checkpoint)
    (output/"traffic-residual-gated-v2-report.json").write_text(json.dumps(result,indent=2)+"\n",encoding="utf-8")
    print(json.dumps({"calibration":result["calibration"],"test":result["test"]},indent=2),flush=True)

if __name__ == "__main__":
    main()
