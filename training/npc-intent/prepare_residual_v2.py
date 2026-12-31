#!/usr/bin/env python3
"""Prepare a fresh-seed, leakage-controlled dataset for gated trajectory residual research."""
import argparse, hashlib, json
from pathlib import Path

SPLITS = {
    "validation": [8001, 8002, 8003, 8004],
    "calibration": [8005, 8006, 8007, 8008],
    "test": [8009, 8010, 8011, 8012, 8013, 8014, 8015, 8016],
}

def digest(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--prior-splits", required=True)
    parser.add_argument("--fresh-dataset", required=True)
    parser.add_argument("--output-dir", required=True)
    args = parser.parse_args()
    prior, fresh, output = Path(args.prior_splits), Path(args.fresh_dataset), Path(args.output_dir)
    output.mkdir(parents=True, exist_ok=True)
    train_path = output / "train.jsonl"
    counts = {name: {"sampleCount": 0, "seeds": {}, "scenarios": {}} for name in ("train", *SPLITS)}
    with open(train_path, "wb") as dst:
        for source_name in ("train.jsonl", "validation.jsonl"):
            source = prior / source_name
            with open(source, "rb") as src:
                for line in src:
                    if line.strip():
                        dst.write(line if line.endswith(b"\n") else line + b"\n")
                        row = json.loads(line)
                        seed = int(row["episode"]["seed"])
                        counts["train"]["sampleCount"] += 1
                        counts["train"]["seeds"][str(seed)] = counts["train"]["seeds"].get(str(seed), 0) + 1
                        scenario = row["episode"]["scenarioFamily"]
                        counts["train"]["scenarios"][scenario] = counts["train"]["scenarios"].get(scenario, 0) + 1
    seed_to_split = {seed: name for name, seeds in SPLITS.items() for seed in seeds}
    handles = {name: open(output / f"{name}.jsonl", "wb") for name in SPLITS}
    seen = set()
    try:
        with open(fresh, "r", encoding="utf-8") as src:
            for line_number, line in enumerate(src, 1):
                if not line.strip():
                    continue
                row = json.loads(line)
                if (row.get("datasetVersion") != 4 or row.get("baselinePredictorVersion") != 1
                        or row.get("observationSchemaVersion") != 3):
                    raise ValueError(f"Dataset schema mismatch at line {line_number}")
                seed = int(row["episode"]["seed"])
                if seed not in seed_to_split:
                    raise ValueError(f"Unallocated seed {seed} at line {line_number}")
                split = seed_to_split[seed]
                handles[split].write(line.encode("utf-8") if line.endswith("\n") else (line + "\n").encode("utf-8"))
                item = counts[split]
                item["sampleCount"] += 1
                item["seeds"][str(seed)] = item["seeds"].get(str(seed), 0) + 1
                scenario = row["episode"]["scenarioFamily"]
                item["scenarios"][scenario] = item["scenarios"].get(scenario, 0) + 1
                seen.add(seed)
    finally:
        for handle in handles.values():
            handle.close()
    expected = set(seed_to_split)
    if seen != expected:
        raise ValueError(f"Fresh seed coverage mismatch; missing={sorted(expected-seen)}, extra={sorted(seen-expected)}")
    if not counts["train"]["sampleCount"]:
        raise ValueError("Training split is empty")
    for name in ("validation", "calibration", "test"):
        if not counts[name]["sampleCount"] or set(map(int, counts[name]["seeds"])) != set(SPLITS[name]):
            raise ValueError(f"Incomplete {name} seed split")
    report = {
        "datasetVersion": 4, "baselinePredictorVersion": 1, "observationSchemaVersion": 3,
        "inputFeatureCount": 193, "seedSplits": {"train": sorted(map(int, counts["train"]["seeds"])),
        **{name: seeds for name, seeds in SPLITS.items()}},
        "counts": counts,
        "sourceHashes": {
            "priorTrain": digest(prior / "train.jsonl"),
            "priorValidation": digest(prior / "validation.jsonl"),
            "freshDataset": digest(fresh)
        }
    }
    (output / "split-report.json").write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(report, indent=2))

if __name__ == "__main__":
    main()
