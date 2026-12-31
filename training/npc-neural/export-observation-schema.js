import { writeFileSync } from 'node:fs';
import {
  NPC_EGO_FEATURES,
  NPC_OBSTACLE_FEATURES,
  NPC_MAX_OBSTACLES,
  NPC_OBSERVATION_SCHEMA_VERSION
} from '../npc-headless/observation.js';

const outputArg = process.argv.find(value => value.startsWith('--output='));
const outputPath = outputArg ? outputArg.slice('--output='.length) : 'artifacts/npc-observation-schema-v1.json';
const schema = {
  formatVersion: 1,
  observationSchemaVersion: NPC_OBSERVATION_SCHEMA_VERSION,
  egoFeatureNames: NPC_EGO_FEATURES,
  obstacleFeatureNames: NPC_OBSTACLE_FEATURES,
  obstacleCapacity: NPC_MAX_OBSTACLES,
  inputFeatureCount: NPC_EGO_FEATURES.length + NPC_MAX_OBSTACLES * NPC_OBSTACLE_FEATURES.length
};
writeFileSync(outputPath, JSON.stringify(schema, null, 2) + '\n');
console.log('Wrote NPC observation schema: ' + outputPath + ' (' + schema.inputFeatureCount + ' features).');
