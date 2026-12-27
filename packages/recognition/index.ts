export type Point = { x: number; y: number; z: number };
export type Prediction = { labelId: string; confidence: number };
export interface ModelManifest {
  version: string;
  sha256: string;
  labels: readonly string[];
  shape: readonly number[];
  coordinates: string;
  handedness: string;
  landmarkOrder: readonly string[];
  fps: number;
  frames: number;
  mask: string;
  normalization: string;
  thresholds: Record<string, number>;
  stableFrames: number;
  neutralFrames: number;
}
export interface Recognizer {
  manifest: ModelManifest | null;
  predict(sequence: readonly Float32Array[]): Promise<Prediction | null>;
  reset(): void;
}
export const noModel: Recognizer = {
  manifest: null,
  async predict() {
    return null;
  },
  reset() {},
};
