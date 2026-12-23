// Content collections. Added 2026-09-25 for /learn, the article section.
//
// /learn/<slug> articles live in web/content/learn/*.md. An article is published
// only when its frontmatter says `draft: false`; drafts build nothing and are
// left out of the sitemap. Files starting with "_" (the template) are ignored.
//
// Copy rules for every article: no em dashes, no health claims, no kit, preorder
// or credit wording, and product facts only from what the live product pages say.
// Camila approves each article before its draft flag is flipped.
import { defineCollection, z } from "astro:content";

const learn = defineCollection({
  type: "content",
  schema: z.object({
    title: z.string(),
    /** <title> tag. Falls back to title. */
    seoTitle: z.string().optional(),
    description: z.string().max(170),
    /** First published, YYYY-MM-DD. */
    published: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    /** Last real content change, YYYY-MM-DD. Never the build date. */
    updated: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    draft: z.boolean().default(true),
    /** Shipped as FAQPage JSON-LD and shown at the foot of the article. */
    faq: z.array(z.object({ q: z.string(), a: z.string() })).default([]),
    /** Up to 3 other article slugs shown as "Keep reading" at the foot of the article.
        The build fails if one is missing or still a draft, so this never ships a dead link. */
    related: z.array(z.string()).max(3).default([]),
    /** One more "Keep reading" link, after the related three (2026-12-23, SEO 80/20 crawl), for a guide
        few pages link to. Same build check as related. */
    alsoRead: z.string().optional(),
    /** The free-week sign-up after the first section and again at the foot of the
        article (2026-10-28, web/lib/freeWeekOffer.ts). ON for every article since
        2026-11-16 (Lane SEO funnel fix: 85 article landers, 1 sign-up in 30 days with
        only 3 articles carrying it); set false to leave one out. */
    freeWeekOffer: z.boolean().default(true),
    /** Back to Eden's free Chapter 1 at the foot of the article, before the free week
        (2026-11-16, web/lib/bookChapterOffer.ts): for articles adults come to, like the
        "is herbalism Biblical / witchcraft" questions. Off unless set. */
    bookOffer: z.boolean().default(false),
  }),
});

export const collections = { learn };
