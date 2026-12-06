import { getPrivilegedLLMProvider } from './providerFactory';
import type { PrivilegedLLMImage } from './PrivilegedLLMProvider';

export interface PrivilegedCompleteRequest {
  systemPrompt: string;
  userPrompt: string;
  maxTokens: number;
  temperature?: number;
  responseFormat?: 'json_object';
  cacheableBlock?: string;
  images?: PrivilegedLLMImage[];
}

export interface PrivilegedCompleteResult {
  content: string;
  inputTokens: number;
  outputTokens: number;
  cost: number;
  stopReason?: string;
}

/** Single production entry point for privileged LLM calls outside the DocumentService seam. */
export async function privilegedComplete(
  request: PrivilegedCompleteRequest,
): Promise<PrivilegedCompleteResult> {
  const result = await getPrivilegedLLMProvider().generate({
    systemPrompt: request.systemPrompt,
    userPrompt: request.userPrompt,
    maxTokens: request.maxTokens,
    temperature: request.temperature,
    responseFormat: request.responseFormat,
    cacheableBlock: request.cacheableBlock,
    images: request.images,
  });

  return {
    content: result.text,
    inputTokens: result.usage.inputTokens,
    outputTokens: result.usage.outputTokens,
    cost: result.cost,
    stopReason: result.stopReason,
  };
}
