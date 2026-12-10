/**
 * Whose service a model provider's address is, for the mark beside the provider's name (`ProviderMark`). A provider
 * in Clew is an address that follows OpenAI's API and a name an administrator gave it; the address's host says whose
 * service it is, where it is one of the hosted services below. The mark is decoration beside the name: an address not
 * listed here, a gateway of the organisation's own or a server in its own hall, gets the mark of a server and nothing
 * is said wrong. Nothing else is read from the answer, and nothing is fetched: no favicon, no request to the host.
 */
export const PROVIDER_BRANDS = [
  'openai',
  'azure',
  'anthropic',
  'google',
  'aws',
  'meta',
  'huggingface',
  'cohere',
  'deepseek',
  'xai',
  'cloudflare',
  'github',
] as const;
export type ProviderBrand = (typeof PROVIDER_BRANDS)[number];

/** The domains each service answers under; a host is the domain itself or a name under it. */
const domains: Record<ProviderBrand, readonly string[]> = {
  openai: ['openai.com'],
  // Azure OpenAI and Azure AI Foundry (`*.openai.azure.com`, `*.services.ai.azure.com`), and API Management in front of them.
  azure: ['azure.com', 'azure-api.net'],
  anthropic: ['anthropic.com'],
  google: ['googleapis.com'],
  // Bedrock's endpoints, `bedrock-runtime.<region>.amazonaws.com` and `bedrock-mantle.<region>.api.aws`.
  aws: ['amazonaws.com', 'api.aws'],
  meta: ['llama.com'],
  huggingface: ['huggingface.co', 'huggingface.cloud'],
  cohere: ['cohere.com', 'cohere.ai'],
  deepseek: ['deepseek.com'],
  xai: ['x.ai'],
  cloudflare: ['cloudflare.com'],
  github: ['github.ai'],
};

/** The service an address belongs to, or null: an address that cannot be read, or a host of nobody listed. */
export function providerBrandOf(address: string): ProviderBrand | null {
  let host: string;
  try {
    host = new URL(address).hostname.toLowerCase().replace(/\.$/, '');
  } catch {
    return null;
  }
  return PROVIDER_BRANDS.find(brand => domains[brand].some(d => host === d || host.endsWith(`.${d}`))) ?? null;
}
