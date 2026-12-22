export declare class Resampler {
  constructor(from: number, to: number);
  push(input: Float32Array): Float32Array;
}
export declare class Chunker {
  constructor(from: number, to?: number, size?: number);
  push(input: Float32Array): ArrayBuffer[];
}
