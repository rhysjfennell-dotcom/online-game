export function nextRandom(seed: number): [number, number] {
  let value = seed | 0;
  value ^= value << 13;
  value ^= value >>> 17;
  value ^= value << 5;
  const next = value >>> 0;
  return [next, next / 4294967296];
}

export function randomInt(seed: number, max: number): [number, number] {
  const [next, value] = nextRandom(seed);
  return [next, Math.floor(value * max)];
}
