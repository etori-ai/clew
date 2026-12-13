import { describe, expect, test } from 'bun:test';
import { PROVIDER_BRANDS, providerBrandOf } from '../../packages/ui/src/provider-brand';

/**
 * The mark beside a model provider's name (Administration › Modeller) is chosen by the host of the provider's address
 * alone: a hosted service's own domain or a name under it, and nothing for any other address.
 */
describe('providerBrandOf', () => {
  test('a hosted service is known by its domain and the names under it', () => {
    expect(providerBrandOf('https://api.openai.com/v1')).toBe('openai');
    expect(providerBrandOf('https://kommunen.openai.azure.com/openai/v1')).toBe('azure');
    expect(providerBrandOf('https://kommunen.services.ai.azure.com/models')).toBe('azure');
    expect(providerBrandOf('https://api.anthropic.com/v1')).toBe('anthropic');
    expect(providerBrandOf('https://generativelanguage.googleapis.com/v1beta/openai')).toBe('google');
    expect(providerBrandOf('https://bedrock-runtime.eu-north-1.amazonaws.com/openai/v1')).toBe('aws');
    expect(providerBrandOf('https://router.huggingface.co/v1')).toBe('huggingface');
    expect(providerBrandOf('https://api.x.ai/v1')).toBe('xai');
  });
  test('the host is read whatever its case, its port or a closing dot', () => {
    expect(providerBrandOf('https://API.OpenAI.com:443/v1')).toBe('openai');
    expect(providerBrandOf('https://api.openai.com./v1')).toBe('openai');
  });
  test('a name that only looks like a service is nobody listed', () => {
    expect(providerBrandOf('https://notopenai.com/v1')).toBeNull();
    expect(providerBrandOf('https://openai.com.example.org/v1')).toBeNull();
    expect(providerBrandOf('https://example.org/openai.com/v1')).toBeNull();
  });
  test("a server of the organisation's own in somebody's cloud is not that company's model service", () => {
    expect(providerBrandOf('http://llm.swedencentral.cloudapp.azure.com:8000/v1')).toBeNull();
    expect(providerBrandOf('https://kommunen.azure-api.net/openai/v1')).toBeNull();
    expect(providerBrandOf('https://llm-123.eu-north-1.elb.amazonaws.com/v1')).toBeNull();
    expect(providerBrandOf('https://abc123.execute-api.eu-north-1.amazonaws.com/v1')).toBeNull();
    expect(providerBrandOf('https://storage.googleapis.com/v1')).toBeNull();
    expect(providerBrandOf('https://llm.kommunen.workers.dev/v1')).toBeNull();
    expect(providerBrandOf('https://www.cloudflare.com/v1')).toBeNull();
  });
  test("the organisation's own server, a local one and an address that cannot be read have no service", () => {
    expect(providerBrandOf('http://ollama:11434/v1')).toBeNull();
    expect(providerBrandOf('http://localhost:8000/v1')).toBeNull();
    expect(providerBrandOf('https://ai.kommunen.test/v1')).toBeNull();
    expect(providerBrandOf('not an address')).toBeNull();
    expect(providerBrandOf('')).toBeNull();
  });
  test('every listed service has a domain it is known by', () => {
    const probes: Record<(typeof PROVIDER_BRANDS)[number], string> = {
      openai: 'https://api.openai.com/v1',
      azure: 'https://x.openai.azure.com',
      anthropic: 'https://api.anthropic.com',
      google: 'https://europe-north1-aiplatform.googleapis.com/v1',
      aws: 'https://bedrock-mantle.eu-north-1.api.aws/v1',
      meta: 'https://api.llama.com/compat/v1',
      huggingface: 'https://x.endpoints.huggingface.cloud/v1',
      cohere: 'https://api.cohere.ai/compatibility/v1',
      deepseek: 'https://api.deepseek.com',
      xai: 'https://api.x.ai/v1',
      cloudflare: 'https://api.cloudflare.com/client/v4/accounts/x/ai/v1',
      github: 'https://models.github.ai/inference',
    };
    for (const brand of PROVIDER_BRANDS) expect(providerBrandOf(probes[brand])).toBe(brand);
  });
});
