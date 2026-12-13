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

/** A host that is one of the domains or a name under one of them. */
const under =
  (...domains: string[]) =>
  (host: string) =>
    domains.some(d => host === d || host.endsWith(`.${d}`));

/**
 * The hosts each service answers on. Where a company also rents out machines under the same domain, only the model
 * service's own names are listed: a server of the organisation's own on a virtual machine in Azure, behind a load
 * balancer in AWS or behind an API gateway is the organisation's server, and gets the server's mark.
 */
const answersOn: Record<ProviderBrand, (host: string) => boolean> = {
  openai: under('openai.com'),
  // Azure OpenAI and Azure AI Foundry.
  azure: under(
    'openai.azure.com',
    'cognitiveservices.azure.com',
    'services.ai.azure.com',
    'inference.ai.azure.com',
    'models.ai.azure.com',
  ),
  anthropic: under('anthropic.com'),
  // Gemini's own endpoint, and Vertex AI's, which is also named by region: `europe-north1-aiplatform.googleapis.com`.
  google: host =>
    under('generativelanguage.googleapis.com', 'aiplatform.googleapis.com')(host) ||
    host.endsWith('-aiplatform.googleapis.com'),
  // Bedrock's endpoints, `bedrock-runtime.<region>.amazonaws.com` and `bedrock-mantle.<region>.api.aws`.
  aws: host => host.startsWith('bedrock') && under('amazonaws.com', 'api.aws')(host),
  meta: under('llama.com'),
  huggingface: under('huggingface.co', 'huggingface.cloud'),
  cohere: under('cohere.com', 'cohere.ai'),
  deepseek: under('deepseek.com'),
  xai: under('x.ai'),
  // Workers AI and AI Gateway.
  cloudflare: under('api.cloudflare.com', 'gateway.ai.cloudflare.com'),
  github: under('models.github.ai'),
};

/** The service an address belongs to, or null: an address that cannot be read, or a host of nobody listed. */
export function providerBrandOf(address: string): ProviderBrand | null {
  let host: string;
  try {
    host = new URL(address).hostname.toLowerCase().replace(/\.$/, '');
  } catch {
    return null;
  }
  return PROVIDER_BRANDS.find(brand => answersOn[brand](host)) ?? null;
}
