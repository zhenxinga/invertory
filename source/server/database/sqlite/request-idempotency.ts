import { createHash } from 'node:crypto';
import { BadRequestException } from '@nestjs/common';

function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).sort(([left], [right]) => left.localeCompare(right)).map(([key, entry]) => [key, canonicalize(entry)]));
  }
  return value;
}

export function hashRequestPayload(value: unknown): string {
  return createHash('sha256').update(JSON.stringify(canonicalize(value))).digest('hex');
}

export function validateIdempotencyKey(key: string | undefined): string | undefined {
  if (key === undefined) return undefined;
  const normalized = key.trim();
  if (!normalized || normalized.length > 128) throw new BadRequestException('幂等键长度必须为 1 到 128 个字符');
  return normalized;
}
