import type { ComponentType, SVGProps } from 'react';
import { Icon } from '@astryxdesign/core/Icon';
import IconBrandAnthropic from '@tabler/icons-react/icons/IconBrandAnthropic';
import IconBrandAws from '@tabler/icons-react/icons/IconBrandAws';
import IconBrandAzure from '@tabler/icons-react/icons/IconBrandAzure';
import IconBrandCloudflare from '@tabler/icons-react/icons/IconBrandCloudflare';
import IconBrandCohere from '@tabler/icons-react/icons/IconBrandCohere';
import IconBrandDeepseek from '@tabler/icons-react/icons/IconBrandDeepseek';
import IconBrandGithub from '@tabler/icons-react/icons/IconBrandGithub';
import IconBrandGoogle from '@tabler/icons-react/icons/IconBrandGoogle';
import IconBrandGrok from '@tabler/icons-react/icons/IconBrandGrok';
import IconBrandHuggingFace from '@tabler/icons-react/icons/IconBrandHuggingFace';
import IconBrandMeta from '@tabler/icons-react/icons/IconBrandMeta';
import IconBrandOpenai from '@tabler/icons-react/icons/IconBrandOpenai';
import IconServerSpark from '@tabler/icons-react/icons/IconServerSpark';
import { providerBrandOf, type ProviderBrand } from '../provider-brand';

type Glyph = ComponentType<SVGProps<SVGSVGElement>>;

/**
 * A Tabler icon at the weight Clew's other outline icons have (Heroicons outline, 1.5): Tabler draws at 2 unless told,
 * and Astryx's `Icon` hands a glyph its size and colour and nothing about its stroke. The ref `Icon` hands on reaches
 * the SVG element, as it does for every other glyph.
 */
const outline =
  (Tabler: typeof IconServerSpark): Glyph =>
  ({ ref, stroke: _stroke, ...props }) => <Tabler {...props} {...(ref ? { ref } : {})} stroke={1.5} />;

const brandIcon: Record<ProviderBrand, Glyph> = {
  openai: outline(IconBrandOpenai),
  azure: outline(IconBrandAzure),
  anthropic: outline(IconBrandAnthropic),
  google: outline(IconBrandGoogle),
  aws: outline(IconBrandAws),
  meta: outline(IconBrandMeta),
  huggingface: outline(IconBrandHuggingFace),
  cohere: outline(IconBrandCohere),
  deepseek: outline(IconBrandDeepseek),
  xai: outline(IconBrandGrok),
  cloudflare: outline(IconBrandCloudflare),
  github: outline(IconBrandGithub),
};
/** A provider whose address is nobody's listed: a server that answers with a model, the organisation's own or another's. */
const serverIcon = outline(IconServerSpark);

/**
 * The mark beside a model provider's name (Administration › Modeller): the service's own mark where the address is one
 * of the hosted services `provider-brand.ts` lists, drawn from Tabler Icons' outline set in the text's colour, and a
 * server for every other address. Decoration: the provider's name stands beside it, so it is hidden from assistive
 * technology and no colour or shape carries anything alone.
 */
export function ProviderMark({ address, size = 'md' }: { address: string; size?: 'sm' | 'md' | 'lg' }) {
  const brand = providerBrandOf(address);
  return <Icon icon={brand ? brandIcon[brand] : serverIcon} size={size} color={brand ? 'primary' : 'secondary'} />;
}
