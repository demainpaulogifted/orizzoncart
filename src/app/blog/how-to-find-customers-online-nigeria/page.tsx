import type { Metadata } from 'next';
import GuideArticle from '../GuideArticle';
import { guideData } from '../guideData';
const guide = guideData.customers;
const articleUrl = 'https://orizzoncart.com.ng/blog/how-to-find-customers-online-nigeria';
export const metadata: Metadata = { title: `${guide.title} | OrizzonCart`, description: guide.description, alternates: { canonical: articleUrl }, openGraph: { title: guide.title, description: guide.description, url: articleUrl, siteName: 'OrizzonCart', type: 'article', locale: 'en_NG' } };
export default function GuidePage() { return <GuideArticle canonical={articleUrl} title={guide.title} summary={guide.description} published={guide.published} updated={guide.updated} sections={guide.sections} faqs={guide.faqs} />; }
