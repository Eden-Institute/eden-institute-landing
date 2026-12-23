import { Fragment } from "react";
import { Link } from "react-router-dom";
import { FOOTER_LINKS } from "@/lib/navLinks";
import { SOCIALS } from "@/lib/socials";
import { FOOTER_BG_IMG, FOOTER_BG_SRCSET, FOOTER_BG_SIZES } from "@/lib/footerImage";

// The policy links and the social profiles come from shared modules
// (src/lib/navLinks.ts, src/lib/socials.ts) that web/components/Footer.astro
// renders too, so the SPA and Astro footers carry the same list. Only links
// marked spaRoute use a router <Link>; the rest are Astro pages and need a full
// page load.
const LINK_CLASS = "inline-flex items-center min-h-[44px] px-0.5 hover:opacity-70 transition-colors";
const LINK_STYLE = { color: "hsl(var(--eden-parchment) / 0.5)" };

const Footer = () => {
  return (
    <footer className="relative overflow-hidden">
      {/* Gold accent line at top */}
      <div className="h-[2px] w-full" style={{ background: "linear-gradient(90deg, transparent 5%, hsl(var(--eden-gold)) 30%, hsl(var(--eden-gold)) 70%, transparent 95%)" }} />

      <div className="relative" style={{ backgroundColor: "hsl(var(--eden-bark))" }}>
        {/* Subtle botanical photo overlay */}
        <img
          src={FOOTER_BG_IMG}
          srcSet={FOOTER_BG_SRCSET}
          sizes={FOOTER_BG_SIZES}
          loading="lazy"
          decoding="async"
          alt=""
          aria-hidden="true"
          className="absolute inset-0 w-full h-full object-cover opacity-[0.06] mix-blend-luminosity pointer-events-none"
        />

        <div className="section-padding relative z-10 text-center" style={{ color: "hsl(var(--eden-parchment) / 0.6)" }}>
          <div className="eden-container">
            <p className="font-serif text-xl font-semibold mb-2" style={{ color: "hsl(var(--eden-parchment))" }}>
              The Eden Institute
            </p>
            <p className="font-body text-sm mb-4">
              edeninstitute.health
            </p>
            <div className="eden-divider" />
            <p className="font-accent text-sm tracking-[0.1em] md:tracking-[0.3em] uppercase" style={{ color: "hsl(var(--eden-gold))" }}>
              "Back to Eden. Back to Truth."
            </p>

            <div className="mt-6 flex items-center justify-center gap-4 text-sm font-body flex-wrap">
              {SOCIALS.map((s) => (
                <a
                  key={s.label}
                  href={s.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center min-h-[44px] hover:opacity-70 transition-opacity underline underline-offset-4"
                  style={{ color: "hsl(var(--eden-gold))" }}
                >
                  {s.label}
                </a>
              ))}
            </div>

            <div className="mt-6 flex items-center justify-center gap-2 text-xs font-body flex-wrap" style={{ color: "hsl(var(--eden-parchment) / 0.3)" }}>
              {FOOTER_LINKS.map((link, i) => (
                <Fragment key={link.href}>
                  {i > 0 && <span>|</span>}
                  {link.spaRoute ? (
                    <Link to={link.href} data-cta={link.cta} className={LINK_CLASS} style={LINK_STYLE}>
                      {link.label}
                    </Link>
                  ) : (
                    <a href={link.href} data-cta={link.cta} target={link.external ? "_blank" : undefined} rel={link.external ? "noopener noreferrer" : undefined} className={LINK_CLASS} style={LINK_STYLE}>
                      {link.label}
                    </a>
                  )}
                </Fragment>
              ))}
            </div>

            <p className="mt-4 font-body text-xs" style={{ color: "hsl(var(--eden-parchment) / 0.5)" }}>
              Eden's Table is published by Rooted in Faith Ventures LLC.
            </p>
            <p className="mt-2 font-body text-xs" style={{ color: "hsl(var(--eden-parchment) / 0.3)" }}>
              © {new Date().getFullYear()} The Eden Institute. All rights reserved.
            </p>
          </div>
        </div>
      </div>
    </footer>
  );
};

export default Footer;
