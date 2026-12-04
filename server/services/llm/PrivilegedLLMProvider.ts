export interface PrivilegedLLMUsage {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
}

export interface PrivilegedLLMResult {
  text: string;
  usage: PrivilegedLLMUsage;
  latencyMs: number;
  cost: number;
  /** Provider termination reason, e.g. "end_turn" or "max_tokens". */
  stopReason?: string;
}

/** A page image sent with the prompt (handwritten notes). PNG or JPEG only. */
export interface PrivilegedLLMImage {
  format: 'png' | 'jpeg';
  bytes: Uint8Array;
}

export interface PrivilegedLLMGenerateOptions {
  systemPrompt: string;
  userPrompt: string;
  /** Transcript or other stable prefix to cache (Bedrock only). Omitted = no cachePoint. */
  cacheableBlock?: string;
  maxTokens: number;
  /** Omitted when the target model rejects sampling params. */
  temperature?: number;
  responseFormat?: 'json_object';
  /** Images placed before the prompt text. */
  images?: PrivilegedLLMImage[];
}

export interface PrivilegedLLMProvider {
  generate(options: PrivilegedLLMGenerateOptions): Promise<PrivilegedLLMResult>;
}
